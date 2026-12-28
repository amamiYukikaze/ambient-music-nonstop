# SPDX-License-Identifier: AGPL-3.0-only
"""Private resumable whole-grant transport, independent of playback accounting."""

import hashlib, json, re, secrets
from flask import request, abort, Response
from . import pilot

LEASE = 7 * 86400
CHUNK = 128 * 1024
REV = r"[0-9a-f]{32}"


def install(db):
    db.executescript("""
    create table if not exists pilot_xfer(rev primary key,uid text,style text,pool text,batch integer,expires real,items text);
    create index if not exists pilot_xfer_user on pilot_xfer(uid,style,pool,batch,expires);
    create table if not exists pilot_get(uid text,style text,pool text,rid text,rev text,primary key(uid,style,pool,rid));
    """)


def receipt(row):
    rev, batch, exp, items, style, pool = row
    return dict(
        style=style,
        pool=pool,
        batch=batch,
        revision=rev,
        expires_at=int(exp),
        items=[
            dict(i, url=f"/v2/pilot/download/{rev}/{i['id']}")
            for i in json.loads(items)
        ],
    )


def get(db, state, uid, style, pool, rid, available, now):
    if not pilot.enabled(db, uid):
        return None, "not_available"
    saved = db.execute(
        """select x.rev,x.batch,x.expires,x.items,x.style,x.pool from pilot_get g join pilot_xfer x on x.rev=g.rev
      where g.uid=? and g.style=? and g.pool=? and rid=?""",
        (uid, style, pool, rid),
    ).fetchone()
    if saved:
        return (receipt(saved), None) if saved[2] > now else (None, "expired")
    head = pilot.assignment_lanes(db, uid, style).get(pool)
    if head is None or not pilot.ready(db, style, pool, head, available, now):
        return None, "waiting_stock"
    # The catalog is full; the served receipt contains only the caller's still eligible members.
    live = db.execute(
        """select rev,batch,expires,items,style,pool from pilot_xfer
      where uid=? and style=? and pool=? and batch=? and expires>? order by expires desc limit 1""",
        (uid, style, pool, head, now),
    ).fetchone()
    if not live:
        # Never issue a partial new cohort on a fresh grant.
        items = []
        for tid, digest, details, n, cap in pilot._catalog(
            db, style, pool, uid=uid, g=head
        ):
            if not available(json.loads(details), now):
                continue
            suffix = db.execute(
                "select suffix from media where id=?", (tid,)
            ).fetchone()[0]
            try:
                f, st = state.open_track(tid, state.track_path(tid, style, suffix))
                with f:
                    if st.st_size <= 0:
                        return None, "changed_object"
            except (KeyError, ValueError, RuntimeError, OSError):
                return None, "waiting_stock"
            items.append(
                dict(id=tid, bytes=st.st_size, sha256=digest, etag=f'"{digest}"')
            )
        if not items:
            return None, "waiting_stock"
        rev = secrets.token_hex(16)
        expires = int(now) + LEASE
        payload = json.dumps(
            sorted(items, key=lambda t: t["id"]), separators=(",", ":")
        )
        db.execute(
            "insert into pilot_xfer values(?,?,?,?,?,?,?)",
            (rev, uid, style, pool, head, expires, payload),
        )
        live = (rev, head, expires, payload, style, pool)
    db.execute(
        "insert or ignore into pilot_grant values(?,?,?,?,?)",
        (uid, style, pool, head, now),
    )
    db.execute(
        "insert into pilot_get values(?,?,?,?,?)", (uid, style, pool, rid, live[0])
    )
    return receipt(live), None


def carries(db, uid, style, now):
    return [
        receipt(q)
        for q in db.execute(
            """
      select rev,batch,expires,items,style,pool from pilot_xfer where uid=? and style=? and expires>?
        order by expires,rev""",
            (uid, style, now),
        )
    ]


def protected(db, tid, now):
    return bool(
        db.execute(
            """select 1 from pilot_xfer x,json_each(x.items) t
      where x.expires>? and json_extract(t.value,'$.id')=? limit 1""",
            (now, tid),
        ).fetchone()
    )


