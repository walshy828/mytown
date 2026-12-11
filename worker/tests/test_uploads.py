"""Pictures an editor uploads (editor_content kind 'image', docs/admin-curation-design.md §14)."""
from __future__ import annotations

import base64
import struct
import zlib

import pytest
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_curation import TID, _topic_with_summary

from towndigest import db, editor_content, uploads


def png(w=3, h=2) -> bytes:
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    raw = b"".join(b"\x00" + b"\x00\x00\x00" * w for _ in range(h))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def test_image_info_by_header_only():
    assert uploads.image_info(png(640, 480)) == ("image/png", 640, 480)
    webp = b"RIFF\x00\x00\x00\x00WEBPVP8X" + b"\x00" * 8 + (799).to_bytes(3, "little") + (599).to_bytes(3, "little")
    assert uploads.image_info(webp) == ("image/webp", 800, 600)
    for bad in (b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', b"GIF89a....", b"%PDF-1.4"):
        with pytest.raises(ValueError, match="PNG, JPEG or WebP"):
            uploads.image_info(bad)


def test_decode_limits():
    with pytest.raises(ValueError, match="limit is 5 MB"):
        uploads.decode({"b64": base64.b64encode(b"\x89PNG" + b"0" * uploads.MAX_BYTES).decode()})
    with pytest.raises(ValueError, match="didn't arrive whole"):
        uploads.decode({"b64": "not base64!!"})


def test_image_block_saves_once_and_keeps_its_picture_on_edit(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, _ = _topic_with_summary(conn)
        up = {"name": "deck.png", "b64": base64.b64encode(png(1200, 800)).decode()}
        item = {"topic_id": TID, "kind": "image", "upload": up, "also_on": ["page:schools"],
                "data": {"alt": "Bar chart of the FY28 request by stage, falling from October to December.",
                         "caption": "The request came down twice", "credit": "Made by the editor from the Dec 9 packet"}}
        assert "alt text" in editor_content.check(conn, town.slug, {**item, "data": {**item["data"], "alt": "chart"}})[0]
        assert "choose a picture" in editor_content.check(conn, town.slug, {**item, "upload": None})[0]
        out = editor_content.save(conn, town.slug, dict(item), author="ed@x.org")
        row = editor_content.live(conn, town.slug, TID)[0]
        uid = row["data"]["upload_id"]
        assert row["citations"] == [] and conn.execute("SELECT mime, width, height, filename FROM uploads WHERE id=%s", (uid,)).fetchone() == \
            {"mime": "image/png", "width": 1200, "height": 800, "filename": "deck.png"}
        # Same file again: same stored row. An edit without a new file keeps the picture.
        editor_content.save(conn, town.slug, dict(item), author="ed@x.org")
        assert conn.execute("SELECT count(*) AS n FROM uploads").fetchone()["n"] == 1
        editor_content.save(conn, town.slug, {**item, "id": out["id"], "upload": None,
                                              "data": {**item["data"], "upload_id": uid, "caption": "New caption"}}, author="ed@x.org")
        row = editor_content.live(conn, town.slug, TID)[0]
        assert row["data"]["upload_id"] == uid and row["data"]["caption"] == "New caption"
        assert "picture shown on the page (the editor's own graphic; its contents are not checked" in editor_content.prompt_block([row])
