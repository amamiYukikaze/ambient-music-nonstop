# SPDX-License-Identifier: AGPL-3.0-only
"""Install, import and serve a standalone AMN library."""

import argparse
import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import sys
import tempfile
import wave
from mutagen.flac import FLAC
from mutagen.oggopus import OggOpus
from .core import State, WEIGHTS
from .password_kdf import derive, norm
from .sessions import player


def initialize(data, media, name, password, batch=False):
    name = norm(name)
    if (
        not re.fullmatch(r"[\w-]{1,40}", name)
        or not 12 <= len(password) <= 128
        or not password.strip()
    ):
        raise ValueError("Use a 1–40 character name and a 12–128 character password.")
    for d in (data, media):
        if d.exists() and any(d.iterdir()):
            raise ValueError("Initialization requires two empty folders.")
    salt = secrets.token_bytes(16)
    digest = derive(password, salt)
    for d in (data, media):
        d.mkdir(mode=0o700, parents=True, exist_ok=True)
    owner = secrets.token_bytes(32)
    for p in (data / "owner", media / ".amn-owner"):
        with p.open("xb") as f:
            f.write(owner)
    s = State(data, media)
    with s.db() as db:
        db.execute(
            "create table account_passwords(uid text primary key,name text unique not null,salt blob not null,digest blob not null)"
        )
        db.execute(
            "insert into account_passwords values('admin',?,?,?)", (name, salt, digest)
        )
        if batch:
            db.execute("insert into opts values('roost_mode','batch')")
    s.batch = batch
    return s


def existing(data, media):
    db = data / "amn.sqlite3"
    if db.is_symlink() or not db.is_file() or (data / "owner").is_symlink():
        raise ValueError("No initialized library. Check directories or run init.")
    if (
        not (data / "owner").is_file()
        or not (media / ".amn-owner").is_file()
        or (media / ".amn-owner").is_symlink()
        or len((data / "owner").read_bytes()) != 32
        or (data / "owner").read_bytes() != (media / ".amn-owner").read_bytes()
    ):
        raise ValueError("Media directory unavailable or mismatched.")
    s = State(data, media)
    with s.db() as db:
        s.batch = bool(
            db.execute(
                "select 1 from opts where k='roost_mode' and v='batch'"
            ).fetchone()
        )
    s.check()
    return s


def duration(path):
    if path.suffix == ".wav":
        with wave.open(str(path), "rb") as f:
            return f.getnframes() / f.getframerate()
    return (FLAC if path.suffix == ".flac" else OggOpus)(path).info.length


def ingest(s, src, style, title):
    suffix = src.suffix.lower()
    if (
        suffix not in (".wav", ".flac", ".opus")
        or src.is_symlink()
        or not src.is_file()
    ):
        raise ValueError("Use a regular WAV, FLAC or Ogg Opus file.")
    if style not in WEIGHTS or not title.strip() or len(title) > 180:
        raise ValueError("Invalid style or title.")
    s.check()
    with tempfile.TemporaryDirectory(dir=s.pool) as work:
        staged = Path(work) / ("audio" + suffix)
        shutil.copyfile(src, staged)
        seconds = duration(staged)
        if not 0 < seconds <= 3600:
            raise ValueError("Supported duration: 0–3600 seconds.")
        with staged.open("rb") as f:
            digest = hashlib.file_digest(f, "sha256").hexdigest()
        tid = secrets.token_hex(16)
        dest = s.track_path(tid, style, suffix)
        dest.parent.mkdir(exist_ok=True)
        details = dict(duration=seconds, metadata=dict(qc=dict(final=dict(lufs=None))))
        with s.db() as db:
            present = db.execute(
                "select id from tracks where sha=?", (digest,)
            ).fetchone()
            if present:
                return present[0], False
            if dest.exists() or dest.resolve() != dest:
                raise ValueError("Unexpected destination.")
            db.execute(
                "insert into tracks values(?,?,?,?,?,?,0)",
                (
                    tid,
                    style,
                    title,
                    digest,
                    int(not s.batch),
                    "staged" if s.batch else "live",
                ),
            )
            db.execute(
                "insert into media values(?,?,?)", (tid, suffix, json.dumps(details))
            )
            os.replace(staged, dest)
        return tid, True


from . import roost
import sqlite3