def _range(value, size):
    m = re.fullmatch(r"bytes=(\d{0,18})-(\d{0,18})", value)
    if not m or not (m[1] or m[2]):
        return None
    if not m[1]:
        n = int(m[2])
        return (max(0, size - n), size - 1) if n else None
    start = int(m[1])
    stop = min(size - 1, int(m[2])) if m[2] else size - 1
    return (start, stop) if start <= stop and start < size else None


def register(app, state, clock):
    @app.route("/v2/pilot/download/<revision>/<tid>", methods=["GET", "HEAD"])
    def pilot_download(revision, tid):
        if (
            not re.fullmatch(REV, revision)
            or not re.fullmatch(REV, tid)
            or request.headers.get("X-AMN-Client-Protocol") != "3"
        ):
            abort(404)
        uid = getattr(request, "uid", None)
        now = clock()
        with state.db() as db:
            if not pilot.enabled(db, uid):
                abort(404)
            row = db.execute(
                "select style,expires,items from pilot_xfer where rev=? and uid=?",
                (revision, uid),
            ).fetchone()
            if not row:
                abort(404)
            obj = next((i for i in json.loads(row[2]) if i["id"] == tid), None)
            if not obj:
                abort(404)
            if row[1] <= now:
                abort(410)
            active = db.execute(
                """select t.sha,m.suffix from tracks t join media m using(id)
              where t.id=? and t.approved=1 and t.state='live'""",
                (tid,),
            ).fetchone()
            if not active:
                abort(404)
            if active[0] != obj["sha256"]:
                abort(409)
            from . import offline

            chain = offline.capture(state, db, uid)
            style = row[0]
        try:
            f, st = state.open_track(tid, state.track_path(tid, style, active[1]))
        except (KeyError, ValueError, RuntimeError, OSError):
            abort(503)
        try:
            immutable = (
                st.st_size == obj["bytes"]
                and hashlib.file_digest(f, "sha256").hexdigest() == obj["sha256"]
            )
        except OSError:
            f.close()
            abort(503)
        if not immutable:
            f.close()
            abort(409)
        e = obj["etag"]
        n = obj["bytes"]
        h = {
            "ETag": e,
            "Accept-Ranges": "bytes",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        }
        raw = request.headers.get("Range")
        part = False
        a, b = 0, n - 1
        if raw and request.headers.get("If-Range", e) == e:
            part = True
            pair = _range(raw, n)
            if pair is None:
                f.close()
                return Response(
                    status=416, headers={**h, "Content-Range": f"bytes */{n}"}
                )
            a, b = pair
            h["Content-Range"] = f"bytes {a}-{b}/{n}"
        h["Content-Length"] = str(b - a + 1)
        ct = {".wav": "audio/wav", ".flac": "audio/flac", ".opus": "audio/ogg"}.get(
            active[1], "application/octet-stream"
        )
        status = 206 if part else 200
        if request.method == "HEAD":
            f.close()
            out = Response(status=status, mimetype=ct)
            out.headers.update(h)
            return out
        from .core import hashkey

        transfer = (
            uid,
            tid,
            obj["sha256"],
            n,
            hashkey(request.headers.get("Authorization", "")),
            revision,
        )

        def chunks():
            try:
                f.seek(a)
                left = b - a + 1
                while left:
                    block = f.read(min(CHUNK, left))
                    if not block:
                        break
                    left -= len(block)
                    yield block
                if not left:
                    complete = offline.sent(
                        state, chain, tid, obj["sha256"], a, b + 1, n
                    )
                    # Only exhausted full bodies and complete same-chain transfers prove delivery.
                    if (
                        app.extensions["roost_covered"](transfer, a, b + 1, n)
                        or complete
                    ):
                        from . import recommend

                        recommend.delivered(state, uid, tid)
            finally:
                f.close()

        out = Response(chunks(), status=status, headers=h, mimetype=ct)
        out.call_on_close(f.close)
        return out
