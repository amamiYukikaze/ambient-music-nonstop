# SPDX-License-Identifier: AGPL-3.0-only
"""Real HTTP integration check using disposable state, ports and passwords."""

import contextlib, http.client, io, json, os, random, secrets, socket, sqlite3
import subprocess, sys, tempfile, time, wave, zipfile
from pathlib import Path
from unittest.mock import patch
from amn_server.__main__ import main
from amn_server.source import FILES


def sample(path, seed):
    with open(path, "xb") as dest, wave.open(dest, "wb") as w:
        w.setparams((1, 2, 16000, 0, "NONE", ""))
        rng = random.Random(seed)
        w.writeframes(
            b"".join(
                rng.randint(-512, 512).to_bytes(2, "little", signed=True)
                for _ in range(32000)
            )
        )


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def req(p, path, body=None, token=None, status=200, method=None, headers=None):
    h = {"Content-Type": "application/json", **(headers or {})}
    if path.startswith("/account/"):
        h.update({"Origin": f"http://127.0.0.1:{p}", "X-AMN": "local-v2"})
    if token:
        h["Authorization"] = "Bearer " + token
    c = http.client.HTTPConnection("127.0.0.1", p, timeout=6)
    try:
        c.request(
            method or ("POST" if body is not None else "GET"),
            path,
            json.dumps(body) if body is not None else None,
            h,
        )
        r = c.getresponse()
        raw = r.read()
        assert r.status == status, (path.split("/")[:3], r.status, status)
        if path == "/v2/next" and status == 200:
            assert r.getheader("X-AMN-Report") == "played60"
        return (
            json.loads(raw)
            if raw and r.getheader("Content-Type", "").startswith("application/json")
            else raw
        )
    finally:
        c.close()


@contextlib.contextmanager
def running():
    a, b = port(), port()
    while a == b:
        b = port()
    proc = subprocess.Popen(
        [
            sys.executable,
            "-B",
            "-m",
            "amn_server",
            "serve",
            "--port",
            str(a),
            "--admin-port",
            str(b),
        ],
        stdout=subprocess.DEVNULL,
    )
    try:
        for _ in range(100):
            if proc.poll() is not None:
                raise RuntimeError("startup failed")
            try:
                assert req(a, "/health")["status"] == "ok"
                break
            except ConnectionRefusedError:
                time.sleep(0.05)
        else:
            raise TimeoutError()
        yield a, b
    finally:
        if proc.poll() is None:
            proc.terminate()
        proc.wait(timeout=10)


def check(root):
    data = root / "state"
    os.environ.update(AMN_DATA=str(data), AMN_MEDIA=str(root / "media"))
    owner = dict(name="owner", password=secrets.token_urlsafe(24))
    user = dict(name="listener", password=secrets.token_urlsafe(24))
    with (
        patch("getpass.getpass", return_value=owner["password"]),
        patch.object(sys.stdin, "isatty", return_value=True),
        patch.object(sys, "argv", ["amn_server", "init", "--admin", owner["name"]]),
    ):
        main()
    sounds = []
    for i in range(2):
        f = root / f"{i}.wav"
        sample(f, i)
        sounds.append(f.read_bytes())
        cmd = [
            sys.executable,
            "-B",
            "-m",
            "amn_server",
            "import",
            str(f),
            "--style",
            "ambient",
        ]
        assert subprocess.check_output(cmd).startswith(b"Imported")
        assert subprocess.check_output(cmd).startswith(b"Already present")
    choice = dict(style="ambient", report_mode="played60")
    with running() as (p, a):
        assert req(a, "/")
        assert set(zipfile.ZipFile(io.BytesIO(req(p, "/source.zip"))).namelist()) == {
            "amn-server/" + x for x in FILES
        }
        req(p, "/account/login", {}, status=404)
        req(p, "/v2/next", choice, status=401)
        admin = req(a, "/account/login", owner)["session"]
        create = dict(user, confirm=user["password"])
        req(a, "/account/create", create, admin)
        req(a, "/account/create", create, admin, 409)
        listener = req(a, "/account/login", user)["session"]
        req(a, "/account/create", create, listener, 403)
        auth = req(p, "/v2/session/login", user)
        t = auth["token"]
        item = req(p, "/v2/next", choice, t)["track"]
        assert item["liked"] is False
        toggle = dict(id=item["id"], liked=True)
        assert req(p, "/v2/like", toggle, t)["liked"]
        assert req(p, "/v2/like", dict(toggle, liked=False), t)["plays"] == 0
        url = "/v2/audio/" + item["id"]
        req(p, url, token=t, method="HEAD")
        assert (
            req(p, url, token=t, status=206, headers={"Range": "bytes=0-3"}) == b"RIFF"
        )
        assert req(p, url, token=t) in sounds
        report = dict(session=item["session"], played=True, listened_ms=1200)
        req(p, "/v2/report", report, t, 425)
        time.sleep(1.3)
        req(p, "/v2/report", report, t, 204)
        req(p, "/v2/report", report, t, 204)
    with running() as (p, a):
        t = req(p, "/v2/session/refresh", dict(refresh_token=auth["refresh_token"]))[
            "token"
        ]
        req(p, url, token=t, method="HEAD", status=404)
        assert req(p, "/v2/next", choice, t)["track"]["id"] != item["id"]
        admin = req(a, "/account/login", owner)["session"]
        uid = req(a, "/account/list", {}, admin)["users"][0]["id"]
        req(a, "/account/revoke", dict(id=uid), admin)
        req(p, "/v2/next", choice, t, 401)
    with contextlib.closing(sqlite3.connect(data / "amn.sqlite3")) as db:
        assert db.execute("select count(*) from tracks").fetchone()[0] == 2
        assert db.execute("select sum(n) from personal_plays").fetchone()[0] == 1
    print(
        "PASS 2 imports, roles, source, HEAD/206/GET, 425/204/204, restart, refresh, cooldown, 1 credit, revoke"
    )


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O")
    if len(sys.argv) == 3 and sys.argv[1] == "--sample":
        sample(sys.argv[2], secrets.randbits(32))
    else:
        with tempfile.TemporaryDirectory() as root:
            check(Path(root).resolve())
