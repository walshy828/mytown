"""People who can sign in to /admin (docs/admin-curation-design.md §6).

The web app verifies passwords (web/src/lib/auth.ts); this module only writes them, from the CLI:

    towndigest editors add --email you@example.com --name "Your Name" [--role admin|editor]
    towndigest editors passwd --email you@example.com
    towndigest editors list
    towndigest editors disable --email you@example.com   (and enable)

Hash format, shared with the web app: scrypt$N$r$p$<salt base64>$<hash base64>, 64-byte key.
Changing a password signs that person out everywhere (the session carries a fingerprint of the hash).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os

N, R, P, KEYLEN = 16384, 8, 1, 64
MIN_PASSWORD = 12


def hash_password(password: str) -> str:
    if len(password) < MIN_PASSWORD:
        raise ValueError(f"use at least {MIN_PASSWORD} characters")
    salt = os.urandom(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=N, r=R, p=P, dklen=KEYLEN)
    b64 = lambda b: base64.b64encode(b).decode()  # noqa: E731
    return f"scrypt${N}${R}${P}${b64(salt)}${b64(key)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, key = stored.split("$")
        if algo != "scrypt":
            return False
        want = base64.b64decode(key)
        got = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p), dklen=len(want))
        return hmac.compare_digest(got, want)
    except (ValueError, TypeError):
        return False


def _email(email: str) -> str:
    e = email.strip().lower()
    if "@" not in e or len(e) > 200:
        raise ValueError("give an email address")
    return e


def add(conn, email: str, name: str, password: str, role: str = "admin") -> dict:
    if role not in ("admin", "editor"):
        raise ValueError("role must be admin or editor")
    row = conn.execute(
        """INSERT INTO editors (email, name, role, password_hash) VALUES (%s,%s,%s,%s)
           ON CONFLICT (email) DO NOTHING RETURNING id""",
        (_email(email), name.strip() or email, role, hash_password(password))).fetchone()
    if row is None:
        raise ValueError(f"{email} is already an editor (use passwd to change the password)")
    conn.commit()
    return {"added": _email(email), "id": row["id"], "role": role}


def set_password(conn, email: str, password: str) -> dict:
    n = conn.execute("UPDATE editors SET password_hash=%s WHERE email=%s",
                     (hash_password(password), _email(email))).rowcount
    if not n:
        raise ValueError(f"no editor {email}")
    conn.commit()
    return {"password_changed": _email(email)}


def set_disabled(conn, email: str, disabled: bool) -> dict:
    n = conn.execute(f"UPDATE editors SET disabled_at={'now()' if disabled else 'NULL'} WHERE email=%s",
                     (_email(email),)).rowcount
    if not n:
        raise ValueError(f"no editor {email}")
    conn.commit()
    return {"disabled" if disabled else "enabled": _email(email)}


def list_editors(conn) -> list[dict]:
    return conn.execute(
        """SELECT email, name, role, password_hash IS NOT NULL AS has_password, last_login_at, disabled_at
             FROM editors ORDER BY id""").fetchall()
