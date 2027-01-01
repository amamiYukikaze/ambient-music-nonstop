# SPDX-License-Identifier: AGPL-3.0-only
"""Private v3 opt-in only. All budget decisions use the caller's BEGIN IMMEDIATE."""

import json, secrets, time
from flask import request, abort
from .core import hashkey
from . import pilot, policy


def install(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS off_chain(access TEXT PRIMARY KEY,chain TEXT UNIQUE,device TEXT);
    CREATE TABLE IF NOT EXISTS off_cache(chain TEXT,tid TEXT,sha TEXT,n INTEGER,total INTEGER,PRIMARY KEY(chain,tid));
    CREATE TABLE IF NOT EXISTS off_grant(sid BLOB PRIMARY KEY,chain TEXT,device TEXT,sha TEXT,expires INTEGER,deadline INTEGER,payload TEXT);
    CREATE INDEX IF NOT EXISTS off_owner ON off_grant(chain);
    CREATE TRIGGER IF NOT EXISTS off_withdraw AFTER UPDATE OF state ON tracks
      WHEN new.state IN ('withdrawn','quarantined','quarantine') BEGIN
      UPDATE rec_sessions SET ended=1 WHERE tid=new.id AND sid IN (SELECT sid FROM off_grant);
    END;
    CREATE TRIGGER IF NOT EXISTS off_refresh AFTER UPDATE OF access ON listener_device BEGIN
      UPDATE off_chain SET access=new.access WHERE access=old.access;
    END;
    CREATE TRIGGER IF NOT EXISTS off_logout AFTER DELETE ON listener_device BEGIN
      UPDATE rec_sessions SET ended=1 WHERE sid IN (SELECT sid FROM off_grant JOIN off_chain USING(chain) WHERE access=old.access);
      DELETE FROM off_cache WHERE chain IN (SELECT chain FROM off_chain WHERE access=old.access);
      UPDATE off_grant SET payload=NULL WHERE chain IN (SELECT chain FROM off_chain WHERE access=old.access);
      DELETE FROM off_chain WHERE access=old.access;
    END;
    CREATE TRIGGER IF NOT EXISTS off_settle AFTER UPDATE OF ended ON rec_sessions WHEN new.ended=1 BEGIN
      UPDATE off_grant SET payload=NULL WHERE sid=new.sid;
    END;
    """)


def identity(db, uid, device=None):
    access = hashkey(request.headers.get("Authorization", "").removeprefix("Bearer "))
    row = db.execute(
        "select expires from listener_device where uid=? and access=? and until_s>?",
        (uid, access, int(time.time())),
    ).fetchone()
    if not row:
        return None
    if device:
        db.execute(
            "insert or ignore into off_chain values(?,?,?)",
            (access, secrets.token_hex(16), device),
        )
    q = db.execute(
        "select chain,device from off_chain where access=?", (access,)
    ).fetchone()
    if not q:
        return None
    if device and device != q[1]:
        abort(403)
    return (*q, row[0])


def capture(state, db, uid):
    if getattr(state, "listener_sessions", False) and request.method == "GET":
        who = identity(db, uid)
        if who:
            return who[0]


def sent(state, chain, tid, sha, a, end, total):
    # Only a fully exhausted response extends the contiguous verified prefix.
    if not chain:
        return
    with state.db() as db:
        if not db.execute("select 1 from off_chain where chain=?", (chain,)).fetchone():
            return
        row = db.execute(
            "select n from off_cache where chain=? and tid=? and sha=? and total=?",
            (chain, tid, sha, total),
        ).fetchone()
        n = row[0] if row else 0
        if a <= n < end <= total:
            db.execute(
                "replace into off_cache values(?,?,?,?,?)",
                (chain, tid, sha, end, total),
            )
            return end == total
        return False


def sweep(db, now):
    db.execute(
        "update rec_sessions set ended=1 where ended=0 and sid in (select sid from off_grant where deadline<=?)",
        (now,),
    )
    db.execute("delete from off_grant where deadline<?", (now - 7 * 86400,))


def manifest(db, uid, device, style, have, mapping, rows, now):
    from . import recommend as r

    who = identity(db, uid, device)
    if not who:
        abort(403)
    chain, dev, limit = who
    issued = now
    now = int(now)
    withdrawn = [
        tid
        for (tid,) in db.execute(
            """select id from tracks where style=? and
        state in ('withdrawn','quarantined','quarantine')""",
            (style,),
        )
        if tid in have or pilot.authorized(db, uid, tid)
    ]
    items = []
    out = dict(offline_version=1, withdrawn=sorted(withdrawn), offline_allowances=items)
    # No more than two open sessions per account, including the reporting grace.
    opened = db.execute(
        """select g.*,s.tid from off_grant g join rec_sessions s using(sid)
      where s.uid=? and s.ended=0 and g.deadline>?""",
        (uid, now),
    ).fetchall()
    for g in opened:
        if g["chain"] != chain or g["expires"] <= now or g["tid"] not in have:
            continue
        t = g["tid"]
        if (
            t not in mapping
            or not pilot.authorized(db, uid, t)
            or not r.can_fetch(db, uid, t, now)
        ):
            continue
        q = db.execute(
            "select details from tracks join media using(id) where id=? and approved=1 and state='live' and sha=?",
            (t, g["sha"]),
        ).fetchone()
        if q and r.available(json.loads(q[0]), now):
            items.append(json.loads(g["payload"]))
    slots = 2 - len(opened)
    deadline = min(limit, now + 3600)
    expiry = min(deadline, now + 900)
    for t in sorted(have & rows.keys()):
        if slots <= 0:
            break
        if not pilot.authorized(db, uid, t):
            continue
        cached = db.execute(
            """select c.sha from off_cache c join tracks t on t.id=c.tid and c.sha=t.sha
           where c.chain=? and c.tid=? and c.n=c.total and c.n>0""",
            (chain, t),
        ).fetchone()
        if not cached:
            continue
        details = json.loads(rows[t]["details"])
        duration = details["duration"]
        if (
            duration >= expiry - now
            or (details.get("expires_at") or deadline) < deadline
        ):
            continue
        pool, batch = mapping[t]
        token = secrets.token_urlsafe(32)
        sid = r._digest(token)
        obj = dict(
            device=dev,
            style=style,
            pool=pool,
            batch=batch,
            id=t,
            play_limit=policy.limit(db, t),
            liked=policy.liked(db, uid, t),
            title=rows[t]["title"],
            duration=duration,
            sha256=cached[0],
            session=token,
            expires_at=expiry,
            report_until=deadline,
        )
        db.execute(
            "insert into rec_sessions(sid,uid,tid,issued) values(?,?,?,?)",
            (sid, uid, t, issued),
        )
        db.execute(
            "insert into off_grant values(?,?,?,?,?,?,?)",
            (sid, chain, dev, cached[0], expiry, deadline, json.dumps(obj)),
        )
        items.append(obj)
        slots -= 1
    return out


def verify(db, uid, key, now):
    row = db.execute("select * from off_grant where sid=?", (key,)).fetchone()
    if not row:
        return False
    who = identity(db, uid)
    if not who or who[:2] != (row["chain"], row["device"]):
        abort(403)
    if db.execute(
        "select 1 from played_receipts where uid=? and sid=?", (uid, key)
    ).fetchone():
        return True
    if now >= row["deadline"]:
        abort(410)
    q = db.execute(
        "select tid,sha from rec_sessions join tracks on tid=id where sid=? and uid=?",
        (key, uid),
    ).fetchone()
    if not row["payload"]:
        abort(404)
    if (
        not q
        or q[1] != row["sha"]
        or not pilot.authorized(db, uid, q[0])
        or not pilot.enabled(db, uid)
    ):
        abort(403)
    return True
