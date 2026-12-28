# SPDX-License-Identifier: AGPL-3.0-only
"""Roostone Wing local control plane. The player never dispatches to the console."""

import json, os, secrets, sqlite3, threading, time, tempfile, re, shutil, contextlib
from pathlib import Path
from urllib.parse import urlsplit
from flask import Flask, request, jsonify, abort, make_response
from waitress import create_server
from werkzeug.wrappers import Response
from .peer import peers, bind_address
from .source import ROOT, archive, source_response
from .admin import build
from .sessions import player
from . import pilot, recommend, stock_guard

VERSION = (ROOT / "VERSION").read_text().strip()


def save(path, obj):
    with tempfile.NamedTemporaryFile(
        "w", dir=path.parent, delete=False, encoding="utf8"
    ) as f:
        json.dump(obj, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)


def address(value):
    if not value:
        return ""
    x = urlsplit(value)
    if (
        x.scheme != "https"
        or x.path not in ("", "/")
        or x.username is not None
        or not x.hostname
        or x.query
        or x.fragment
        or not re.fullmatch(r"https://[A-Za-z0-9.-]+(:[0-9]+)?/?", value)
        or x.port == 0
    ):
        raise ValueError("请使用 HTTPS 根地址，不附带用户名、路径或查询参数。")
    return value.rstrip("/")


def directories(data, media):
    if (
        not media.is_absolute()
        or data == media
        or media.is_relative_to(data)
        or data.is_relative_to(media)
        or any(t.is_relative_to(ROOT) or t.resolve() != t for t in (data, media))
    ):
        raise ValueError("请使用独立的绝对路径，不能嵌套、链接或位于程序内。")


def check_folder(data, media):
    directories(data, media)
    if not media.parent.is_dir() or not media.is_dir() and media.exists():
        raise ValueError("上级目录不可用，请先挂载或创建上级目录。")
    test = media if media.is_dir() else media.parent
    if not media.exists() and media.parent in (
        Path("/Volumes"),
        Path("/mnt"),
        Path("/media"),
    ):
        raise ValueError("挂载点不存在，请先恢复存储。")
    if media.exists() and any(media.iterdir()):
        raise ValueError("首次设置请选空目录。恢复旧库请指定原状态目录。")
    with tempfile.NamedTemporaryFile(dir=test, prefix=".roost-check-") as f:
        f.write(b"roost")
        f.flush()
        os.fsync(f.fileno())
        f.seek(0)
        if f.read() != b"roost":
            raise ValueError("曲库目录读写检查失败。")
    return shutil.disk_usage(test).free


def inspect(s, verified=None):
    s.check()
    with contextlib.closing(
        sqlite3.connect(
            (s.home / "amn.sqlite3").as_uri() + "?mode=ro", uri=True, timeout=3
        )
    ) as c:
        c.execute("BEGIN")
        staged = c.execute(
            "select count(*) from tracks where state='staged'"
        ).fetchone()[0]
        if s.batch:
            groups = c.execute(
                """select l.style,l.pool,l.head,count(distinct p.batch) from pilot_lane l join pilot_batch p using(style,pool) where l.active=1 group by 1,2,3"""
            ).fetchall()
            by = {}
            for st, p, g, n in groups:
                if pilot.ready(c, st, p, g, recommend.available, time.time()):
                    by.setdefault(st, {})[p] = (g, n)
            lanes = {k: v for k, v in by.items() if len(v) == 2}
            rows = c.execute(
                """select t.id,t.style,m.suffix,t.sha from tracks t join media m using(id) join pilot_member p on p.tid=t.id join pilot_lane l on l.style=p.style and l.pool=p.pool and p.batch=l.head where l.active=1 and t.approved=1 and t.state='live'"""
            ).fetchall()
            rows = [r for r in rows if r[1] in lanes]
        else:
            lanes = {}
            rows = c.execute(
                "select id,style,suffix,sha from tracks join media using(id) where state='live' and approved=1"
            ).fetchall()
    for k, st, suf, sha in rows:
        path = s.track_path(k, st, suf)
        info = path.stat()
        stamp = (
            sha,
            info.st_dev,
            info.st_ino,
            info.st_size,
            info.st_ctime_ns,
            info.st_mtime_ns,
            info.st_nlink,
            info.st_mode,
        )
        if verified is None or verified.get(k) != stamp:
            stock_guard.proof(s, k, st, suf, sha)
            if verified is not None:
                verified[k] = stamp
        else:
            with path.open("rb") as f:
                if not f.read(1):
                    raise ValueError("Media unavailable")
    return dict(
        status="ready" if rows else "empty",
        playable=len(rows),
        staged=staged,
        lanes=lanes,
    )


