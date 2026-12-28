# SPDX-License-Identifier: AGPL-3.0-only
"""Local administrator only. No invitation secret is persisted or returned twice."""

import secrets, string, time, re, hashlib
from flask import request, jsonify, abort
from .password_kdf import norm, derive

ALPHABET = string.ascii_letters + string.digits


def digest(code):
    return hashlib.sha256(b"AMN-invite-v1:" + code.encode("ascii")).digest()


def schema(s):
    with s.db() as db:
        db.executescript("""
  CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY, digest BLOB UNIQUE NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, used INTEGER, revoked INTEGER, listener TEXT);
  CREATE TABLE IF NOT EXISTS invite_rate(kind TEXT,ts INTEGER);
  """)


def seats(db):
    return (
        db.execute("select count(*) from users where active=1").fetchone()[0]
        + db.execute(
            "select count(*) from invites where revoked is null and used is null and expires>?",
            (int(time.time()),),
        ).fetchone()[0]
    )


def manage(db, action, b):
    now = int(time.time())
    if action == "invite-create":
        if seats(db) >= 4:
            abort(409)
        days = b.get("days", "7")
        if set(b) - {"days"} or not re.fullmatch("[1-9]|[12][0-9]|30", days):
            abort(400)
        code = "".join(secrets.choice(ALPHABET) for _ in range(16))
        ident = secrets.token_hex(12)
        expires = now + int(days) * 86400
        db.execute(
            "insert into invites(id,digest,created,expires) values(?,?,?,?)",
            (ident, digest(code), now, expires),
        )
        return jsonify(id=ident, code=code, expires=expires)
    if action == "invite-list" and not b:
        return jsonify(
            items=[
                dict(r)
                for r in db.execute(
                    """select id,created,expires,used,revoked,
   case when used is not null then 'used' when revoked is not null then 'revoked'
   when expires<=? then 'expired' else 'active' end as status from invites order by rowid desc""",
                    (now,),
                )
            ]
        )
    if action == "invite-revoke" and set(b) == {"id"}:
        if (
            db.execute(
                "update invites set revoked=? where id=? and used is null and revoked is null and expires>?",
                (now, b["id"], now),
            ).rowcount
            != 1
        ):
            abort(409)
        return jsonify(ok=True)
    abort(400)


def error(msg, status):
    return jsonify(error=msg), status


def install(auth, s):
    schema(s)

    def read(kind, limit):
        if request.method != "POST" or any(
            k in request.headers for k in ("Authorization", "Origin", "Cookie")
        ):
            abort(404)
        now = int(time.time())
        with s.db() as db:
            db.execute("delete from invite_rate where ts<=?", (now - 60,))
            if (
                db.execute(
                    "select count(*) from invite_rate where kind=?", (kind,)
                ).fetchone()[0]
                >= limit
            ):
                return None, error("rate_limited", 429)
            db.execute("insert into invite_rate values(?,?)", (kind, now))
        b = request.get_json(silent=True)
        if (
            request.mimetype != "application/json"
            or type(b) != dict
            or any(
                type(v) != str or len(v) > 256 or re.search("[\ud800-\udfff]", v)
                for v in b.values()
            )
        ):
            return None, error("invalid_input", 400)
        return b, None

    @auth.post("/v2/invites/redeem")
    def redeem():
        b, err = read("redeem", 12)
        if err:
            return err
        if set(b) != {"code", "username", "password"}:
            return error("invalid_input", 400)
        name = norm(b["username"])
        pw = b["password"]
        if (
            not re.fullmatch(r"[\w-]{1,40}", name)
            or not 12 <= len(pw) <= 128
            or not pw.strip()
            or not re.fullmatch("[a-zA-Z0-9]{16}", b["code"])
        ):
            return error("invalid_input", 400)
        key = digest(b["code"])
        unused = "digest=? and used is null and revoked is null and expires>?"
        with s.db() as db:
            if not db.execute(
                "select 1 from invites where " + unused, (key, int(time.time()))
            ).fetchone():
                return error("invite_unavailable", 403)
        salt = secrets.token_bytes(16)
        hashed = derive(pw, salt)
        uid = secrets.token_hex(16)
        with s.db() as db:
            now = int(time.time())
            if not db.execute(
                "select 1 from invites where " + unused, (key, now)
            ).fetchone():
                return error("invite_unavailable", 403)
            if (
                db.execute("select count(*) from users where active=1").fetchone()[0]
                >= 4
            ):
                return error("invite_unavailable", 403)
            if any(
                norm(r[0]).casefold() == name.casefold()
                for r in db.execute(
                    "select name from users union all select name from account_passwords"
                )
            ):
                return error("username_taken", 409)
            if (
                db.execute(
                    "update invites set used=?,listener=? where " + unused,
                    (now, uid, key, now),
                ).rowcount
                != 1
            ):
                abort(409)
            db.execute(
                "insert into users values(?,?,?,1)", (uid, name, secrets.token_hex(32))
            )
            db.execute(
                "insert into account_passwords values(?,?,?,?)",
                (uid, name, salt, hashed),
            )
        return jsonify(ok=True), 201