def plan(s, style, pool, commit):
    from . import pilot, recommend, stock_guard
    import time

    if not s.batch:
        raise ValueError("Legacy Service keeps its original policy.")
    player(s)
    size = pilot.SIZE[pool]
    with s.db() as db:
        g = db.execute(
            "select coalesce(max(batch),0)+1 from pilot_batch where style=? and pool=?",
            (style, pool),
        ).fetchone()[0]
        rows = db.execute(
            "select id,sha,suffix from tracks join media using(id) where style=? and state='staged' and approved=0 order by tracks.rowid limit ?",
            (style, size),
        ).fetchall()
        if len(rows) != size:
            raise ValueError(
                f"Need {size} staged files for {style}/{pool}, have {len(rows)}."
            )
        digest = hashlib.sha256(
            json.dumps([style, pool, g, [(r[0], r[1]) for r in rows]]).encode()
        ).hexdigest()
        print(style, pool, g, size, digest)
        if not commit:
            for k, sha, _ in rows:
                print(k, sha)
            return
        if not secrets.compare_digest(commit, digest):
            raise ValueError("Plan changed, review again.")
        for k, sha, suffix in rows:
            stock_guard.proof(s, k, style, suffix, sha)
            db.execute("update tracks set state='live',approved=1 where id=?", (k,))
            db.execute(
                "insert into pool_members values(?,?,?,?,null)", (k, style, pool, g)
            )
        pilot.stage(
            db,
            style,
            pool,
            g,
            {k: sha for k, sha, _ in rows},
            recommend.available,
            time.time(),
        )
        if not pilot.lanes(db, style) and all(
            pilot.ready(db, style, p, i, recommend.available, time.time())
            for p in pilot.SIZE
            for i in (1, 2, 3)
        ):
            for p in pilot.SIZE:
                for i in (1, 2, 3):
                    if not stock_guard.attest(
                        db, s, style, p, i, recommend.available, time.time()
                    ):
                        raise ValueError("Incomplete batch")
                pilot.activate(db, style, p, recommend.available, time.time())
        print("Sealed", style, pool, g)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(
        prog="python -m amn_server",
        description="Roostone Wing · 栖所 / Roost · ACE Music https://acemusic.ai",
    )
    parser.add_argument(
        "--version", action="version", version="Roostone Wing · Roost " + roost.VERSION
    )
    root = Path.home() / ".amn-server"
    parser.add_argument(
        "--data", type=Path, default=os.getenv("AMN_DATA", root / "state")
    )
    parser.add_argument("--media", type=Path, default=os.getenv("AMN_MEDIA"))
    cmds = parser.add_subparsers(dest="cmd", required=True)
    init = cmds.add_parser("init")
    init.add_argument("--admin", required=True)
    init.add_argument("--batch", action="store_true")
    add = cmds.add_parser("import")
    add.add_argument("audio", type=Path)
    add.add_argument("--style", choices=sorted(WEIGHTS), required=True)
    add.add_argument("--title")
    seal = cmds.add_parser("seal")
    seal.add_argument("--style", choices=sorted(WEIGHTS), required=True)
    seal.add_argument("--pool", choices=["main", "emergency"], required=True)
    seal.add_argument("--approve")
    start = cmds.add_parser("serve")
    start.add_argument("--port", type=int, default=os.getenv("AMN_PORT"))
    start.add_argument("--admin-port", type=int, default=os.getenv("AMN_ADMIN_PORT"))
    for cmd in ["doctor", "recover-admin"]:
        cmds.add_parser(cmd)
    args = parser.parse_args()
    data = args.data.expanduser().resolve()
    cfgfile = data / "roost.json"
    cfg = json.loads(cfgfile.read_text(encoding="utf8")) if cfgfile.is_file() else {}
    media = (
        (args.media or Path(cfg.get("media", root / "media"))).expanduser().absolute()
    )
    roost.directories(data, media)
    if args.cmd == "init":
        if not sys.stdin.isatty():
            parser.error("Initialize in an interactive terminal.")
        pw = getpass.getpass("New administrator password (12–128 characters): ")
        if pw != getpass.getpass("Confirm password: "):
            parser.error("Passwords differ.")
        initialize(data, media, args.admin, pw, args.batch)
        roost.save(cfgfile, dict(media=str(media)))
        print("Initialized private state and media directories.")
    elif args.cmd == "serve":
        roost.start(args, data, media, cfg, initialize, existing)
    else:
        s = existing(data, media)
        if args.cmd == "import":
            tid, added = ingest(
                s, args.audio, args.style, args.title or args.audio.stem
            )
            print(
                ("Staged" if s.batch else "Imported") if added else "Already present",
                tid,
            )
        elif args.cmd == "seal":
            plan(s, args.style, args.pool, args.approve)
        elif args.cmd == "doctor":
            player(s)
            print(json.dumps(roost.inspect(s)))
        elif args.cmd == "recover-admin":
            if not sys.stdin.isatty():
                parser.error("Stop Roost and run in an interactive terminal.")
            new = getpass.getpass("New admin password: ")
            if (
                not 12 <= len(new) <= 128
                or not new.strip()
                or new != getpass.getpass("Confirm: ")
            ):
                parser.error("Invalid or mismatched password.")
            salt = secrets.token_bytes(16)
            with s.db() as db:
                if (
                    db.execute(
                        "update account_passwords set salt=?,digest=? where uid='admin'",
                        (salt, derive(new, salt)),
                    ).rowcount
                    != 1
                ):
                    raise ValueError("No admin")
            print("Administrator password reset. Restart Roost.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, RuntimeError, sqlite3.Error) as exc:
        raise SystemExit(str(exc))
