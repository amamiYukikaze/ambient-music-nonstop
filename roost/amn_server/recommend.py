# SPDX-License-Identifier: AGPL-3.0-only
from . import policy
from . import pilot

"""Listener-scoped shuffle, timed reports and bounded cross-listener discovery."""
import math
import hashlib
import json

import random
import re
import secrets
import time

from flask import abort, jsonify, request

from .core import WEIGHTS

clock = time.time
PREFETCH = 240
SESSION_LIFE = 3600
DAY = 86400
WINDOW = 30 * DAY
ID = re.compile("[a-f0-9]{32}")
SYSTEM_RANDOM = random.SystemRandom()


def _digest(session):
    return hashlib.sha256(session.encode("ascii")).digest()


def _active(db, uid):
    if (
        uid
        and not db.execute(
            "SELECT 1 FROM users WHERE id=? AND active=1", (uid,)
        ).fetchone()
    ):
        abort(401)


def available(details, now=None):
    if now is None:
        now = clock()
    duration = details.get("duration")
    expiry = details.get("expires_at")
    return (
        type(duration) in (float, int)
        and 0 < duration <= SESSION_LIFE
        and (expiry is None or type(expiry) in (float, int) and now < expiry)
    )


def delivered(state, uid, tid):
    """Called only after the complete approved audio body has streamed."""
    if not uid:
        return
    with state.db() as db:
        db.execute(
            """INSERT OR REPLACE INTO rec_delivery(uid,tid,ts)
            SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM users WHERE id=? AND active=1)
            AND EXISTS (SELECT 1 FROM tracks WHERE id=? AND approved=1 AND state='live')
            AND NOT EXISTS (SELECT 1 FROM votes WHERE uid=? AND tid=?)""",
            (uid, tid, clock(), uid, tid, uid, tid),
        )


def discard(db, uid, tid):
    """Cancel this listener's signals within the original discard transaction."""
    if not uid:
        return
    for table in ("rec_delivery",):
        db.execute("DELETE FROM " + table + " WHERE uid=? AND tid=?", (uid, tid))
    db.execute("UPDATE rec_sessions SET ended=1 WHERE uid=? AND tid=?", (uid, tid))


def _shuffle(candidates, history):
    """Original 150-play history/edge avoidance, plus bounded weighted choice."""
    unseen = [c for c in candidates if c["id"] not in history]
    if unseen:
        candidates = unseen
    elif history:
        pairs = set(zip(history[1:], history[:-1]))
        allowed = [c for c in candidates if (history[0], c["id"]) not in pairs]
        if allowed:
            candidates = allowed
        age = {k: i for i, k in reversed(list(enumerate(history)))}
        oldest = max(age[c["id"]] for c in candidates)
        candidates = [c for c in candidates if age[c["id"]] >= max(0, oldest - 8)]
    if len(candidates) > 1 and history:
        candidates = [c for c in candidates if c["id"] != history[0]]
    if len(candidates) > 1 and SYSTEM_RANDOM.random() < 0.15:
        return SYSTEM_RANDOM.choice(candidates)
    weights = [weight(c) for c in candidates]
    return SYSTEM_RANDOM.choices(candidates, weights=weights, k=1)[0]


def weight(row):
    # A single non-stacking milestone, plus modest credit for other recent listens.
    return 1.0 + 0.10 * min(3, row["signals"]) + 0.65 * bool(row["relay"])


def limit(db, tid=None):
    return policy.limit(db, tid)


def cooldown(db, uid=None):
    if pilot.enabled(db, uid):
        return 0
    seconds = int(
        db.execute("SELECT v FROM opts WHERE k='personal_cooldown_seconds'").fetchone()[
            0
        ]
    )
    if not 0 <= seconds <= 7 * DAY:
        raise ValueError("Invalid personal cooldown")
    return seconds


def can_fetch(db, uid, tid, now=None):
    # HEAD is a new cache authorization. A response already streaming is not rechecked.
    now = clock() if now is None else now
    return not db.execute(
        """SELECT 1 FROM votes WHERE uid=:uid AND tid=:tid
        UNION ALL SELECT 1 FROM personal_plays WHERE uid=:uid AND tid=:tid
          AND (reached_at IS NOT NULL OR n>=:cap)
        UNION ALL SELECT 1 FROM personal_recent WHERE uid=:uid AND tid=:tid
          AND heard_at>:cutoff""",
        dict(uid=uid, tid=tid, cap=policy.allowance(db, uid, tid, limit(db, tid)), cutoff=now - cooldown(db, uid)),
    ).fetchone()


