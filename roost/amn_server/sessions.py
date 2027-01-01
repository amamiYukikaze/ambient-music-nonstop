# SPDX-License-Identifier: AGPL-3.0-only
import time, secrets, threading, collections
from .peer import peers
from flask import Flask, request, abort, jsonify
from .password_kdf import derive, norm
from .core import hashkey, create
from .source import source_response
import re


def player(s):
    s.listener_sessions = True
    api = create(s)
    with s.db() as db:
        db.executescript("""
  CREATE TABLE IF NOT EXISTS listener_device(uid TEXT NOT NULL,access TEXT PRIMARY KEY,refresh TEXT UNIQUE NOT NULL,until_s INTEGER,expires INTEGER);
  CREATE TRIGGER IF NOT EXISTS logout_on_password AFTER UPDATE OF digest ON account_passwords BEGIN DELETE FROM listener_device WHERE uid=NEW.uid; END;
  CREATE TRIGGER IF NOT EXISTS logout_on_disabled AFTER UPDATE OF active ON users WHEN NEW.active=0 BEGIN DELETE FROM listener_device WHERE uid=NEW.id; END;
  """)
    auth = Flask("listener-session", static_folder=None)
    auth.config["MAX_CONTENT_LENGTH"] = 4096
    from . import invites

    invites.install(auth, s)
    if getattr(s, "batch", False):
        from . import offline

        with s.db() as db:
            offline.install(db)
            db.executescript("""
            CREATE TRIGGER IF NOT EXISTS join_batch AFTER INSERT ON users WHEN new.active=1
            BEGIN INSERT OR IGNORE INTO pilot_user values(new.id); END;
            """)
    lock = threading.Lock()
    failures = collections.deque()

    @auth.after_request
    def headers(r):
        r.headers["Cache-Control"] = "no-store"
        if r.status_code == 429:
            r.headers["Retry-After"] = "60"
        return r

    @auth.post("/v2/session/<action>")
    def session(action):
        if (
            request.remote_addr not in peers()
            or "Origin" in request.headers
            or "Authorization" in request.headers
            or request.query_string
        ):
            abort(404)
        if action not in ("login", "refresh", "logout"):
            abort(404)
        b = request.get_json(silent=True)
        if (
            type(b) != dict
            or set(b)
            != ({"name", "password"} if action == "login" else {"refresh_token"})
            or any(
                type(v) != str
                or not 1 <= len(v) <= 256
                or any(0xD800 <= ord(c) <= 0xDFFF for c in v)
                for v in b.values()
            )
        ):
            abort(400)
        with lock:
            now = int(time.time())
            while failures and failures[0] <= now - 60:
                failures.popleft()
            if action == "login":
                if len(failures) >= 8:
                    abort(429)
                failures.append(now)
            with s.db() as db:
                db.execute("delete from listener_device where expires<=?", (now,))
                if action == "login":
                    name = norm(b["name"]).casefold()
                    row = next(
                        (
                            r
                            for r in db.execute(
                                "select uid,a.name,salt,digest from account_passwords a join users u on uid=u.id where u.active=1"
                            )
                            if norm(r[1]).casefold() == name
                        ),
                        None,
                    )
                    check = derive(b["password"], row[2] if row else bytes(16))
                    if not row or not secrets.compare_digest(check, row[3]):
                        abort(401)
                    failures.pop()
                    uid = row[0]
                    expires = now + 30 * 86400
                    db.execute("delete from listener_device where uid=?", (uid,))
                else:
                    h = hashkey(b["refresh_token"])
                    row = db.execute(
                        "select uid,expires from listener_device join users on uid=id where refresh=? and active=1",
                        (h,),
                    ).fetchone()
                    if not row:
                        abort(401)
                    uid, expires = row
                    if action == "logout":
                        db.execute("delete from listener_device where refresh=?", (h,))
                        return "", 204
                access, refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
                until = min(now + 900, expires)
                if action == "refresh":
                    db.execute(
                        "update listener_device set access=?,refresh=?,until_s=? where refresh=?",
                        (hashkey(access), hashkey(refresh), until, h),
                    )
                else:
                    db.execute(
                        "insert into listener_device values(?,?,?,?,?)",
                        (uid, hashkey(access), hashkey(refresh), until, expires),
                    )
                return jsonify(
                    token=access,
                    refresh_token=refresh,
                    expires_at=until,
                    refresh_expires_at=expires,
                )

    inner = api.wsgi_app

    def dispatch(e, start):
        path = e.get("PATH_INFO", "")
        method = e.get("REQUEST_METHOD")

        def reply(status, msg=b""):
            start(
                status,
                [
                    ("Content-Type", "application/json"),
                    ("Cache-Control", "no-store"),
                    ("Content-Length", str(len(msg))),
                ],
            )
            return [] if method == "HEAD" else [msg]

        if e.get("REMOTE_ADDR") not in peers() or e.get("QUERY_STRING"):
            return reply("404 Not Found")
        if path == "/v2/invites/redeem" and method == "POST":
            return auth.wsgi_app(e, start)
        if path == "/source.zip" and method in ("GET", "HEAD"):
            return source_response(e, start)
        if path in ("/", "/health") and method in ("GET", "HEAD"):
            try:
                s.check()
            except (OSError, RuntimeError):
                return reply(
                    "503 Service Unavailable", b'{"status":"media_unavailable"}'
                )
            return reply(
                "200 OK",
                b'{"service":"AMN","status":"ok","source":"/source.zip","license":"AGPL-3.0-only","report_mode":"played60"}',
            )
        if (
            re.fullmatch(r"/v2/session/(login|refresh|logout)", path)
            and method == "POST"
        ):
            return auth.wsgi_app(e, start)
        if not re.fullmatch(
            r"/v2/(pools/manifest|pilot/download/[a-f0-9]{32}/[a-f0-9]{32}|next|report|like|audio/[a-f0-9]{32}|tracks/[a-f0-9]{32}/discard)",
            path,
        ):
            return reply("404 Not Found")
        return inner(e, start)

    api.wsgi_app = dispatch
    return api