def start(args, data, media, cfg, initialize, existing):
    archive()
    port = args.port or cfg.get("port", 17864)
    admin_port = args.admin_port or cfg.get("admin_port", 17866)
    if port == admin_port or not all(0 < i < 65536 for i in (port, admin_port)):
        raise ValueError("Use two different valid ports")
    cfg.update(media=str(media), port=port, admin_port=admin_port)
    config = data / "roost.json"
    dbfile = data / "amn.sqlite3"
    data.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not dbfile.exists() and (
        config.exists() or (data / "owner").exists() or any(data.iterdir())
    ):
        raise ValueError(
            "Incomplete state. Restore the original state directory before starting."
        )
    setup_key = secrets.token_urlsafe(24) if not dbfile.exists() else None
    state = None
    admin = None
    api = None
    gate = threading.Lock()
    status = dict(status="setup" if setup_key else "checking")

    def controls(action, b, db):
        if action == "settings":
            try:
                if set(b) != {"url", "port"}:
                    abort(400)
                new = int(b["port"])
                if (
                    not 1 <= new <= 65535
                    or new == admin_port
                    or os.environ.get("AMN_COMPOSE") == "1"
                    and new != port
                ):
                    abort(400)
                updated = {**cfg, "url": address(b["url"]), "port": new}
                save(config, updated)
                cfg.update(updated)
            except ValueError:
                abort(400)
        return dict(
            **status,
            version=VERSION,
            media=str(media),
            data=str(data),
            port=port,
            next_port=cfg["port"],
            url=cfg.get("url", ""),
            batch=state.batch,
            compose=os.environ.get("AMN_COMPOSE") == "1",
        )

    verified = {}

    def refresh():
        nonlocal state, api, admin, status
        if setup_key:
            return
        try:
            if state is None:
                s = existing(data, media)
                a = player(s)
                manager = build(s, admin_port, controls)
                state = s
                admin = manager
                api = a
            state.check()
            if state.batch:
                with state.db() as c:
                    stock_guard.checkpoint(c, state, recommend.available, time.time())
            status = {**inspect(state, verified), "checked": int(time.time())}
        except (OSError, RuntimeError, ValueError, sqlite3.Error, KeyError):
            verified.clear()
            status = dict(status="unavailable", checked=int(time.time()))

    def monitor():
        while True:
            with gate:
                refresh()
            time.sleep(15)

    setup = Flask("setup", static_folder=None)
    setup.config["MAX_CONTENT_LENGTH"] = 8192

    @setup.before_request
    def local():
        if (
            request.remote_addr not in peers()
            or request.host
            not in (f"127.0.0.1:{admin_port}", f"localhost:{admin_port}")
            or request.query_string
        ):
            abort(404)
        if request.method == "POST" and (
            request.headers.get("Origin") != request.host_url[:-1]
            or request.headers.get("X-AMN") != "local-v2"
            or request.mimetype != "application/json"
        ):
            abort(403)

    @setup.get("/")
    def page():
        n = secrets.token_hex(16)
        r = make_response(
            (ROOT / "amn_server/accounts.html")
            .read_text(encoding="utf8")
            .replace("NONCE", n)
        )
        r.headers["Content-Security-Policy"] = (
            f"default-src 'none'; connect-src 'self'; style-src 'nonce-{n}'; script-src 'nonce-{n}'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
        )
        r.headers["Cache-Control"] = "no-store"
        return r

    @setup.get("/local")
    def local_status():
        return jsonify(
            version=VERSION,
            setup=bool(setup_key),
            waiting=not setup_key and admin is None,
            port=port,
            media=str(media) if setup_key else "",
            compose=os.environ.get("AMN_COMPOSE") == "1",
        )

    @setup.post("/first/<action>")
    def first(action):
        nonlocal setup_key, media
        b = request.get_json()
        if not isinstance(b, dict) or not all(
            isinstance(x, str) and len(x) <= 1024 for x in b.values()
        ):
            abort(400)
        with gate:
            if not setup_key or not secrets.compare_digest(
                setup_key.encode(), b.get("key", "").encode()
            ):
                abort(403)
            try:
                dest = Path(b["media"]).expanduser()
                if os.getenv("AMN_MEDIA") and dest != media:
                    raise ValueError("请使用 AMN_MEDIA 指定的目录。")
                free = check_folder(data, dest)
                if action == "check":
                    return jsonify(free=free)
                if action != "setup" or dbfile.exists():
                    abort(409)
                if b["password"] != b["confirm"]:
                    raise ValueError("两次密码不一致。")
                url = address(b["url"])
                if (
                    not re.fullmatch(r"[\w-]{1,40}", b["name"])
                    or not 12 <= len(b["password"]) <= 128
                    or not b["password"].strip()
                ):
                    raise ValueError("请检查账号格式和密码长度。")
                initialize(data, dest, b["name"], b["password"], batch=True)
                media = dest
                cfg.update(media=str(media), url=url)
                save(config, cfg)
                setup_key = None
                refresh()
                return jsonify(ok=True)
            except (ValueError, KeyError) as exc:
                return jsonify(error=str(exc)), 400
            except OSError:
                return jsonify(
                    error="无法读写所选目录，请检查挂载、权限和剩余空间。"
                ), 503

    def console(e, start_response):
        if (
            e.get("PATH_INFO") == "/local"
            or not admin
            or e.get("PATH_INFO", "").startswith("/first/")
        ):
            return setup(e, start_response)
        return admin(e, start_response)

    def public(e, start_response):
        def result(code, info):
            return Response(
                json.dumps(info),
                status=code,
                mimetype="application/json",
                headers={"Cache-Control": "no-store"},
            )(e, start_response)

        if e.get("REMOTE_ADDR") not in peers() or e.get("QUERY_STRING"):
            return result(404, {})
        path = e.get("PATH_INFO")
        if path == "/source.zip" and e.get("REQUEST_METHOD") in ("GET", "HEAD"):
            return source_response(e, start_response)
        if path in ["/live", "/ready"] and e.get("REQUEST_METHOD") in ("GET", "HEAD"):
            if path == "/live":
                return result(
                    200, dict(service="Roost", version=VERSION, status="online")
                )
            ready = (
                status.get("status") == "ready"
                and time.time() - status.get("checked", 0) < 45
            )
            if ready:
                try:
                    state.check()
                except (OSError, RuntimeError):
                    ready = False
            return result(
                200 if ready else 503, dict(status="ready" if ready else "not_ready")
            )
        if path.startswith(("/account", "/first", "/local")):
            return result(404, {})
        if not api:
            return result(
                503,
                dict(status="not_configured" if setup_key else "storage_unavailable"),
            )
        try:
            state.check()
        except (OSError, RuntimeError):
            return result(503, dict(status="media_unavailable"))
        return api(e, start_response)

    options = dict(
        host=bind_address(),
        expose_tracebacks=False,
        max_request_body_size=8192,
        max_request_header_size=8192,
        channel_timeout=45,
    )
    manager = create_server(console, map={}, port=admin_port, threads=2, **options)
    listener = create_server(public, map={}, port=port, threads=4, **options)
    print(
        f"Roostone Wing · Roost {VERSION}\nLocal setup  http://127.0.0.1:{admin_port}/\nPlayer API   http://127.0.0.1:{port}/live",
        flush=True,
    )
    if setup_key:
        print("Single-use local setup key: " + setup_key, flush=True)
    else:
        refresh()
    threading.Thread(target=monitor, daemon=True).start()
    threading.Thread(target=manager.run, daemon=True).start()
    listener.run()
