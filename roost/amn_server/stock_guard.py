# SPDX-License-Identifier: AGPL-3.0-only
"""Private pilot producer-side checks. No filesystem deletion interface."""

import hashlib, os, sqlite3, json, time
from . import pilot, resume


def proof(state, tid, style, suffix, digest):
    path = state.track_path(tid, style, suffix)
    f, st = state.open_track(tid, path)
    with f:
        if not st.st_size or hashlib.file_digest(f, "sha256").hexdigest() != digest:
            raise ValueError("pin")
        if not os.path.samestat(path.stat(), st) or st.st_size != path.stat().st_size:
            raise ValueError("replaced")
    return dict(id=tid, bytes=st.st_size, sha256=digest, etag='"' + digest + '"')


def attest(db, state, style, pool, g, available, now):
    if not pilot.ready(db, style, pool, g, available, now):
        return {}
    rows = db.execute(
        """select t.id,m.suffix,t.sha from pilot_member p join tracks t on t.id=p.tid
      join media m on m.id=t.id where p.style=? and p.pool=? and p.batch=? and t.style=p.style
      and t.approved=1 and t.state='live' order by t.id""",
        (style, pool, g),
    ).fetchall()
    if len(rows) != pilot.SIZE[pool] or len({x[2] for x in rows}) != len(rows):
        return {}
    try:
        return {tid: proof(state, tid, style, suf, dig) for tid, suf, dig in rows}
    except (ValueError, KeyError, OSError, RuntimeError):
        return {}


def checkpoint(db, state, available, now):
    """Same transaction as pilot.checkpoint. Suppress only unverifiable lanes for this check."""
    if not db.in_transaction:
        raise RuntimeError("use state.db() writer")
    when = pilot.slot(now)
    deferred = []
    for st, p, h, prev in db.execute(
        """select style,pool,head,last_slot from pilot_lane l where active=1 and last_slot<?
         and exists(select 1 from pilot_demand d where d.style=l.style and d.pool=l.pool and d.due_slot<=?)""",
        (when, when),
    ).fetchall():
        # Do not hash complete cohorts on every watch tick while stock is visibly incomplete.
        missing = [
            g for g in (h + 1, h + 2) if not pilot.ready(db, st, p, g, available, now)
        ]
        if not missing:
            missing = [
                g
                for g in (h + 1, h + 2)
                if not attest(db, state, st, p, g, available, now)
            ]
        if not missing:
            continue
        db.execute(
            "update pilot_demand set reason='waiting_stock' where style=? and pool=? and due_slot<=?",
            (st, p, when),
        )
        for g in missing:
            db.execute(
                "insert or ignore into pilot_debt values(?,?,?,?,?)",
                (st, p, g, "successor" if g == h + 1 else "reserve", now),
            )
        deferred.append((prev, st, p))
        db.execute(
            "update pilot_lane set last_slot=? where style=? and pool=?", (when, st, p)
        )
    try:
        changes = pilot.checkpoint(db, available, now)
        for st, p, h, _ in changes:
            db.execute(
                "delete from pilot_debt where style=? and pool=? and batch in (?,?)",
                (st, p, h, h + 1),
            )
        return changes
    finally:
        db.executemany(
            "update pilot_lane set last_slot=? where style=? and pool=?", deferred
        )


def retention(db, tid, now):
    """Fail closed. A label is never permission to unlink or revoke existing holders."""
    protections = set()
    if resume.protected(db, tid, now):
        protections.add("download")
    row = db.execute(
        """select m.batch,l.head,l.active,t.lease from pilot_member m join pilot_lane l using(style,pool)
       join tracks t on m.tid=t.id where m.tid=?""",
        (tid,),
    ).fetchone()
    if not row or not row[2]:
        protections.add("legacy_or_unmanaged")
    else:
        if row[0] >= row[1]:
            protections.add("shelf")
        if row[3] > now:
            protections.add("audio")
    if db.execute(
        """select 1 from pilot_member m join pilot_grant g using(style,pool,batch) where m.tid=?
       union all select 1 from pilot_legacy where tid=? union all select 1 from pool_slots where tid=?
       union all select 1 from rec_sessions where tid=? and ended=0""",
        (tid,) * 4,
    ).fetchone():
        protections.add("reference")
    # Never delete pins (including bootstrapped media). No expiry can prove absence of an open stream.
    return {"holds": sorted(protections), "physical_delete": False}
