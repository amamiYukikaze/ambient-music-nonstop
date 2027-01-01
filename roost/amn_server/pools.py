# SPDX-License-Identifier: AGPL-3.0-only
from . import policy
from . import mixed
from . import pilot
from . import resume

"""Private pool v1. Reclamation is metadata only, never filesystem deletion."""
import hashlib, json, re
from flask import abort, jsonify, request
from . import recommend as r

WEEK = 604800


def active(db, style, uid=None):
    a = {
        t: (p, b)
        for t, p, b in db.execute(
            "select tid,pool,batch from pool_members where style=? and soft is null",
            (style,),
        )
    }
    if uid is not None and mixed.lane(db, style):
        for t, b in db.execute(
            "select tid,batch from pool_members where style=? and pool='main'", (style,)
        ):
            if mixed.access(db, uid, t):
                a[t] = ("main", mixed.label(db, t, b))
            else:
                a.pop(t, None)
    elif uid is not None:
        for t, b in db.execute(
            "select tid,batch from pool_members where style=? and pool='main' and soft is not null",
            (style,),
        ):
            if mixed.legacy_known(db, uid, t):
                a[t] = ("main", b)
    for (tid,) in db.execute("select tid from pilot_member where style=?", (style,)):
        a.pop(tid, None)
    return pilot.filter_mapping(db, uid, style, a) if pilot.enabled(db, uid) else a


def retire(db, style, batch, now):
    assert db.execute(
        "select 1 from pool_members where style=? and pool='main' and batch>? and soft is null",
        (style, batch),
    ).fetchone()
    db.execute(
        "update pool_members set soft=? where pool='main' and style=? and batch=? and soft is null",
        (now, style, batch),
    )


def sweep(db, now):
    db.execute(
        """insert or ignore into pool_review select t.id,:now from tracks t join pool_members m on t.id=m.tid
      where m.soft<=:week and t.lease<=:now and not exists
      (select 1 from
       (select uid,tid from pool_slots union select uid,tid from rec_sessions union select uid,tid from rec_consumed) a
       join users u on u.id=a.uid and u.active=1
       left join personal_plays p on p.uid=a.uid and p.tid=a.tid
       left join votes v on v.uid=a.uid and v.tid=a.tid
       left join cohort_play_policy cp on cp.style=m.style and cp.pool=m.pool and cp.batch=m.batch
       where a.tid=t.id and p.reached_at is null and v.tid is null and coalesce(p.n,0)<(1+EXISTS(SELECT 1 FROM listener_likes l WHERE l.uid=a.uid AND l.tid=t.id))*coalesce(cp.play_limit,6))
      and not exists(select 1 from pilot_xfer x,json_each(x.items) z where x.expires>:now and json_extract(z.value,'$.id')=t.id)
      and not exists(select 1 from rec_sessions s where s.tid=t.id and ended=0 and issued>:life)
      and not exists(select 1 from pool_devices d where d.style=m.style and d.seen>:active and d.seen<=m.soft)""",
        dict(
            now=now, week=now - WEEK, life=now - r.SESSION_LIFE, active=now - 4 * WEEK
        ),
    )


def readable(db, uid, tid, now):
    lane = db.execute(
        "select style,pool,soft from pool_members where tid=?", (tid,)
    ).fetchone()
    if db.execute("select 1 from pilot_member where tid=?", (tid,)).fetchone():
        return bool(
            lane
            and pilot.enabled(db, uid)
            and lane[1] in pilot.assignment_lanes(db, uid, lane[0])
            and pilot.authorized(db, uid, tid)
        )
    if (
        lane
        and pilot.enabled(db, uid)
        and lane[1] in pilot.assignment_lanes(db, uid, lane[0])
    ):
        return pilot.authorized(db, uid, tid)
    if lane and lane[1] == "main":
        if mixed.lane(db, lane[0]):
            return mixed.access(db, uid, tid)
        if lane[2] is not None and mixed.legacy_known(db, uid, tid):
            return True
    return db.execute(
        """select 1 from pool_members where tid=? and (soft is null or exists
    (select 1 from rec_sessions where uid=? and tid=? and issued>? and ended=0))""",
        (tid, uid, tid, now - r.SESSION_LIFE),
    ).fetchone()


