# SPDX-License-Identifier: AGPL-3.0-only
"""Private pilot lanes. Only the caller holding BEGIN IMMEDIATE writes state."""

import json, re
from datetime import datetime
from datetime import timezone, timedelta

TZ = "Asia/Shanghai"
EPOCH = 7200
CAP = 5
TARGET = {"main": 4, "emergency": 4}
SIZE = {"main": 40, "emergency": 8}
THRESHOLD = {p: n * CAP // 2 for p, n in SIZE.items()}
SCHEMA = """
create table if not exists pilot_user(uid primary key);
create table if not exists pilot_lane(style text,pool text,head integer,active integer,last_slot integer default -1,target integer not null default 4,primary key(style,pool));
create table if not exists pilot_batch(style text,pool text,batch integer,primary key(style,pool,batch));
create table if not exists pilot_member(tid primary key,style text,pool text,batch integer,cap integer not null check(cap between 1 and 100));
create index if not exists pilot_by_lane on pilot_member(style,pool,batch);
create table if not exists pilot_grant(uid text,style text,pool text,batch integer,issued_at real,primary key(uid,style,pool,batch));
create table if not exists pilot_demand(uid text,style text,pool text,due_slot integer,requested_at real,reason text,primary key(uid,style,pool));
create table if not exists pilot_debt(style text,pool text,batch integer,kind text,created_at real,primary key(style,pool,batch));
create table if not exists pilot_play(uid text,style text,pool text,played_at real,primary key(uid,style,pool));
create table if not exists pilot_y_half(uid text,style text,batch integer,primary key(uid,style,batch));
create table if not exists pilot_fallback(uid text,style text,state text,primary key(uid,style));
create table if not exists pilot_legacy(uid text,tid text,style text,pool text,primary key(uid,tid));
"""


def install(db):
    db.executescript(SCHEMA)
    if not any(r[1] == "target" for r in db.execute("pragma table_info(pilot_lane)")):
        db.execute(
            "alter table pilot_lane add column target integer not null default 4"
        )


def slot(now):
    local = datetime.fromtimestamp(now, timezone(timedelta(hours=8)))
    return int(
        local.replace(
            hour=local.hour - local.hour % 2, minute=0, second=0, microsecond=0
        ).timestamp()
    )


def enabled(db, uid):
    return bool(
        uid
        and db.execute(
            "select 1 from pilot_user join users on uid=id where uid=? and active=1",
            (uid,),
        ).fetchone()
    )


def lanes(db, style):
    return dict(
        db.execute(
            "select pool,head from pilot_lane where style=? and active=1", (style,)
        )
    )


def assignment_lanes(db, uid, style):
    a = lanes(db, style)
    g = last(db, uid, style, "main")
    if g and "main" not in a:
        a["main"] = g[0]
    return a


def _catalog(db, style, pool, uid=None, g=None):
    join = (
        " join pilot_member i on i.tid=t.id and i.style=:style and i.pool=:pool and i.batch=:g "
        if g is not None
        else " left join pilot_member i on i.tid=t.id "
    )
    return db.execute(
        """select t.id,t.sha,md.details,coalesce(p.n,0),(1+EXISTS(SELECT 1 FROM listener_likes l WHERE l.uid=:uid AND l.tid=t.id))*coalesce(i.cap,cp.play_limit,6)
      from tracks t join media md using(id) join pool_members m on m.tid=t.id """
        + join
        + """
      left join cohort_play_policy cp on cp.style=m.style and cp.pool=m.pool and cp.batch=m.batch
      left join personal_plays p on p.tid=t.id and p.uid=:uid
      left join votes v on v.tid=t.id and v.uid=:uid
      where t.style=:style and m.pool=:pool and t.approved=1 and t.state='live' and
      p.reached_at is null and v.tid is null and coalesce(p.n,0)<(1+EXISTS(SELECT 1 FROM listener_likes l WHERE l.uid=:uid AND l.tid=t.id))*coalesce(i.cap,cp.play_limit,6)""",
        dict(style=style, pool=pool, g=g, uid=uid),
    )


def stage(db, style, pool, g, attested, available, now):
    """Caller supplies publisher-verified (id -> expected digest) dictionary, not client supplied."""
    if (
        pool not in SIZE
        or type(g) != int
        or g < 1
        or type(attested) != dict
        or len(attested) != SIZE[pool]
    ):
        raise ValueError("need a whole distinct batch")
    eligible = {
        tid: digest
        for tid, digest, details, _, _ in _catalog(db, style, pool)
        if available(json.loads(details), now)
    }
    if not all(
        re.fullmatch("[a-f0-9]{32}", tid) and eligible.get(tid) == digest
        for tid, digest in attested.items()
    ):
        raise ValueError("unapproved/mismatched media")
    if db.execute(
        "select 1 from pilot_batch where style=? and pool=? and batch=?",
        (style, pool, g),
    ).fetchone():
        old = dict(
            db.execute(
                "select t.id,t.sha from pilot_member join tracks t on tid=t.id where pilot_member.style=? and pool=? and batch=?",
                (style, pool, g),
            )
        )
        if old == attested:
            return
        if (
            ready(db, style, pool, g, available, now)
            or db.execute(
                "select 1 from pilot_grant where style=? and pool=? and batch=?",
                (style, pool, g),
            ).fetchone()
        ):
            raise ValueError("immutable healthy or issued batch")
        # An unissued reserve that failed approval can be restaged in this transaction.
        db.execute(
            "delete from pilot_member where style=? and pool=? and batch=?",
            (style, pool, g),
        )
        db.execute(
            "delete from pilot_batch where style=? and pool=? and batch=?",
            (style, pool, g),
        )
    if db.execute(
        "select 1 from pilot_lane where style=? and pool=? and head>=?",
        (style, pool, g),
    ).fetchone():
        raise ValueError("cannot replace served batch")
    for tid in attested:
        if db.execute(
            """select 1 from pilot_legacy where tid=? union all select 1 from pool_slots where tid=?
          union all select 1 from rec_sessions where tid=? union all select 1 from rec_consumed where tid=? union all select 1 from rec_delivery where tid=?""",
            (tid, tid, tid, tid, tid),
        ).fetchone():
            raise ValueError("already served before staging")
        if db.execute(
            "select 1 from personal_plays where tid=? and (n>0 or reached_at is not null)",
            (tid,),
        ).fetchone():
            raise ValueError("retired or exhausted track cannot fill a pilot batch")
    db.executemany(
        "insert into pilot_member values(?,?,?,?,?)",
        [(tid, style, pool, g, CAP) for tid in sorted(attested)],
    )
    db.execute("insert into pilot_batch values(?,?,?)", (style, pool, g))
    db.execute(
        "delete from pilot_debt where style=? and pool=? and batch=?", (style, pool, g)
    )


def activate(db, style, pool, available, now, hot_target=None):
    target = TARGET[pool] if hot_target is None else hot_target
    if (
        type(target) != int
        or target not in (3, 4)
        or (pool == "emergency" and target != 4)
    ):
        raise ValueError("invalid hot capacity target")
    if not all(ready(db, style, pool, g, available, now) for g in (1, 2, 3)):
        raise ValueError("current, ready and first reserve all required")
    db.execute(
        """insert into pilot_lane(style,pool,head,active,last_slot,target) values(?,?,1,1,-1,?)
        on conflict(style,pool) do update set active=1,target=excluded.target""",
        (style, pool, target),
    )


def ready(db, style, pool, g, available, now):
    return (
        sum(
            available(json.loads(details), now)
            for _, _, details, _, _ in _catalog(db, style, pool, g=g)
        )
        == SIZE[pool]
    )


def last(db, uid, style, pool):
    return db.execute(
        "select batch,issued_at from pilot_grant where uid=? and style=? and pool=? order by batch desc limit 1",
        (uid, style, pool),
    ).fetchone()


def authorized(db, uid, tid):
    return bool(
        db.execute(
            """select 1 from pilot_member m join pilot_grant g on m.style=g.style
        and m.pool=g.pool and m.batch=g.batch where g.uid=? and m.tid=? union all
        select 1 from pilot_legacy where uid=? and tid=?""",
            (uid, tid, uid, tid),
        ).fetchone()
    )


def remaining(db, uid, style, pool, available, now):
    return sum(
        cap - n
        for tid, _, detail, n, cap in _catalog(db, style, pool, uid=uid)
        if authorized(db, uid, tid) and available(json.loads(detail), now)
    )


def eligible(db, uid, style, pool, available, now):
    g = last(db, uid, style, pool)
    if not g:
        return False
    if remaining(db, uid, style, pool, available, now) >= THRESHOLD[pool]:
        return False
    return bool(
        db.execute(
            "select 1 from pilot_play where uid=? and style=? and pool=? and played_at>?",
            (uid, style, pool, g[1]),
        ).fetchone()
    )


def played(db, uid, tid, now):
    if enabled(db, uid) and authorized(db, uid, tid):
        db.execute(
            """insert into pilot_play select ?,style,pool,? from pool_members where tid=?
          on conflict(uid,style,pool) do update set played_at=max(excluded.played_at,pilot_play.played_at)""",
            (uid, now, tid),
        )


def bootstrap(db, uid, style, pool, head, now):
    if not last(db, uid, style, pool):
        db.execute(
            "insert or ignore into pilot_grant values(?,?,?,?,?)",
            (uid, style, pool, head, now),
        )


def emergency_fallback(db, uid, style, available, now, tid=None):
    """On the actual active Y cohort's 20th valid play; retry only already latched stock waits."""
    if not enabled(db, uid) or "emergency" not in lanes(db, style):
        return None
    row = db.execute(
        "select state from pilot_fallback where uid=? and style=?", (uid, style)
    ).fetchone()
    if tid:
        cohort = db.execute(
            """select m.batch from pilot_member m join pilot_grant g
          on g.style=m.style and g.pool=m.pool and g.batch=m.batch and g.uid=?
          where m.tid=? and m.style=? and m.pool='emergency'""",
            (uid, tid, style),
        ).fetchone()
        if cohort:
            used = db.execute(
                """select coalesce(sum(min(t.cap,p.n)),0) from pilot_member t join personal_plays p on p.tid=t.tid
               where p.uid=? and t.style=? and t.pool='emergency' and t.batch=?""",
                (uid, style, cohort[0]),
            ).fetchone()[0]
            if (
                used >= 20
                and db.execute(
                    "insert or ignore into pilot_y_half values(?,?,?)",
                    (uid, style, cohort[0]),
                ).rowcount
            ):
                row = ("waiting_stock",)
    if not row or row[0] != "waiting_stock":
        return row[0] if row else None
    x = last(db, uid, style, "main")
    if remaining(db, uid, style, "main", available, now) > 0:
        state = "existing"
    else:
        head = lanes(db, style).get("main", 1)
        if not ready(db, style, "main", head, available, now):
            state = "waiting_stock"
        elif x and x[0] == head:
            state = "awaiting_main_rotation"
        else:
            db.execute(
                "insert or ignore into pilot_grant values(?,?,?,?,?)",
                (uid, style, "main", head, now),
            )
            state = "granted_current"
    db.execute(
        """insert into pilot_fallback values(?,?,?) on conflict(uid,style)
       do update set state=excluded.state where pilot_fallback.state!=excluded.state""",
        (uid, style, state),
    )
    return state


def request(db, uid, style, pool, available, now):
    if (
        enabled(db, uid)
        and pool in lanes(db, style)
        and eligible(db, uid, style, pool, available, now)
    ):
        db.execute(
            "insert or ignore into pilot_demand values(?,?,?,?,?,?)",
            (uid, style, pool, slot(now) + EPOCH, now, "checkpoint"),
        )


def checkpoint(db, available, now):
    when = slot(now)
    result = []
    for style, pool, h, last_slot, target in db.execute(
        "select style,pool,head,last_slot,target from pilot_lane where active=1"
    ).fetchall():
        if last_slot >= when:
            continue
        pending = [
            uid
            for (uid,) in db.execute(
                "select uid from pilot_demand where style=? and pool=? and due_slot<=?",
                (style, pool, when),
            )
        ]
        if not pending:
            continue
        valid = [uid for uid in pending if enabled(db, uid)]
        for uid in pending:
            if uid not in valid:
                db.execute(
                    "delete from pilot_demand where uid=? and style=? and pool=?",
                    (uid, style, pool),
                )
        if not valid:
            continue
        missing = [
            g for g in (h + 1, h + 2) if not ready(db, style, pool, g, available, now)
        ]
        if missing:
            db.executemany(
                "update pilot_demand set reason='waiting_stock' where uid=? and style=? and pool=? and reason!='waiting_stock'",
                [(uid, style, pool) for uid in valid],
            )
            for g in missing:
                db.execute(
                    "insert or ignore into pilot_debt values(?,?,?,?,?)",
                    (style, pool, g, "successor" if g == h + 1 else "reserve", now),
                )
            continue
        # Checkpoint advances only the lane; each account retrieves current on its own reconnect.
        db.execute(
            "update pilot_lane set head=?,last_slot=? where style=? and pool=?",
            (h + 1, when, style, pool),
        )
        db.executemany(
            "delete from pilot_demand where uid=? and style=? and pool=?",
            [(uid, style, pool) for uid in valid],
        )
        for wanted in range(h + 2, h + target + 1):
            db.execute(
                "insert or ignore into pilot_debt select ?,?,?,?,? where not exists(select 1 from pilot_batch where style=? and pool=? and batch=?)",
                (
                    style,
                    pool,
                    wanted,
                    "successor" if wanted == h + 2 else "reserve",
                    now,
                    style,
                    pool,
                    wanted,
                ),
            )
        result.append((style, pool, h + 1, len(valid)))
    return result


def view(db, uid, style, available, now):
    result = {}
    for pool, head in assignment_lanes(db, uid, style).items():
        g = last(db, uid, style, pool)
        p = db.execute(
            "select reason from pilot_demand where uid=? and style=? and pool=?",
            (uid, style, pool),
        ).fetchone()
        result[pool] = dict(
            size=SIZE[pool],
            threshold=THRESHOLD[pool],
            remaining_plays=remaining(db, uid, style, pool, available, now),
            head_batch=head,
            assigned_batch=g[0] if g else None,
            pending=bool(p),
            can_request=(
                pool in lanes(db, style)
                and eligible(db, uid, style, pool, available, now)
            ),
            wait_reason=p[0] if p else None,
            retained_batches=[
                b
                for (b,) in db.execute(
                    "select batch from pilot_grant where uid=? and style=? and pool=? order by batch",
                    (uid, style, pool),
                )
            ],
        )
    f = db.execute(
        "select state from pilot_fallback where uid=? and style=?", (uid, style)
    ).fetchone()
    return dict(
        version=1,
        emergency_fallback=f[0] if f else None,
        play_limit=CAP,
        timezone=TZ,
        checkpoint_seconds=EPOCH,
        next_checkpoint_at=slot(now) + EPOCH,
        pools=result,
    )


def filter_mapping(db, uid, style, mapping):
    for pool in assignment_lanes(db, uid, style):
        for tid, b in db.execute(
            "select m.tid,coalesce(p.batch,m.batch) from pool_members m left join pilot_member p using(tid) where m.style=? and m.pool=?",
            (style, pool),
        ):
            if authorized(db, uid, tid):
                mapping[tid] = (pool, b)
            else:
                mapping.pop(tid, None)
    return mapping
