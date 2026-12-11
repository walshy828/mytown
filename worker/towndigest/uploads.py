"""Images an editor uploads for a topic page (editor_content kind 'image', docs/admin-curation-design.md §14).

Only PNG, JPEG and WebP, recognised by their first bytes (never by the name or the type the browser claims), at most
MAX_BYTES. SVG is refused on purpose: it can carry scripts. Stored once per file (same bytes, same row).
"""
from __future__ import annotations

import base64
import binascii
import hashlib

MAX_BYTES = 5 * 1024 * 1024


def image_info(data: bytes) -> tuple[str, int, int]:
    """(mime, width, height) of a PNG, JPEG or WebP; ValueError for anything else."""
    if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR":
        return "image/png", int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
    if data[:3] == b"\xff\xd8\xff":
        from .page_images import jpeg_size

        w, h = jpeg_size(data)
        return "image/jpeg", w, h
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        chunk = data[12:16]
        if chunk == b"VP8X":
            return "image/webp", 1 + int.from_bytes(data[24:27], "little"), 1 + int.from_bytes(data[27:30], "little")
        if chunk == b"VP8L":
            b = int.from_bytes(data[21:25], "little")
            return "image/webp", (b & 0x3FFF) + 1, ((b >> 14) & 0x3FFF) + 1
        if chunk == b"VP8 ":
            return "image/webp", int.from_bytes(data[26:28], "little") & 0x3FFF, int.from_bytes(data[28:30], "little") & 0x3FFF
    raise ValueError("upload a PNG, JPEG or WebP picture (export it from Keynote, Canva or Excel as PNG)")


def decode(upload: dict) -> tuple[bytes, str, int, int]:
    """The file from the form ({b64, name}), checked: (bytes, mime, width, height)."""
    try:
        data = base64.b64decode(upload.get("b64") or "", validate=True)
    except (binascii.Error, ValueError) as e:
        raise ValueError("the upload didn't arrive whole; try again") from e
    if not data:
        raise ValueError("choose a picture to upload")
    if len(data) > MAX_BYTES:
        raise ValueError(f"the picture is {len(data) / 1024 / 1024:.1f} MB; the limit is {MAX_BYTES // 1024 // 1024} MB")
    mime, w, h = image_info(data)
    if not (0 < w <= 12000 and 0 < h <= 12000):
        raise ValueError("couldn't read the picture's size")
    return data, mime, w, h


def store(conn, town_slug: str, image: tuple[bytes, str, int, int], *, filename: str | None, author: str) -> int:
    data, mime, w, h = image
    row = conn.execute(
        """INSERT INTO uploads (town_slug, sha256, mime, width, height, bytes, filename, author) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (town_slug, sha256) DO UPDATE SET filename = coalesce(uploads.filename, EXCLUDED.filename)
           RETURNING id""",
        (town_slug, hashlib.sha256(data).hexdigest(), mime, w, h, data, (filename or "")[:200] or None, author)).fetchone()
    return row["id"]
