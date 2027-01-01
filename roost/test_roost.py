# SPDX-License-Identifier: AGPL-3.0-only
"""Disposable non-musical fixtures. Never use existing state."""

from test_server import port, req, sample, running
from amn_server.__main__ import existing, ingest, plan
from amn_server.roost import inspect
import sqlite3, time, io, os, secrets, tempfile, contextlib, subprocess, sys, json
from pathlib import Path


def check(d):
    data = d / "state"
    media = d / "media"
    os.environ.pop("AMN_MEDIA", None)
    os.environ.update(AMN_DATA=str(data))
    p, a = port(), port()
    while p == a:
        a = port()
    owner = dict(name="owner", password=secrets.token_urlsafe(22))
    user = dict(name="listener", password=secrets.token_urlsafe(22))
    body = dict(version=3, style="winterlake", device="fixture01", have=[], main=True)
    proc = subprocess.Popen(
        [
            sys.executable,
            "-B",
            "-m",
            "amn_server",
            "serve",
            "--port",
            str(p),
            "--admin-port",
            str(a),
        ],
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        for i in range(4):
            line = proc.stdout.readline()
        assert "setup key:" in line
        key = line.split()[-1]
        req(p, "/live")
        req(p, "/ready", status=503)
        req(p, "/local", status=404)
        headers = {"Origin": f"http://127.0.0.1:{a}", "X-AMN": "local-v2"}
        first = dict(key=key, media=str(media))
        req(a, "/first/check", first, status=403)
        req(
            a,
            "/first/check",
            dict(first, media=str(d / "gone" / "lib")),
            headers=headers,
            status=400,
        )
        req(a, "/first/check", first, headers=headers)
        init = dict(
            **first, **owner, confirm=owner["password"], url="https://music.example.org"
        )
        req(a, "/first/setup", init, headers=headers)
        req(a, "/first/setup", init, headers=headers, status=403)
        t = req(a, "/account/login", owner)["session"]
        assert req(a, "/account/status", {}, t)["status"] == "empty"
        req(a, "/account/settings", dict(url="https://example.org", port=str(p)), t)
        code = req(a, "/account/invite-create", dict(days="1"), t)["code"]
        redeem = dict(username=user["name"], password=user["password"], code=code)
        req(p, "/v2/invites/redeem", redeem, status=201)
        req(p, "/v2/invites/redeem", redeem, status=403)
        held = [req(a, "/account/invite-create", {}, t)["id"] for _ in range(3)]
        req(a, "/account/invite-create", {}, t, 409)
        for ident in held:
            req(a, "/account/invite-revoke", dict(id=ident), t)
        token = req(p, "/v2/session/login", user)["token"]
        assert not req(p, "/v2/pools/manifest", body, token)["add"]
        media.rename(d / "off")
        req(p, "/health", status=503)
        req(p, "/live")
        req(p, "/ready", status=503)
        (d / "off").rename(media)
        req(p, "/health")
        print(
            "PASS loopback setup, persistent URL, no initial stock, one-use invite, mount loss + recovery"
        )
    finally:
        proc.terminate()
        proc.wait(10)
    assert json.loads((data / "roost.json").read_text())["url"] == "https://example.org"
    s = existing(data, media)
    for i in range(144):
        f = d / f"{i}.wav"
        sample(f, i)
        ingest(s, f, "winterlake", f.stem)
    for i, pool in enumerate(["main"] * 3 + ["emergency"] * 3):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            plan(s, "winterlake", pool, None)
            plan(s, "winterlake", pool, buf.getvalue().splitlines()[0].split()[-1])
        assert inspect(s)["playable"] == (48 if i == 5 else 0)
    with running() as (p, a):
        req(p, "/ready")
        admin = req(a, "/account/login", owner)["session"]
        assert req(a, "/account/status", {}, admin)["batch"]
        other = dict(name="another", password=secrets.token_urlsafe(22))
        req(a, "/account/create", dict(other, confirm=other["password"]), admin)
        for idx, u in enumerate((user, other)):
            token = req(p, "/v2/session/login", u)["token"]
            get = dict(
                body,
                device="fixture0" + str(idx),
                get_id="request01",
                get_pools=["main", "emergency"],
            )
            r = req(p, "/v2/pools/manifest", get, token)
            dl = r["pilot"]["downloads"]
            assert {k: len(v["items"]) for k, v in dl.items()} == {
                "main": 40,
                "emergency": 8,
            }, r["pilot"]["get_wait"]
            assert req(p, "/v2/pools/manifest", get, token)["pilot"]["downloads"] == dl
            ids = {i["id"] for group in dl.values() for i in group["items"]}
            if idx == 0:
                listener_token = token
                shared = ids
                url = dl["main"]["items"][0]["url"]
                choice = dict(
                    style="winterlake",
                    report_mode="played60",
                    pool="main",
                    track_id=dl["main"]["items"][0]["id"],
                )
                item = req(p, "/v2/next", choice, token)["track"]
                assert item["liked"] is False and item["play_limit"] == 5
                toggle = dict(id=item["id"], liked=True)
                req(p, "/v2/like", toggle, status=401)
                req(p, "/v2/like", dict(toggle, liked=1), token, 400)
                req(p, "/v2/like", dict(toggle, plays=0), token, 400)
                before = r["pilot"]["pools"]["main"]["remaining_plays"]
                for _ in range(2):
                    assert req(p, "/v2/like", toggle, token) == dict(toggle, play_limit=5, plays=0)
                assert req(p, "/v2/pools/manifest", get, token)["pilot"]["pools"]["main"]["remaining_plays"] == before + 5
                report = dict(session=item["session"], played=True, listened_ms=1200)
                assert (
                    req(
                        p,
                        url,
                        token=token,
                        status=206,
                        headers={"X-AMN-Client-Protocol": "3", "Range": "bytes=0-3"},
                    )
                    == b"RIFF"
                )
                req(p, "/v2/report", report, token, 409)
                req(
                    p,
                    url,
                    token=token,
                    status=206,
                    headers={"X-AMN-Client-Protocol": "3", "Range": "bytes=4-"},
                )
                time.sleep(1.3)
                for _ in range(2):
                    req(p, "/v2/report", report, token, 204)
            else:
                assert shared == ids and len(shared) == 48
                req(
                    p,
                    url,
                    token=token,
                    status=404,
                    headers={"X-AMN-Client-Protocol": "3"},
                )
            assert r["play_policy"]["play_limit"] == 5
            if idx == 1:
                req(p, "/v2/like", toggle, token, 404)
                other_track = req(p, "/v2/next", choice, token)["track"]
                assert other_track["id"] == item["id"] and other_track["liked"] is False
        with contextlib.closing(sqlite3.connect(data / "amn.sqlite3")) as db:
            assert db.execute("select sum(n) from personal_plays").fetchone()[0] == 1
        # No shortcut to the ledger: nine further earned reports, twice each.
        for n in range(2,11):
            entry = req(p, "/v2/next", choice, listener_token)["track"]
            assert entry["id"] == item["id"] and entry["liked"] and entry["play_limit"] == 5
            req(p, "/v2/audio/"+entry["id"], token=listener_token)
            time.sleep(1.3)
            ticket = dict(session=entry["session"], played=True, listened_ms=1200)
            for _ in range(2):
                req(p, "/v2/report", ticket, listener_token, 204)
        req(p, "/v2/like", toggle, listener_token, 409)
        req(p, "/v2/audio/"+item["id"], token=listener_token, method="HEAD", status=404)
        with contextlib.closing(sqlite3.connect(data / "amn.sqlite3")) as db:
            assert db.execute("select n,reached_at is not null from personal_plays").fetchall()==[(10,1)]
        print("PASS 144 objects, six sealed batches, two accounts, 5 x 2 credits, tombstone")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as root:
        check(Path(root).resolve())
