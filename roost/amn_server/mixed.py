# SPDX-License-Identifier: AGPL-3.0-only
"""Opt-in, account-scoped rolling main pool over the existing verified private catalog."""

import json

SIZE = 40
LOW = 120
PERIOD = 900
SCHEMA = """
create table if not exists mx_lane(style text primary key,head integer not null default 1);
create table if not exists mx_batch(style text,g integer,primary key(style,g));
create table if not exists mx_track(tid text primary key,style text,g integer);
create index if not exists mx_cohort on mx_track(style,g);
create table if not exists mx_grant(uid text,style text,g integer,issued real not null,primary key(uid,style,g));
create table if not exists mx_legacy(uid text,tid text,primary key(uid,tid));
create table if not exists mx_pending(style text primary key,g integer,due integer);
create table if not exists mx_restock(style text,g integer,primary key(style,g));
"""


def install(db):
    db.executescript(SCHEMA)


def lane(db, style):
    return db.execute("select head from mx_lane where style=?", (style,)).fetchone()


def _catalog(db, style, g=None, uid=None):
    table = (
        " join mx_track x on x.tid=t.id and x.style=t.style and x.g=:g"
        if g is not None
        else ""
    )
    sql = (
        """select t.id,j.details,coalesce(p.n,0) as n,(1+EXISTS(SELECT 1 FROM listener_likes l WHERE l.uid=:uid AND l.tid=t.id))*coalesce(cp.play_limit,6) as lim
      from tracks t join media j using(id) join pool_members m on m.tid=t.id
      left join cohort_play_policy cp on cp.style=m.style and cp.pool=m.pool and cp.batch=m.batch
      left join personal_plays p on p.tid=t.id and p.uid=:uid
      left join votes v on v.tid=t.id and v.uid=:uid"""
        + table
        + """
      where t.style=:style and t.approved=1 and t.state='live' and m.pool='main'
      and p.reached_at is null and v.tid is null and coalesce(p.n,0)<(1+EXISTS(SELECT 1 FROM listener_likes l WHERE l.uid=:uid AND l.tid=t.id))*coalesce(cp.play_limit,6)"""
    )
    return db.execute(sql, dict(g=g, uid=uid, style=style))


def stage(db, style, g, ids, owner, available, now):
    ids = set(ids)
    if len(ids) != SIZE or g < 1:
        raise ValueError("full distinct X40 cohort required")
    eligible = {
        r[0] for r in _catalog(db, style, uid=owner) if available(json.loads(r[1]), now)
    }
    if not ids.issubset(eligible):
        raise ValueError("unplayable cohort member")
    if g > 1 and any(legacy_known(db, owner, tid) for tid in ids):
        raise ValueError("reserve cohort already assigned to owner")
    if db.execute(
        "select 1 from mx_batch where style=? and g=?", (style, g)
    ).fetchone():
        raise ValueError("already staged")
    db.executemany(
        "insert into mx_track values(?,?,?)", [(tid, style, g) for tid in sorted(ids)]
    )
    db.execute("insert into mx_batch values(?,?)", (style, g))
    db.execute("delete from mx_restock where style=? and g=?", (style, g))


def enroll(db, style):
    if (
        db.execute(
            "select count(*) from mx_batch where style=? and g in (1,2)", (style,)
        ).fetchone()[0]
        != 2
    ):
        raise ValueError("require two ready cohorts")
    db.execute("insert into mx_lane(style) values(?)", (style,))
    # Keep only established per-account assignments, never trust arbitrary client cache claims.
    db.execute(
        """insert or ignore into mx_legacy select distinct x.uid,x.tid from
      (select uid,tid from pool_slots union select uid,tid from rec_sessions union
       select uid,tid from rec_consumed) x join pool_members m using(tid)
       where m.pool='main' and m.style=?""",
        (style,),
    )


def legacy_known(db, uid, tid):
    return bool(
        db.execute(
            """select 1 from pool_slots where uid=? and tid=?
       union all select 1 from rec_sessions where uid=? and tid=?
       union all select 1 from rec_consumed where uid=? and tid=?""",
            (uid, tid, uid, tid, uid, tid),
        ).fetchone()
    )


def access(db, uid, tid):
    return bool(
        db.execute(
            """select 1 from mx_legacy where uid=? and tid=?
       union all select 1 from mx_track t join mx_grant g using(style,g) where g.uid=? and t.tid=?""",
            (uid, tid, uid, tid),
        ).fetchone()
    )


def remaining(db, uid, style, available, now):
    return sum(
        max(0, cap - n)
        for tid, details, n, cap in _catalog(db, style, uid=uid)
        if access(db, uid, tid) and available(json.loads(details), now)
    )


def checkpoint(db, style, available, now):
    row = db.execute("select g,due from mx_pending where style=?", (style,)).fetchone()
    if not row or row[1] > int(now) // PERIOD * PERIOD:
        return
    g = row[0]
    if not db.execute(
        "select 1 from mx_batch where style=? and g=?", (style, g)
    ).fetchone():
        return
    if sum(available(json.loads(r[1]), now) for r in _catalog(db, style, g=g)) != SIZE:
        return
    db.execute("update mx_lane set head=? where style=? and head=?", (g, style, g - 1))
    db.execute("delete from mx_pending where style=?", (style,))
    for next_g in range(g + 1, g + 4):
        db.execute(
            "insert or ignore into mx_restock select ?,? where not exists(select 1 from mx_batch where style=? and g=?)",
            (style, next_g, style, next_g),
        )


def refresh(db, uid, style, available, now, assign, demand=False):
    h = lane(db, style)[0]
    last = db.execute(
        "select g,issued from mx_grant where uid=? and style=? order by g desc limit 1",
        (uid, style),
    ).fetchone()
    credits = remaining(db, uid, style, available, now)
    if assign and last is None:
        db.execute(
            "insert or ignore into mx_grant values(?,?,?,?)", (uid, style, h, now)
        )
        last = (h, now)
        credits = remaining(db, uid, style, available, now)

    def played(since):
        return bool(
            db.execute(
                """select 1 from rec_consumed r join pool_members m using(tid)
               where r.uid=? and m.style=? and m.pool='main' and r.ts>? limit 1""",
                (uid, style, since),
            ).fetchone()
        )

    can = bool(last and credits < LOW and played(last[1]))
    if demand and can:
        if last[0] == h:
            db.execute(
                "insert or ignore into mx_pending values(?,?,?)",
                (style, h + 1, (int(now) // PERIOD + 1) * PERIOD),
            )
            db.execute(
                "insert or ignore into mx_restock select ?,? where not exists(select 1 from mx_batch where style=? and g=?)",
                (style, h + 1, style, h + 1),
            )
            checkpoint(db, style, available, now)
            h = lane(db, style)[0]
        if last[0] < h:
            db.execute(
                "insert or ignore into mx_grant values(?,?,?,?)", (uid, style, h, now)
            )
            last = (h, now)
            credits = remaining(db, uid, style, available, now)
            can = False
    pending = db.execute("select g from mx_pending where style=?", (style,)).fetchone()
    return dict(
        threshold=LOW,
        remaining_plays=credits,
        headline_batch=h,
        pending_batch=pending[0] if pending else None,
        can_request=can,
        retained_batches=[
            g
            for (g,) in db.execute(
                "select g from mx_grant where uid=? and style=? order by g",
                (uid, style),
            )
        ],
    )


def label(db, tid, fallback):
    r = db.execute("select g from mx_track where tid=?", (tid,)).fetchone()
    return r[0] if r else fallback