def select(db, rows, body, once):
    pool = body.get("pool")
    target = body.get("track_id")
    if (
        ("pool" in body and pool not in ("main", "emergency"))
        or ("track_id" in body and (type(target) != str or not r.ID.fullmatch(target)))
        or ((pool or target) and not once)
    ):
        abort(400)
    mapping = active(db, body["style"], request.uid)
    return [
        x
        for x in rows
        if x["id"] in mapping
        and (not pool or mapping[x["id"]][0] == pool)
        and (not target or target == x["id"])
    ], mapping


def evaluate(db, uid, st, now):
    # Count distinct usable seconds, never increment on requests or downloads.
    mapping = active(db, st, uid)
    rows = {
        x["id"]: x
        for x in r._pool(db, uid, st, "", now, True)
        if x["id"] in mapping and r.available(json.loads(x["details"]), now)
    }
    stock = {
        x["id"]: x
        for x in r._pool(db, uid, st, "", now, True, stock=True)
        if x["id"] in mapping and r.available(json.loads(x["details"]), now)
    }
    used = {
        x[0]
        for x in db.execute(
            "select distinct pool from rec_consumed c join pool_members m using(tid) where uid=? and style=? and ts>?",
            (uid, st, now - WEEK),
        )
    }
    enabled = "main" in used or bool(
        db.execute(
            "select 1 from pool_opt where uid=? and style=? and enabled=1", (uid, st)
        ).fetchone()
    )
    for pool in ("main", "emergency"):
        seconds = sum(
            json.loads(x["details"])["duration"]
            for t, x in stock.items()
            if mapping[t][0] == pool
        )
        demand = enabled if pool == "main" else pool in used
        target = 8400 if pool == "main" else 600
        needed = (
            min(2, max(0, __import__("math").ceil((target - seconds) / 150)))
            if demand
            else 0
        )
        db.execute(
            "replace into pool_demand values(?,?,?,?,?,?)",
            (uid, st, pool, seconds, needed, now),
        )
    return mapping, rows, enabled


def consumed(db, uid, tid, now):
    st = db.execute("select style from pool_members where tid=?", (tid,)).fetchone()
    if st:
        pilot.played(db, uid, tid, now)
        p = db.execute("select pool from pool_members where tid=?", (tid,)).fetchone()
        if p and p[0] == "emergency":
            pilot.emergency_fallback(db, uid, st[0], r.available, now, tid)
        evaluate(db, uid, st[0], now)


