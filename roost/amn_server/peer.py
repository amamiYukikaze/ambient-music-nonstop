# SPDX-License-Identifier: AGPL-3.0-only
"""Permit only loopback and the direct host gateway of a dedicated Compose bridge."""

from functools import lru_cache
from ipaddress import IPv4Address
from pathlib import Path
import os


@lru_cache(maxsize=1)
def peers():
    allowed = {"127.0.0.1"}
    if os.environ.get("AMN_COMPOSE") == "1":
        rows = Path("/proc/net/route").read_text().splitlines()[1:]
        gateways = {
            str(IPv4Address(bytes.fromhex(fields[2])[::-1]))
            for fields in map(str.split, rows)
            if fields[1] == "00000000" and int(fields[3], 16) & 3 == 3
        }
        if len(gateways) != 1 or "0.0.0.0" in gateways:
            raise RuntimeError("Expected one Docker bridge gateway")
        allowed.update(gateways)
    return frozenset(allowed)


def bind_address():
    return "0.0.0.0" if len(peers()) == 2 else "127.0.0.1"
