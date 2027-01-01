# SPDX-License-Identifier: AGPL-3.0-only
"""AMN 2. Local SQLite state, dedicated media directory and separate listeners."""

import hashlib, json, os, re, sqlite3, stat, time, threading
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from datetime import timezone
from flask import Flask, request, abort
from werkzeug.http import parse_range_header

WEIGHTS = dict(
    lofi=17,
    ambient=10,
    daily_piano=10,
    anime_daily=10,
    orchestral=10,
    guzheng=10,
    guitar=10,
    winterlake=23,
)
HERE = Path(__file__).resolve().parent


def hashkey(key):
    return hashlib.sha256(key.encode()).hexdigest()


class State:
    def __init__(self, home, pool, zone="UTC"):
        self.zone = timezone.utc
        self.home = Path(home).absolute()
        self.pool = Path(pool).absolute()
        if self.pool.resolve() != self.pool or not self.pool.is_dir():
            raise ValueError("Require an existing dedicated media directory")
        if (
            self.home == self.pool
            or self.home.is_relative_to(self.pool)
            or self.pool.is_relative_to(self.home)
        ):
            raise ValueError("State must be separate from the pool")
        self.home.mkdir(mode=0o700, parents=True, exist_ok=True)
        with self.db() as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT UNIQUE,keyhash TEXT UNIQUE,active INTEGER);
            CREATE TABLE IF NOT EXISTS tracks(id TEXT PRIMARY KEY,style TEXT,title TEXT,sha TEXT UNIQUE,approved INTEGER,state TEXT,lease INTEGER DEFAULT 0);
            CREATE TABLE IF NOT EXISTS votes(uid TEXT,tid TEXT,day TEXT,PRIMARY KEY(uid,tid));
            CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,suffix TEXT,details TEXT);
            CREATE TABLE IF NOT EXISTS opts(k TEXT PRIMARY KEY,v TEXT);
            """)

    @contextmanager
    def db(self):
        db = sqlite3.connect(self.home / "amn.sqlite3", timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                db.execute("BEGIN IMMEDIATE")
                yield db
        finally:
            db.close()

    def today(self):
        return datetime.now(self.zone).date().isoformat()

    def check(self):
        marker = self.pool / ".amn-owner"
        if (
            self.pool.resolve() != self.pool
            or marker.is_symlink()
            or marker.read_bytes() != (self.home / "owner").read_bytes()
        ):
            raise RuntimeError("Pool ownership mismatch")

    def track_path(self, tid, style, suffix):
        self.check()
        if (
            not re.fullmatch("[a-f0-9]{32}", tid)
            or style not in WEIGHTS
            or suffix not in {".opus", ".flac", ".wav"}
        ):
            raise ValueError()
        path = self.pool / style / (tid + suffix)
        if path.resolve() != path or path.parent.is_symlink() or path.is_symlink():
            raise ValueError()
        return path

    def open_track(self, tid, path):
        self.check()
        if not re.fullmatch("[0-9a-f]{32}", tid):
            raise ValueError()
        if path.resolve() != path:
            raise ValueError()
        if path.is_symlink():
            raise ValueError()
        fd = os.open(
            path,
            os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0),
        )
        f = os.fdopen(fd, "rb")
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            f.close()
            raise ValueError()
        return f, info


def create(state):
    app = Flask(__name__, static_folder=None)
    app.config["MAX_CONTENT_LENGTH"] = 8192
    # Incomplete transfers live only in this app, scoped to the current login and exact file.
    fragments = {}
    fragment_lock = threading.Lock()

    def covered(key, start, end, size):
        if not 0 <= start < end <= size:
            return False
        with fragment_lock:
            now = time.monotonic()
            while fragments and next(iter(fragments.values()))[0] <= now - 3600:
                del fragments[next(iter(fragments))]
            if start == 0 and end == size:
                fragments.pop(key, None)
                return True
            if key not in fragments:
                if len(fragments) >= 1024:
                    del fragments[next(iter(fragments))]
                fragments[key] = (now, [])
            born, parts = fragments[key]
            merged = []
            for a, b in sorted(parts + [(start, end)]):
                if merged and a <= merged[-1][1]:
                    merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
                else:
                    merged.append((a, b))
            if merged == [(0, size)]:
                del fragments[key]
                return True
            if len(merged) > 128:
                del fragments[key]
            else:
                fragments[key] = (born, merged)
            return False

    app.extensions["roost_covered"] = covered
    rates = {}
    lock = threading.Lock()

    @app.before_request
    def guard():
        origin = request.headers.get("Origin")
        if origin not in (None, "amn://player"):
            abort(403)
        if request.url_rule is None:
            abort(404)
        if request.method == "OPTIONS" and origin == "amn://player":
            return "", 204
        auth = request.headers.get("Authorization", "")
        if not auth.startswith("Bearer ") or len(auth) > 256:
            abort(401)
        key = hashkey(auth[7:])
        bucket = int(time.monotonic() / 60)
        with lock:
            if rates.get("minute") != bucket:
                rates.clear()
                rates["minute"] = bucket
            rates["total"] = rates.get("total", 0) + 1
            if rates["total"] > 1500:
                abort(429)
        with state.db() as db:
            row = db.execute(
                "select id from users join listener_device on uid=id where access=? and active=1 and until_s>?",
                (key, int(time.time())),
            ).fetchone()
            if not row:
                abort(401)
            request.uid = row[0]
        with lock:
            rates[key] = rates.get(key, 0) + 1
            if rates[key] > 120:
                abort(429)

    @app.after_request
    def headers(r):
        r.headers.update(
            {
                "Cache-Control": "no-store",
                "Referrer-Policy": "no-referrer",
                "X-Content-Type-Options": "nosniff",
                "X-Frame-Options": "DENY",
            }
        )
        if request.headers.get("Origin") == "amn://player":
            r.headers.update(
                {
                    "Access-Control-Allow-Origin": "amn://player",
                    "Access-Control-Allow-Headers": "Authorization, Range, Content-Type, X-AMN-Client-Protocol, X-AMN-Offline",
                    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
                    "Vary": "Origin",
                }
            )
        return r

    if getattr(state, "batch", False):
        from . import recommend, pools
    else:
        from . import legacy as recommend

        @app.post("/v2/pools/manifest")
        def manifest():
            b = request.get_json(silent=True)
            if (
                type(b) != dict
                or b.get("version") != 3
                or b.get("style") not in WEIGHTS
            ):
                abort(400)
            from flask import jsonify

            with state.db() as db:
                cap = recommend.limit(db)
            return jsonify(
                version=3,
                style=b["style"],
                revision=0,
                batches={"main": 0, "emergency": 0},
                add=[],
                retired=[],
                safe_delete=[],
                evictable_main=[],
                leased_cache=[],
                tombstones=[],
                pending={},
                sizes={},
                remaining={},
                next_sync_at=int(time.time()) + 300,
                retry_after=300,
                main_enabled=False,
                limits={"max_files": 112, "max_bytes": 1000000000, "main_styles": 2},
                prefetch_main=False,
                play_policy={"version": 1, "play_limit": cap},
                batch_policy={},
            )

    from . import policy
    with state.db() as db:
        db.execute("""CREATE TABLE IF NOT EXISTS listener_likes (
            uid TEXT NOT NULL, tid TEXT NOT NULL, PRIMARY KEY(uid,tid))""")
    recommend.install(app, state)

    @app.post("/v2/like")
    def like():
        body = request.get_json(silent=True)
        if (type(body) is not dict or set(body) != {"id", "liked"}
                or type(body["liked"]) is not bool or not isinstance(body["id"], str)
                or not re.fullmatch("[a-f0-9]{32}", body["id"])):
            abort(400)
        uid, tid, desired = request.uid, body["id"], body["liked"]
        with state.db() as db:
            # Only a listener who actually received a playback session can
            # address that song. No caller-supplied user, counter or limit.
            row = db.execute("""
                SELECT m.details, coalesce(p.n,0), p.reached_at
                FROM tracks t JOIN media m USING(id)
                LEFT JOIN personal_plays p ON p.tid=t.id AND p.uid=:uid
                WHERE t.id=:tid AND t.approved=1 AND t.state='live'
                AND EXISTS (SELECT 1 FROM users WHERE id=:uid AND active=1)
                AND EXISTS (SELECT 1 FROM rec_sessions WHERE uid=:uid AND tid=:tid)
                AND NOT EXISTS (SELECT 1 FROM votes WHERE uid=:uid AND tid=:tid)
            """, dict(uid=uid,tid=tid)).fetchone()
            if not row or not recommend.available(json.loads(row[0])):
                abort(404)
            if getattr(state, "batch", False):
                if not pools.readable(db, uid, tid, time.time()):
                    abort(404)
                cap = policy.limit(db, tid)
            else:
                cap = recommend.limit(db)
            if desired:
                if row[2] is not None or row[1] >= policy.allowance(db, uid, tid, cap):
                    abort(409)
                db.execute("INSERT OR IGNORE INTO listener_likes VALUES(?,?)", (uid,tid))
            else:
                db.execute("DELETE FROM listener_likes WHERE uid=? AND tid=?", (uid,tid))
                db.execute("""UPDATE personal_plays SET reached_at=coalesce(reached_at,?)
                    WHERE uid=? AND tid=? AND n>=?""", (time.time(),uid,tid,cap))
            return dict(id=tid,liked=desired,play_limit=cap,plays=row[1])


    @app.post("/v2/tracks/<tid>/discard")
    def discard(tid):
        with state.db() as db:
            if getattr(state, "batch", False) and not pools.readable(
                db, request.uid, tid, time.time()
            ):
                abort(404)
            if not db.execute(
                "select 1 from users where id=? and active=1", (request.uid,)
            ).fetchone():
                abort(401)
            row = db.execute(
                "select details from tracks join media using(id) where id=? and approved=1 and state='live'",
                (tid,),
            ).fetchone()
            if not row or not recommend.available(json.loads(row[0])):
                abort(404)
            recommend.discard(db, request.uid, tid)
            db.execute(
                "insert or ignore into votes values(?,?,?)",
                (request.uid, tid, state.today()),
            )
        return "", 204

    @app.get("/v2/audio/<tid>")
    def audio(tid):
        with state.db() as db:
            if getattr(state, "batch", False) and not pools.readable(
                db, request.uid, tid, time.time()
            ):
                abort(404)
            if not recommend.can_fetch(db, request.uid, tid):
                abort(404)
            if not db.execute(
                "select 1 from tracks where id=? and approved=1 and state='live'",
                (tid,),
            ).fetchone():
                abort(404)
            row = db.execute(
                "select style,suffix,sha,details from tracks join media using(id) where id=?",
                (tid,),
            ).fetchone()
            if not row or not recommend.available(json.loads(row[3])):
                abort(404)
            try:
                f, info = state.open_track(tid, state.track_path(tid, row[0], row[1]))
                if hashlib.file_digest(f, "sha256").hexdigest() != row[2]:
                    f.close()
                    abort(503)
                f.seek(0)
            except (OSError, ValueError, RuntimeError):
                abort(503)
            db.execute(
                "update tracks set lease=? where id=?", (int(time.time()) + 3600, tid)
            )
        size = info.st_size
        span = (0, size)
        if "Range" in request.headers:
            ranges = parse_range_header(request.headers["Range"])
            span = ranges and ranges.range_for_length(size)
            if not span:
                f.close()
                return "", 416, {"Content-Range": f"bytes */{size}"}
        start, end = span
        uid = getattr(request, "uid", None)

        transfer = (
            uid,
            tid,
            row[2],
            size,
            hashkey(request.headers.get("Authorization", "")),
        )
        is_get = request.method == "GET"

        def body():
            with f:
                f.seek(start)
                left = end - start
                while left:
                    data = f.read(min(left, 65536))
                    if not data:
                        break
                    left -= len(data)
                    yield data
                if not left and is_get and uid and covered(transfer, start, end, size):
                    recommend.delivered(state, uid, tid)

        r = app.response_class(
            body(),
            mimetype={".wav": "audio/wav", ".flac": "audio/flac", ".opus": "audio/ogg"}[
                row[1]
            ],
        )
        r.call_on_close(f.close)
        r.headers.update({"Accept-Ranges": "bytes", "Content-Length": str(end - start)})
        if "Range" in request.headers:
            r.status_code = 206
            r.headers["Content-Range"] = f"bytes {start}-{end - 1}/{size}"
        return r

    return app