def _pool(db, uid, style, exclude, now, once=False, stock=False):
    extra = ""
    if (
        stock
        and db.execute("select 1 from sqlite_master where name='off_grant'").fetchone()
    ):
        extra = (
            "AND NOT EXISTS (SELECT 1 FROM off_grant g WHERE g.sid=rec_sessions.sid)"
        )
    return db.execute(
        f"""WITH signals AS (
        SELECT c.tid,count(*) n FROM rec_consumed c
        JOIN users u ON c.uid=u.id AND u.active=1
        WHERE c.uid<>:me AND c.ts>:recent
        GROUP BY c.tid
    ), reservations AS (
        SELECT tid,count(*) n FROM rec_sessions
        WHERE uid=:me AND ended=0 AND issued>:life
        {extra} GROUP BY tid
    )
    SELECT t.id,t.title,t.style,m.details,m.suffix,coalesce(signals.n,0) signals,
        EXISTS (SELECT 1 FROM personal_plays p WHERE p.tid=t.id
                AND p.uid<>:me AND p.reached_at IS NOT NULL) relay
    FROM tracks t JOIN media m ON m.id=t.id
    LEFT JOIN signals ON signals.tid=t.id
    LEFT JOIN reservations r ON r.tid=t.id
    LEFT JOIN personal_plays own ON own.uid=:me AND own.tid=t.id
    WHERE t.state='live' AND t.approved=1 AND t.style=:style AND t.id<>:exclude
        AND (:single=0 OR r.n IS NULL) AND own.reached_at IS NULL AND coalesce(own.n,0)+coalesce(r.n,0)<(1+EXISTS(SELECT 1 FROM listener_likes l WHERE l.uid=:me AND l.tid=t.id))*{policy.cap_sql("pool_members", "batch")}
        AND NOT EXISTS (SELECT 1 FROM personal_recent h
                        WHERE h.uid=:me AND h.tid=t.id AND h.heard_at>:cutoff)
        AND NOT EXISTS (SELECT 1 FROM votes v WHERE v.uid=:me AND v.tid=t.id)""",
        dict(
            me=uid,
            single=int(once),
            recent=now - WINDOW,
            life=now - SESSION_LIFE,
            fresh=now - PREFETCH,
            style=style,
            exclude=exclude,
            cap=limit(db),
            cutoff=now - cooldown(db, uid),
        ),
    ).fetchall()


def _prune(db, now):
    db.execute("DELETE FROM played_receipts WHERE ts<?", (now - 7 * DAY,))
    db.execute("DELETE FROM personal_recent WHERE heard_at<=?", (now - 7 * DAY,))
    db.execute("DELETE FROM rec_sessions WHERE issued<?", (now - SESSION_LIFE,))
    db.execute("DELETE FROM rec_delivery WHERE ts<?", (now - WINDOW,))
    db.execute("DELETE FROM rec_consumed WHERE ts<?", (now - WINDOW,))


