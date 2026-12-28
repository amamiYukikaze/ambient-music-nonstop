# SPDX-License-Identifier: AGPL-3.0-only
from pathlib import Path
import os, re, time, secrets, threading, collections
from .peer import peers
from flask import Flask, request, jsonify, abort, make_response

os.umask(0o077)
base = Path(__file__).resolve().parent
from .core import hashkey
from .password_kdf import derive, norm


def build(s, port, controls=None):
    app = Flask(__name__, static_folder=None)
    with s.db() as db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS account_passwords(uid TEXT PRIMARY KEY,name TEXT UNIQUE NOT NULL,salt BLOB NOT NULL,digest BLOB NOT NULL)"
        )
    from . import invites

    invites.schema(s)
    sessions = {}
    lock = threading.Lock()
    attempts = collections.deque()

    def invalidate(uid):
        for k, v in list(sessions.items()):
            if v[0] == uid:
                sessions.pop(k, None)

    @app.before_request
    def guard():
        if (
            request.remote_addr not in peers()
            or request.host not in (f"127.0.0.1:{port}", f"localhost:{port}")
            or request.query_string
        ):
            abort(404)
        if (
            request.headers.get("Origin", request.host_url[:-1])
            != request.host_url[:-1]
        ):
            abort(403)
        if request.method == "POST" and (
            request.headers.get("Origin") != request.host_url[:-1]
            or request.headers.get("X-AMN") != "local-v2"
            or request.mimetype != "application/json"
        ):
            abort(403)

    @app.after_request
    def protect(r):
        r.headers.update(
            {
                "Cache-Control": "no-store",
                "Referrer-Policy": "no-referrer",
                "X-Content-Type-Options": "nosniff",
                "X-Frame-Options": "DENY",
            }
        )
        if r.status_code == 429:
            r.headers["Retry-After"] = "60"
        return r

    @app.get("/")
    def page():
        n = secrets.token_hex(16)
        r = make_response(
            (base / "accounts.html").read_text(encoding="utf-8").replace("NONCE", n)
        )
        r.headers["Content-Security-Policy"] = (
            f"default-src 'none'; connect-src 'self'; style-src 'nonce-{n}'; script-src 'nonce-{n}'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
        )
        return r

    @app.post("/account/<action>")
    def handle(action):
        b = request.get_json()
        if type(b) != dict or any(
            type(v) != str or len(v) > 256 or any(0xD800 <= ord(c) <= 0xDFFF for c in v)
            for v in b.values()
        ):
            abort(400)

        def exact(fields):
            if set(b) != set(fields.split()):
                abort(400)

        def username():
            name = norm(b["name"])
            if not re.fullmatch(r"[\w-]{1,40}", name):
                abort(400)
            return name

        def store(db, uid, name):
            pw = b["password"]
            if (
                pw != b["confirm"]
                or not 12 <= len(pw) <= 128
                or not pw.strip()
                or pw == b.get("current")
            ):
                abort(400)
            salt = secrets.token_bytes(16)
            db.execute(
                "insert into account_passwords values(?,?,?,?) on conflict(uid) do update set name=excluded.name,salt=excluded.salt,digest=excluded.digest",
                (uid, name, salt, derive(pw, salt)),
            )
            invalidate(uid)

        with lock:
            now = time.monotonic()
            while attempts and attempts[0] < now - 60:
                attempts.popleft()
            if action in ("login", "change"):
                if len(attempts) >= 8:
                    abort(429)
                attempts.append(now)
            for k, v in list(sessions.items()):
                if v[1] <= now:
                    sessions.pop(k)
            with s.db() as db:

                def user(uid):
                    return db.execute(
                        "select * from account_passwords where uid=? and (uid='admin' or exists(select 1 from users where id=uid and active=1))",
                        (uid,),
                    ).fetchone()

                def available(name, uid):
                    if any(
                        norm(r[0]).casefold() == name.casefold()
                        for r in db.execute(
                            "select name from users where id!=? union all select name from account_passwords where uid!=?",
                            (uid, uid),
                        )
                    ):
                        abort(409)

                if action == "login":
                    exact("name password")
                    name = username()
                    row = next(
                        (
                            r
                            for r in db.execute(
                                "select uid,name from account_passwords"
                            )
                            if norm(r[1]).casefold() == name.casefold()
                        ),
                        None,
                    )
                    acc = user(row[0]) if row else None
                    val = derive(b["password"], acc["salt"] if acc else bytes(16))
                    if not acc or not secrets.compare_digest(val, acc["digest"]):
                        abort(401)
                    uid = acc["uid"]
                    token = secrets.token_urlsafe(32)
                    sessions[hashkey(token)] = (uid, now + 900)
                    attempts.pop()
                    return jsonify(
                        session=token, admin=uid == "admin", name=acc["name"]
                    )
                h = request.headers.get("Authorization", "")
                sid = hashkey(h[7:]) if h.startswith("Bearer ") else ""
                if sid not in sessions:
                    abort(401)
                uid = sessions[sid][0]
                acc = user(uid)
                if not acc:
                    abort(401)
                if action == "logout":
                    sessions.pop(sid)
                    return jsonify(ok=True)
                if action == "change":
                    exact("current password confirm")
                    if not secrets.compare_digest(
                        derive(b["current"], acc["salt"]), acc["digest"]
                    ):
                        abort(401)
                    store(db, uid, acc["name"])
                    attempts.pop()
                    return jsonify(ok=True)
                if uid != "admin":
                    abort(403)
                if action.startswith("invite-"):
                    return invites.manage(db, action, b)
                if action in ("status", "settings") and controls:
                    return jsonify(controls(action, b, db))
                if action == "list":
                    exact("")
                    return jsonify(
                        users=[
                            dict(r)
                            for r in db.execute(
                                "select id,users.name,active,uid is not null as ready from users left join account_passwords on uid=id order by users.rowid desc"
                            )
                        ]
                    )
                token = secrets.token_urlsafe(32)
                if action == "create":
                    if invites.seats(db) >= 4:
                        abort(409)
                    exact("name password confirm")
                    name = username()
                    who = secrets.token_hex(16)
                    available(name, who)
                    db.execute(
                        "insert into users values(?,?,?,1)", (who, name, hashkey(token))
                    )
                    store(db, who, name)
                    return jsonify(ok=True)
                if action not in ("revoke", "reset"):
                    abort(404)
                exact("id password confirm" if action == "reset" else "id")
                who = b["id"]
                row = db.execute(
                    "select name from users where id=? and active=1", (who,)
                ).fetchone()
                if not row or who == "admin":
                    abort(404)
                if action == "reset":
                    available(row[0], who)
                    store(db, who, row[0])
                    return jsonify(ok=True)
                db.execute(
                    "update users set active=?,keyhash=? where id=?",
                    (0, hashkey(token), who),
                )
                invalidate(who)
                return jsonify(ok=True)

    return app
