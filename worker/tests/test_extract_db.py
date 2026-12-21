"""Re-reading stored scanned PDFs (towndigest extract --missing) against a real Postgres.

Skipped when Postgres isn't reachable or OCR tools aren't installed.
"""
from __future__ import annotations

import pytest

from towndigest import db
from towndigest.ai.summarize import meetings_needing_summary
from towndigest.config import load_town
from towndigest.extract import find_garbled, find_unread, reextract
from towndigest.textutil import ocr_available
from test_collect_db import FX, ROOT, FakeHttp, settings  # noqa: F401 - pytest fixture

URL = "https://southboroughma.gov/AgendaCenter/ViewFile/Minutes/_09242026-6954"


@pytest.mark.skipif(not ocr_available(), reason="pdftoppm/tesseract not installed")
def test_missing_scan_is_reread_and_resummarized(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        board = conn.execute("SELECT id FROM boards WHERE town_slug=%s ORDER BY id LIMIT 1", (town.slug,)).fetchone()["id"]
        mid = conn.execute(
            "INSERT INTO meetings (town_slug, board_id, meeting_date, status) VALUES (%s,%s,'2026-09-24','held') RETURNING id",
            (town.slug, board)).fetchone()["id"]
        # As stored before OCR existed: page markers and nothing else.
        empty = "--- page 1 ---\n\n--- page 2 ---\n\n--- page 3 ---\n\n--- page 4 ---"
        doc_id, _ = db.upsert_document(
            conn, town.slug, source_id="agendacenter", kind="minutes", external_key="agendacenter:09242026-6954:minutes",
            url=URL, content_hash="pdfhash", body=empty, title="Cemetery Expansion Committee — Minutes",
            meeting_id=mid, content_type="application/pdf", bytes_=1, text_path=None, meta={})
        # Pretend the meeting was already summarized from the empty text.
        before = meetings_needing_summary(conn, town.slug, _d("2026-09-01"), _d("2026-10-01"), "x")[0]["new_hash"]
        conn.execute("""INSERT INTO meeting_summaries (meeting_id, town_slug, source, provider, prompt_version, input_hash, summary)
                        VALUES (%s,%s,'api','test','t',%s,'{}')""", (mid, town.slug, before))
        conn.commit()
        assert meetings_needing_summary(conn, town.slug, _d("2026-09-01"), _d("2026-10-01"), "x") == []

        assert [d["id"] for d in find_unread(conn, town.slug)] == [doc_id]
        fake = FakeHttp({URL: ("application/pdf", (FX / "scanned_minutes_cemetery_2026-09-24.pdf").read_bytes())})

        dry = reextract(conn, fake, settings.data_dir, town.slug, find_unread(conn, town.slug), dry_run=True)
        assert dry[0]["status"] == "would update"
        assert conn.execute("SELECT chars FROM documents WHERE id=%s", (doc_id,)).fetchone()["chars"] == len(empty)

        res = reextract(conn, fake, settings.data_dir, town.slug, find_unread(conn, town.slug))
        assert res[0]["status"] == "updated" and res[0]["text_method"] == "ocr"
        row = conn.execute("SELECT body, meta, content_hash FROM documents WHERE id=%s", (doc_id,)).fetchone()
        assert "Bezokas" in row["body"]
        assert row["meta"]["text_method"] == "ocr" and row["meta"]["reextracted"] is True
        assert row["content_hash"] == "pdfhash"   # still the PDF's hash

        # Already OCR'd: not a candidate any more, and the meeting now needs a fresh summary.
        assert find_unread(conn, town.slug) == []
        todo = meetings_needing_summary(conn, town.slug, _d("2026-09-01"), _d("2026-10-01"), "x")
        assert [m["id"] for m in todo] == [mid]


@pytest.mark.skipif(not ocr_available(), reason="pdftoppm/tesseract not installed")
def test_glyph_code_text_is_found_and_reread(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    glyphs = "--- page 1 ---\n" + "/0/1 /2/3 /i255/1 /5 /i255/6/1 /7 /0/8/9 /1 /10 /1 /7 /11 /8 /i255\n" * 80
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        # Long enough, and "mixed": neither the length test nor the OCR'd-already test may hide it.
        doc_id, _ = db.upsert_document(
            conn, town.slug, source_id="agendacenter", kind="minutes", external_key="agendacenter:x:minutes",
            url=URL, content_hash="pdfhash", body=glyphs, title="Golf Course Committee — Minutes",
            content_type="application/pdf", bytes_=1, text_path=None, meta={"text_method": "mixed"})
        conn.commit()
        found = find_garbled(conn, town.slug)
        assert [(d["id"], d["garbled_pages"]) for d in found] == [(doc_id, [1])]
        assert [d["id"] for d in find_unread(conn, town.slug)] == [doc_id]

        fake = FakeHttp({URL: ("application/pdf", (FX / "scanned_minutes_cemetery_2026-09-24.pdf").read_bytes())})
        res = reextract(conn, fake, settings.data_dir, town.slug, found)
        assert res[0]["status"] == "updated" and res[0]["words_before"] == 0
        assert "Bezokas" in conn.execute("SELECT body FROM documents WHERE id=%s", (doc_id,)).fetchone()["body"]
        assert find_garbled(conn, town.slug) == []


def _d(s):
    from datetime import date
    return date.fromisoformat(s)