def _played60(state, uid, body):
    if set(body) != {"session", "played", "listened_ms"} or body["played"] is not True:
        abort(400)
    sid, ms = body["session"], body["listened_ms"]
    if (
        type(sid) is not str
        or not re.fullmatch("[a-zA-Z0-9_-]{43}", sid)
        or type(ms) is not int
        or not 0 < ms <= 1000 * SESSION_LIFE
    ):
        abort(400)
    key = _digest(sid)
    with state.db() as db:
        _active(db, uid)
        now = clock()
        from . import offline

        reserved = (
            offline.verify(db, uid, key, now)
            if getattr(state, "listener_sessions", False)
            else False
        )
        if db.execute(
            "SELECT 1 FROM played_receipts WHERE sid=? AND uid=?", (key, uid)
        ).fetchone():
            return "", 204
        row = db.execute(
            """SELECT s.*,m.details,d.ts delivered_at
            FROM rec_sessions s JOIN tracks t ON s.tid=t.id JOIN media m ON t.id=m.id
            LEFT JOIN rec_delivery d ON d.uid=s.uid AND d.tid=s.tid
            WHERE s.sid=? AND s.uid=? AND s.issued>? AND t.approved=1 AND t.state='live'""",
            (key, uid, now - SESSION_LIFE),
        ).fetchone()
        if not row:
            abort(404)
        tid, details = row["tid"], json.loads(row["details"])
        if not available(details, now) or not can_fetch(db, uid, tid, now):
            abort(404)
        if row["seq"] != -1 or row["ended"]:
            abort(409)
        duration = details["duration"]
        if ms < math.ceil(duration * 600) or ms > math.ceil(duration * 1000):
            abort(400)
        if not reserved and (
            row["delivered_at"] is None or row["delivered_at"] <= now - WINDOW
        ):
            abort(409)
        # Bound the claim by time since issue. Never infer a play from delivery.
        wait = ms / 1000 - (
            now
            - (row["issued"] if reserved else max(row["issued"], row["delivered_at"]))
        )
        if wait > 0:
            return "", 425, {"Retry-After": str(max(1, math.ceil(wait)))}
        if db.execute(
            """SELECT 1 FROM personal_recent WHERE uid=? AND tid=? AND heard_at>=?""",
            (uid, tid, row["issued"]),
        ).fetchone():
            abort(404)
        db.execute(
            """INSERT INTO played_receipts(sid,uid,ts) VALUES(?,?,?)""", (key, uid, now)
        )
        db.execute(
            """UPDATE rec_sessions SET last=?,playing=0,listened=?,ended=1
                      WHERE sid=? AND uid=?""",
            (now, ms / 1000, key, uid),
        )
        db.execute(
            """INSERT INTO personal_recent VALUES(?,?,?) ON CONFLICT(uid,tid)
                      DO UPDATE SET heard_at=excluded.heard_at""",
            (uid, tid, now),
        )
        db.execute("INSERT INTO rec_consumed VALUES(?,?,?)", (uid, tid, now))
        cap = policy.allowance(db, uid, tid, limit(db, tid))
        db.execute(
            """INSERT INTO personal_plays(uid,tid,n,reached_at)
                    VALUES(?,?,1,CASE WHEN ?=1 THEN ? END)
                    ON CONFLICT(uid,tid) DO UPDATE SET n=n+1,
                    reached_at=coalesce(reached_at,CASE WHEN n+1>=? THEN ? END)""",
            (uid, tid, cap, now, cap, now),
        )
        from . import pools

        pools.consumed(db, uid, tid, now)
    return "", 204


