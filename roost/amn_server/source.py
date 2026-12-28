# SPDX-License-Identifier: AGPL-3.0-only
"""Offer the running source using an explicit allowlist. Never walk a data folder."""

from pathlib import Path
from functools import lru_cache
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED
from werkzeug.wrappers import Response

ROOT = Path(__file__).resolve().parent.parent
FILES = [
    ".dockerignore",
    "Caddyfile.example",
    "DEPLOY.md",
    "Dockerfile",
    "LICENSE",
    "NOTICE.md",
    "VERSION",
    "amn_server/__init__.py",
    "amn_server/__main__.py",
    "amn_server/accounts.html",
    "amn_server/admin.py",
    "amn_server/core.py",
    "amn_server/invites.py",
    "amn_server/legacy.py",
    "amn_server/mixed.py",
    "amn_server/offline.py",
    "amn_server/password_kdf.py",
    "amn_server/peer.py",
    "amn_server/pilot.py",
    "amn_server/policy.py",
    "amn_server/pools.py",
    "amn_server/recommend.py",
    "amn_server/resume.py",
    "amn_server/roost.py",
    "amn_server/sessions.py",
    "amn_server/source.py",
    "amn_server/stock_guard.py",
    "compose.yaml",
    "launch.cjs",
    "package-lock.json",
    "package.json",
    "requirements.txt",
    "test_roost.py",
    "test_server.py",
]


@lru_cache(maxsize=1)
def archive():
    out = BytesIO()
    with ZipFile(out, "w", ZIP_DEFLATED) as z:
        for name in FILES:
            p = ROOT / name
            if p.resolve() != p or not p.is_file():
                raise RuntimeError("Source file not found: " + name)
            from zipfile import ZipInfo

            info = ZipInfo("amn-server/" + name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, p.read_bytes(), compress_type=ZIP_DEFLATED)
    return out.getvalue()


def source_response(env, start):
    return Response(
        archive(),
        mimetype="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="amn-server.zip"',
            "Cache-Control": "no-store",
        },
    )(env, start)
