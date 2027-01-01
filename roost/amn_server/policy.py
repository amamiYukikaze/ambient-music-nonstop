# SPDX-License-Identifier: AGPL-3.0-only
DEFAULT = 5
OLD = 4
POLICY_VERSION = 1


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS cohort_play_policy (
       style TEXT NOT NULL,pool TEXT NOT NULL,batch INTEGER NOT NULL,play_limit INTEGER NOT NULL CHECK(play_limit BETWEEN 1 AND 100),
       PRIMARY KEY(style,pool,batch))""")
    exists = db.execute(
        "SELECT 1 FROM opts WHERE k='cohort_policy_v1_migrated'"
    ).fetchone()
    if not exists:
        # Legacy rows at the then-current cap stay retired even if earlier imports omitted the timestamp.
        db.execute(
            "UPDATE personal_plays SET reached_at=COALESCE(reached_at,0) WHERE n>=? AND reached_at IS NULL",
            (OLD,),
        )
        for table, field in [("pool_members", "batch"), ("gen_batch", "g")]:
            if db.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)
            ).fetchone():
                db.execute(
                    f"INSERT OR IGNORE INTO cohort_play_policy SELECT DISTINCT style,pool,{field},? FROM {table}",
                    (OLD,),
                )
        db.execute("INSERT INTO opts(k,v) VALUES('cohort_policy_v1_migrated','1')")
    db.execute("INSERT OR IGNORE INTO opts(k,v) VALUES('cohort_new_play_limit','5')")


def nominal(db):
    n = int(
        db.execute("SELECT v FROM opts WHERE k='cohort_new_play_limit'").fetchone()[0]
    )
    if not 1 <= n <= 100:
        raise ValueError("invalid play limit")
    return n


def batch(db, style, pool, g):
    if not g:
        return nominal(db)
    db.execute(
        "INSERT OR IGNORE INTO cohort_play_policy VALUES(?,?,?,?)",
        (style, pool, g, nominal(db)),
    )
    return db.execute(
        "SELECT play_limit FROM cohort_play_policy WHERE style=? AND pool=? AND batch=?",
        (style, pool, g),
    ).fetchone()[0]


def wire(db):
    return dict(version=POLICY_VERSION, play_limit=nominal(db))


def limit(db, tid=None):
    if tid:
        q = db.execute("select cap from pilot_member where tid=?", (tid,)).fetchone()
        if q:
            return q[0]
        for table, field in [("gen_item", "g"), ("pool_members", "batch")]:
            if db.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)
            ).fetchone():
                r = db.execute(
                    f"SELECT style,pool,{field} FROM {table} WHERE tid=?", (tid,)
                ).fetchone()
                if r:
                    return batch(db, *r)
    return nominal(db)


def out_policy(db, style, batches):
    return dict(
        play_policy=wire(db),
        batch_policy={
            k: dict(batch=g, play_limit=batch(db, style, k, g))
            for k, g in batches.items()
            if g
        },
    )


def cap_sql(table, field):
    if not table:
        return ":cap"
    return f"""COALESCE((SELECT cap FROM pilot_member WHERE tid=t.id),(SELECT cp.play_limit FROM {table} i LEFT JOIN cohort_play_policy cp ON
           i.style=cp.style AND i.pool=cp.pool AND i.{field}=cp.batch WHERE i.tid=t.id),:cap)"""


def liked(db, uid, tid):
    return bool(db.execute(
        "SELECT 1 FROM listener_likes WHERE uid=? AND tid=?", (uid, tid)
    ).fetchone())


def allowance(db, uid, tid, base):
    # The immutable cohort stamp is always the base, never an already doubled limit.
    return base * (1 + int(liked(db, uid, tid)))
