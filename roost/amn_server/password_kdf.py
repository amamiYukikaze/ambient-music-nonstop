# SPDX-License-Identifier: AGPL-3.0-only
import hashlib, unicodedata


def derive(password, salt):
    return hashlib.scrypt(
        password.encode(), salt=salt, n=2**17, r=8, p=1, maxmem=192 * 1024**2
    )


def norm(x):
    return unicodedata.normalize("NFKC", x).strip()