def install(app, state):
    with state.db() as db:
        db.executescript("""
        INSERT OR IGNORE INTO opts(k,v) VALUES('personal_cooldown_seconds','7200');
        CREATE TABLE IF NOT EXISTS personal_recent(
            uid TEXT NOT NULL,tid TEXT NOT NULL,heard_at REAL NOT NULL,PRIMARY KEY(uid,tid));
        CREATE INDEX IF NOT EXISTS recent_heard_time ON personal_recent(heard_at);
        CREATE TABLE IF NOT EXISTS played_receipts(sid BLOB PRIMARY KEY,uid TEXT NOT NULL,ts REAL NOT NULL);
        CREATE INDEX IF NOT EXISTS played_receipt_age ON played_receipts(ts);
        CREATE TABLE IF NOT EXISTS personal_plays(
            uid TEXT NOT NULL,tid TEXT NOT NULL,n INTEGER NOT NULL CHECK(n>=0),
            reached_at REAL,PRIMARY KEY(uid,tid));
        CREATE INDEX IF NOT EXISTS relay_by_track ON personal_plays(tid,uid) WHERE reached_at IS NOT NULL;
        INSERT OR IGNORE INTO opts(k,v) VALUES('personal_play_limit','4');
        CREATE TABLE IF NOT EXISTS rec_sessions(
            sid BLOB PRIMARY KEY, uid TEXT NOT NULL, tid TEXT NOT NULL,
            issued REAL NOT NULL, seq INTEGER DEFAULT -1, started REAL,
            last REAL, playing INTEGER DEFAULT 0, listened REAL DEFAULT 0,
            ended INTEGER DEFAULT 0);
        CREATE INDEX IF NOT EXISTS rec_time ON rec_sessions(issued);
        CREATE INDEX IF NOT EXISTS rec_listener ON rec_sessions(uid,issued);
        CREATE TABLE IF NOT EXISTS rec_delivery(uid TEXT,tid TEXT,ts REAL,PRIMARY KEY(uid,tid));
        CREATE INDEX IF NOT EXISTS rec_fetched ON rec_delivery(ts);
        CREATE TABLE IF NOT EXISTS rec_consumed(uid TEXT,tid TEXT,ts REAL,PRIMARY KEY(uid,tid,ts));
        CREATE INDEX IF NOT EXISTS rec_played ON rec_consumed(ts);
        CREATE INDEX IF NOT EXISTS rec_played_by ON rec_consumed(uid,ts);
        """)

    from . import pools

    pools.install(app, state)
    with state.db() as db:
        policy.init(db)

    @app.after_request
    def advertise(r):
        if request.path == "/v2/next" and r.status_code == 200:
            r.headers["X-AMN-Report"] = "played60"
        return r

    @app.post("/v2/next")
    def choose():
        body = request.json
        if (
            not isinstance(body, dict)
            or not isinstance(body.get("style"), str)
            or body["style"] not in WEIGHTS
        ):
            abort(400)
        if "report_mode" in body and body["report_mode"] != "played60":
            abort(400)
        once = body.get("report_mode") == "played60"
        history = body.get("history", [])
        exclude = body.get("exclude") or ""
        if (
            not isinstance(history, list)
            or len(history) > 150
            or any(not isinstance(k, str) or not ID.fullmatch(k) for k in history)
            or not isinstance(exclude, str)
            or exclude
            and not ID.fullmatch(exclude)
        ):
            abort(400)
        uid = getattr(request, "uid", "")
        with state.db() as db:
            now = clock()
            _active(db, uid)
            if getattr(state, "listener_sessions", False):
                from . import offline

                offline.sweep(db, now)
            _prune(db, now)
            if uid:
                recent = [
                    x[0]
                    for x in db.execute(
                        "SELECT tid FROM rec_sessions WHERE uid=? ORDER BY issued DESC LIMIT 12",
                        (uid,),
                    )
                ]
                history = (recent + history)[:150]
            wire = policy.wire(db)
            if pilot.enabled(db, uid) and pilot.lanes(db, body["style"]):
                wire = dict(version=policy.POLICY_VERSION, play_limit=pilot.CAP)
            candidates = _pool(db, uid, body["style"], exclude, now, once)
            candidates, mapping = pools.select(db, candidates, body, once)
            while candidates:
                item = _shuffle(candidates, history)
                details = json.loads(item["details"])
                if available(details, now):
                    try:
                        path = state.track_path(
                            item["id"], item["style"], item["suffix"]
                        )
                        audio, info = state.open_track(item["id"], path)
                        audio.close()
                        if info.st_size > 0:
                            break
                    except (ValueError, RuntimeError, OSError):
                        abort(503)
                candidates.remove(item)
            else:
                return jsonify(track=None, retry_after=300, play_policy=wire)
            session = secrets.token_urlsafe(32)
            db.execute(
                "INSERT INTO rec_sessions(sid,uid,tid,issued) VALUES(?,?,?,?)",
                (_digest(session), uid, item["id"], now),
            )
            qc = details["metadata"]["qc"]
            return jsonify(
                track=dict(
                    id=item["id"],
                    title=item["title"],
                    liked=policy.liked(db, uid, item["id"]),
                    style=item["style"],
                    duration=details["duration"],
                    session=session,
                    play_limit=policy.limit(db, item["id"]),
                    pool=mapping[item["id"]][0],
                    batch=mapping[item["id"]][1],
                    metadata={
                        "qc": {
                            "edge_edit": bool(qc.get("edge_edit")),
                            "final": {"lufs": qc["final"]["lufs"]},
                        }
                    },
                ),
                play_policy=wire,
            )

    @app.post("/v2/report")
    def report():
        body = request.json
        if isinstance(body, dict) and "played" in body:
            return _played60(state, getattr(request, "uid", ""), body)
        if not isinstance(body, dict) or set(body) - {
            "session",
            "seq",
            "playing",
            "finish",
            "reason",
        }:
            abort(400)
        sid, seq, playing = (body.get(k) for k in ("session", "seq", "playing"))
        finish, reason = body.get("finish", False), body.get("reason")
        if (
            not isinstance(sid, str)
            or not re.fullmatch("[a-zA-Z0-9_-]{43}", sid)
            or type(seq) != int
            or not 0 <= seq <= 10000
            or type(playing) != bool
            or type(finish) != bool
            or reason not in (None, "ended", "skip", "delete", "pause", "close")
        ):
            abort(400)
        uid, key = getattr(request, "uid", ""), _digest(sid)
        with state.db() as db:
            now = clock()
            _active(db, uid)
            if (
                getattr(state, "listener_sessions", False)
                and db.execute("select 1 from off_grant where sid=?", (key,)).fetchone()
            ):
                abort(403)
            row = db.execute(
                """SELECT s.*,m.details FROM rec_sessions s
                JOIN tracks t ON s.tid=t.id JOIN media m ON m.id=t.id
                WHERE s.sid=? AND s.uid=? AND s.issued>? AND t.approved=1 AND t.state='live'""",
                (key, uid, now - SESSION_LIFE),
            ).fetchone()
            if not row:
                abort(404)
            if row["ended"] or seq <= row["seq"]:
                return "", 204
            tid, details = row["tid"], json.loads(row["details"])
            if not available(details, now):
                abort(404)
            # A prefetched session cannot start after the user became ineligible.
            if row["started"] is None and playing and not can_fetch(db, uid, tid, now):
                abort(404)
            # Expired unstarted prefetch must win a new slot before starting.
            if row["started"] is None and now - row["issued"] >= PREFETCH:
                reserved = db.execute(
                    """SELECT count(*) FROM rec_sessions WHERE uid=? AND tid=?
                    AND ended=0 AND issued>? AND (started IS NOT NULL OR issued>?)""",
                    (uid, tid, now - SESSION_LIFE, now - PREFETCH),
                ).fetchone()[0]
                own = db.execute(
                    "SELECT n FROM personal_plays WHERE uid=? AND tid=?", (uid, tid)
                ).fetchone()
                if reserved + (own[0] if own else 0) >= policy.allowance(db, uid, tid, limit(db, tid)):
                    abort(404)
            listened = row["listened"]
            if playing and row["playing"] and now >= row["last"]:
                listened += min(8, now - row["last"])
            db.execute(
                """UPDATE rec_sessions SET seq=?,started=coalesce(started,?),
                          last=?,playing=?,listened=?,ended=? WHERE sid=?""",
                (seq, now if playing else None, now, playing, listened, finish, key),
            )
            # Positive, bounded server-time listening progress only. Pauses, requests
            # with no new progress and duplicate reports cannot move the boundary.
            if (
                uid
                and listened > row["listened"]
                and listened >= min(30.0, details["duration"] / 2)
            ):
                db.execute(
                    """INSERT INTO personal_recent(uid,tid,heard_at)
                    SELECT ?,?,? WHERE EXISTS
                    (SELECT 1 FROM rec_delivery WHERE uid=? AND tid=? AND ts>?)
                    ON CONFLICT(uid,tid) DO UPDATE SET heard_at=max(heard_at,excluded.heard_at)""",
                    (uid, tid, now, uid, tid, now - WINDOW),
                )
            if (
                uid
                and finish
                and reason == "ended"
                and listened >= details["duration"] * 0.88
                and row["started"] is not None
                and now - row["started"] >= details["duration"] * 0.88
            ):
                # Count distinct, non-overlapping completions. BEGIN IMMEDIATE serializes
                # session finalization, listener count and first milestone.
                counted = db.execute(
                    """INSERT OR IGNORE INTO rec_consumed(uid,tid,ts) SELECT ?,?,?
                    WHERE EXISTS (SELECT 1 FROM rec_delivery WHERE uid=? AND tid=? AND ts>?)
                    AND NOT EXISTS (SELECT 1 FROM votes WHERE uid=? AND tid=?)
                    AND NOT EXISTS (SELECT 1 FROM rec_consumed WHERE uid=? AND ts>?)""",
                    (
                        uid,
                        tid,
                        now,
                        uid,
                        tid,
                        now - WINDOW,
                        uid,
                        tid,
                        uid,
                        row["started"],
                    ),
                ).rowcount
                if counted:
                    cap = policy.allowance(db, uid, tid, limit(db, tid))
                    db.execute(
                        """INSERT INTO personal_plays(uid,tid,n,reached_at)
                        VALUES(?,?,1,CASE WHEN ?=1 THEN ? END)
                        ON CONFLICT(uid,tid) DO UPDATE SET n=n+1,
                        reached_at=coalesce(reached_at,CASE WHEN n+1>=? THEN ? END)""",
                        (uid, tid, cap, now, cap, now),
                    )
                    pools.consumed(db, uid, tid, now)
        return "", 204