def install(app, state):
    with state.db() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS pool_members(tid text primary key,style text,pool text,batch integer,soft real);
        CREATE TABLE IF NOT EXISTS pool_devices(uid text,style text,device blob,seen real,primary key(uid,style,device));
        CREATE TABLE IF NOT EXISTS pool_opt(uid text,style text,enabled integer,primary key(uid,style));
        CREATE TABLE IF NOT EXISTS pool_review(tid text primary key,queued real);
        CREATE TABLE IF NOT EXISTS pool_demand(uid text,style text,pool text,seconds real,needed integer,updated real,primary key(uid,style,pool));
        CREATE TABLE IF NOT EXISTS pool_revision(uid text,style text,revision integer,primary key(uid,style));
        CREATE VIEW IF NOT EXISTS pool_restock AS
          select style,pool,max(needed) as quantity,min(seconds) as low_seconds,max(updated) as sampled
          from pool_demand join users on uid=users.id where active=1 and needed>0 and updated>strftime('%s','now')-900
          group by style,pool;
        CREATE TABLE IF NOT EXISTS pool_slots(uid text,tid text,primary key(uid,tid));
        CREATE TRIGGER IF NOT EXISTS pool_used AFTER INSERT ON rec_consumed BEGIN
          DELETE FROM pool_slots WHERE uid=new.uid and tid=new.tid;
        END;
        """)
        mixed.install(db)
        pilot.install(db)
        resume.install(db)
        # Only explicit, transactionally sealed objects enter the catalog.
    resume.register(app, state, lambda: r.clock())

    @app.post("/v2/pools/manifest")
    def manifest():
        b = request.json
        if (
            type(b) != dict
            or set(b)
            - {
                "version",
                "style",
                "device",
                "have",
                "main",
                "demand_main",
                "demand_pools",
                "get_pools",
                "get_id",
            }
            or type(b.get("version")) != int
            or b["version"] not in (1, 3)
        ):
            abort(400)
        if b.get("version") != 3:
            abort(426)
        st, device, have = b.get("style"), b.get("device"), b.get("have")
        if (
            type(st) != str
            or st not in r.WEIGHTS
            or type(device) != str
            or not re.fullmatch("[A-Za-z0-9_-]{8,64}", device)
            or type(have) != list
            or len(have) > 150
            or any(type(x) != str or not r.ID.fullmatch(x) for x in have)
            or (
                type(b.get("main", False)) != bool
                or type(b.get("demand_main", False)) != bool
            )
        ):
            abort(400)
        requested = b.get("demand_pools", [])
        if (
            type(requested) != list
            or len(requested) > 2
            or any(type(p) != str or p not in pilot.SIZE for p in requested)
        ):
            abort(400)
        gets = b.get("get_pools", [])
        rid = b.get("get_id")
        if (
            type(gets) != list
            or len(gets) > 2
            or any(type(p) != str or p not in pilot.SIZE for p in gets)
            or len(set(gets)) != len(gets)
        ):
            abort(400)
        if gets and (type(rid) != str or not re.fullmatch("[A-Za-z0-9_-]{8,64}", rid)):
            abort(400)
        uid = request.uid
        if not uid:
            abort(401)
        now = r.clock()
        have = set(have)
        with state.db() as db:
            r._active(db, uid)
            from . import offline

            sessions = getattr(state, "listener_sessions", False)
            if sessions:
                offline.sweep(db, now)
            if "main" in b:
                db.execute(
                    "replace into pool_opt values(?,?,?)", (uid, st, int(b["main"]))
                )
            db.execute(
                "replace into pool_devices values(?,?,?,?)",
                (uid, st, hashlib.sha256(device.encode()).digest(), now),
            )
            rolling = (
                mixed.refresh(
                    db,
                    uid,
                    st,
                    r.available,
                    now,
                    b.get("main") is True
                    or bool(
                        db.execute(
                            "select 1 from pool_opt where uid=? and style=? and enabled=1",
                            (uid, st),
                        ).fetchone()
                    ),
                    bool(b.get("demand_main")) and b["version"] == 3,
                )
                if mixed.lane(db, st)
                else None
            )
            pilot_lanes = (
                pilot.lanes(db, st)
                if b["version"] == 3 and pilot.enabled(db, uid)
                else {}
            )
            for p, head in pilot_lanes.items():
                if p == "emergency" or b.get("main") or p in requested:
                    pilot.bootstrap(db, uid, st, p, head, now)
                if p in requested:
                    pilot.request(db, uid, st, p, r.available, now)
            if "emergency" in pilot_lanes:
                pilot.emergency_fallback(db, uid, st, r.available, now)
            if pilot_lanes:
                pilot_lanes = pilot.assignment_lanes(db, uid, st)
            downloads = {}
            wait = {}
            if pilot_lanes:
                for p in gets:
                    grant, reason = resume.get(
                        db, state, uid, st, p, rid, r.available, now
                    )
                    if grant:
                        downloads[p] = grant
                        if pilot.eligible(db, uid, st, p, r.available, now):
                            wait[p] = "waiting_new_online"
                    else:
                        wait[p] = reason
            pdata = pilot.view(db, uid, st, r.available, now) if pilot_lanes else None
            if pdata:
                fallback = pdata.get("emergency_fallback")
                if fallback == "granted_current" and "main" not in downloads:
                    x = pilot.last(db, uid, st, "main")
                    grant, reason = resume.get(
                        db,
                        state,
                        uid,
                        st,
                        "main",
                        f"@y-bootstrap-{x[0]}",
                        r.available,
                        now,
                    )
                    if grant:
                        downloads["main"] = grant
                    elif reason:
                        wait["main"] = reason
                pdata.update(
                    downloads=downloads,
                    get_wait=wait,
                    resume=resume.carries(db, uid, st, now),
                    resume_version=1,
                )
            mapping, rows, enabled = evaluate(db, uid, st, now)
            db.execute(
                "insert into pool_revision values(?,?,1) on conflict(uid,style) do update set revision=revision+1",
                (uid, st),
            )
            rev = db.execute(
                "select revision from pool_revision where uid=? and style=?", (uid, st)
            ).fetchone()[0]
            retired = {
                x[0]
                for x in db.execute(
                    f"""select tid from pool_members where style=? and tid in
              (select pp.tid from personal_plays pp join tracks t on pp.tid=t.id where pp.uid=? and (n>=(1+EXISTS(SELECT 1 FROM listener_likes l WHERE l.uid=pp.uid AND l.tid=t.id))*{policy.cap_sql("pool_members", "batch")} or reached_at is not null) union select tid from votes where uid=?)""",
                    (st, uid, r.limit(db), uid),
                )
            }
            safe = [
                t
                for (t,) in db.execute(
                    """select t.id from tracks t join pool_members m on t.id=m.tid where m.style=? and t.lease<=?
                  and not exists(select 1 from rec_sessions where tid=t.id and ended=0 and issued>?)""",
                    (st, now, now - r.SESSION_LIFE),
                )
                if t in have and (t in retired or t not in mapping)
            ]
            slots = {
                t
                for (t,) in db.execute("select tid from pool_slots where uid=?", (uid,))
                if t in mapping and t not in retired
            }
            adds = []
            batches = {}
            for p, size in [
                (
                    "emergency",
                    pilot.SIZE["emergency"] if "emergency" in pilot_lanes else 4,
                ),
                ("main", 40 if rolling or "main" in pilot_lanes else 24),
            ]:
                batches[p] = (
                    rolling["headline_batch"]
                    if rolling and p == "main"
                    else db.execute(
                        "select coalesce(max(batch),0) from pool_members where style=? and pool=? and soft is null",
                        (st, p),
                    ).fetchone()[0]
                )
                ids = sorted(
                    (t for t in rows if mapping[t][0] == p),
                    key=lambda t: (-mapping[t][1], t),
                )
                if p in pilot_lanes:
                    batches[p] = pdata["pools"][p]["assigned_batch"] or 0
                    if not batches[p]:
                        continue
                elif p == "main" and not enabled:
                    continue
                chosen = {t for t in slots if mapping[t][0] == p}
                if p in pilot_lanes:
                    ids = [
                        t
                        for t in ids
                        if db.execute(
                            "select 1 from pilot_member where tid=? and style=? and pool=? and batch=?",
                            (t, st, p, batches[p]),
                        ).fetchone()
                    ]
                    chosen.intersection_update(ids)
                elif rolling and p == "main":
                    # Held prior IDs remain playable; only newest assigned generation gets fresh prefetch.
                    chosen = {t for t in chosen if mapping[t][1] == batches[p]}
                    ids = [
                        t
                        for t in ids
                        if db.execute(
                            "select 1 from mx_track where tid=? and style=? and g=?",
                            (t, st, batches[p]),
                        ).fetchone()
                    ]
                if p == "main" and not rolling and p not in pilot_lanes:
                    ids = [
                        t
                        for t in ids
                        if db.execute(
                            "select 1 from pool_members where tid=? and soft is null",
                            (t,),
                        ).fetchone()
                    ]
                for t in ids:
                    if len(chosen) >= size:
                        break
                    if t not in chosen:
                        db.execute(
                            "insert or ignore into pool_slots values(?,?)", (uid, t)
                        )
                        chosen.add(t)
                for t in sorted(chosen - have):
                    if t in rows:
                        adds.append(
                            dict(
                                id=t,
                                style=st,
                                title=rows[t]["title"],
                                duration=json.loads(rows[t]["details"])["duration"],
                                pool=p,
                                batch=mapping[t][1],
                                play_limit=policy.limit(db, t),
                            )
                        )
            # Cache eviction is separate from service-side reclamation.
            evict = [
                t
                for (t,) in db.execute(
                    """select m.tid from pool_members m where m.pool='main' and m.style=? and m.soft is null
                   and not exists(select 1 from rec_sessions s where s.tid=m.tid and s.uid=? and s.issued>? and s.ended=0)""",
                    (st, uid, now - r.SESSION_LIFE),
                )
                if not rolling
                and "main" not in pilot_lanes
                and t in have
                and t not in safe
                and t in mapping
                and t not in retired
            ]
            if not rolling:
                # Before enough stock for X40, report same-account remaining for known assignments;
                # v3 clients get metadata only and normal downloads/play remain unchanged.
                known = {
                    t
                    for (t,) in db.execute(
                        """select tid from pool_slots where uid=? union
                     select tid from rec_sessions where uid=? union select tid from rec_consumed where uid=?""",
                        (uid, uid, uid),
                    )
                }
                observed = sum(
                    max(0, cap - n)
                    for tid, detail, n, cap in mixed._catalog(db, st, uid=uid)
                    if tid in known
                    and tid in mapping
                    and r.available(json.loads(detail), now)
                )
                extra = {"remaining_main_plays": observed}
            else:
                extra = {
                    "remaining_main_plays": rolling["remaining_plays"],
                    "rolling_main": rolling,
                }
            pp = policy.out_policy(
                db, st, {k: v for k, v in batches.items() if k not in pilot_lanes}
            )
            if pdata:
                extra["pilot"] = pdata
                pp["play_policy"] = dict(
                    version=policy.POLICY_VERSION, play_limit=pilot.CAP
                )
                if "main" in pdata["pools"]:
                    extra["remaining_main_plays"] = pdata["pools"]["main"][
                        "remaining_plays"
                    ]
                for p in pilot_lanes:
                    if batches[p]:
                        pp["batch_policy"][p] = dict(
                            batch=batches[p], play_limit=pilot.CAP
                        )
            if (
                sessions
                and b["version"] == 3
                and pilot.enabled(db, uid)
                and request.headers.get("X-AMN-Offline") == "1"
                and request.headers.get("X-AMN-Client-Protocol") == "3"
            ):
                extra.update(
                    offline.manifest(db, uid, device, st, have, mapping, rows, now)
                )
            sweep(db, now)
            return jsonify(
                version=b["version"],
                revision=rev,
                style=st,
                batches=batches,
                add=[],
                retired=sorted(retired),
                evictable_main=sorted(evict),
                safe_delete=sorted(safe),
                leased_cache=[],
                tombstones=[],
                pending={},
                sizes={},
                remaining={},
                limits={}
                if pdata
                else {"max_files": 112, "max_bytes": 1000000000, "main_styles": 2},
                prefetch_main=False,
                next_sync_at=(int(now) // 900 + 1) * 900,
                retry_after=300,
                main_enabled=enabled
                or bool(pdata and pdata["pools"].get("main", {}).get("assigned_batch")),
                **pp,
                **extra,
            )
