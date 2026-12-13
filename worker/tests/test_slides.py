"""Slides picked from a stored PDF, page pictures, and placing editor items on other pages (design step 5)."""
from __future__ import annotations

import shutil

import pytest
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_curation import TID, _topic_with_summary
from test_editor_content import _deck

from towndigest import editor_content, page_images
from towndigest.textutil import page_image_dir
from towndigest import db


def test_parse_slides_and_doc():
    assert editor_content.parse_slides("4 Budget drivers\np. 9: Enrollment\n\n12") == [
        {"page": 4, "caption": "Budget drivers"}, {"page": 9, "caption": "Enrollment"}, {"page": 12, "caption": ""}]
    with pytest.raises(ValueError, match="twice"):
        editor_content.parse_slides("4\n4 again")
    with pytest.raises(ValueError, match="page number"):
        editor_content.parse_slides("Budget drivers")
    assert editor_content.parse_doc("https://site/documents/154?page=3") == 154
    assert editor_content.parse_doc(" doc 77 ") == 77


def test_drive_links_download_the_file():
    assert page_images.download_url("https://drive.google.com/file/d/1zUI51CE_r-x/view?usp=drive_web") == \
        "https://drive.google.com/uc?export=download&id=1zUI51CE_r-x"
    assert page_images.download_url("https://southboroughma.gov/DocumentCenter/View/4601") == \
        "https://southboroughma.gov/DocumentCenter/View/4601"


def test_jpeg_size_reads_the_frame_header():
    # Minimal JPEG: SOI, APP0 (len 16), SOF0 with height 300, width 400.
    app0 = b"\xff\xe0\x00\x10" + b"JFIF\x00" + b"\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    sof = b"\xff\xc0\x00\x11\x08" + (300).to_bytes(2, "big") + (400).to_bytes(2, "big") + b"\x03" + b"\x00" * 9
    assert page_images.jpeg_size(b"\xff\xd8" + app0 + sof) == (400, 300)


def test_slides_save_draws_pages_and_feeds_the_writer(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, _ = _topic_with_summary(conn)
        doc = _deck(conn, town)
        drawn = []
        item = {"topic_id": TID, "kind": "slides", "title": "Key slides", "also_on": ["page:schools"],
                "data": {"doc": f"/documents/{doc}", "pages": "2 The ask\n1"}}
        assert "no page 5" in editor_content.check(conn, town.slug, {**item, "data": {"doc": doc, "pages": "5"}})[0]
        assert "also_on can only" in editor_content.check(conn, town.slug, {**item, "also_on": ["page:home"]})[0]
        out = editor_content.save(conn, town.slug, item, author="ed@x.org", images=lambda d, ps: drawn.append((d, ps)))
        assert drawn == [(doc, [2, 1])]
        row = editor_content.live(conn, town.slug, TID)[0]
        assert row["data"] == {"doc": doc, "pages": [{"page": 2, "caption": "The ask"}, {"page": 1, "caption": ""}]}
        assert row["citations"] == [{"doc": doc, "page": 2}, {"doc": doc, "page": 1}] and row["also_on"] == ["page:schools"]
        block = editor_content.prompt_block([row])
        assert f"slides shown on the page: Key slides: document {doc}, page 2 (The ask); page 1" in block

        def broken(d, ps):
            raise ValueError("couldn't download")
        with pytest.raises(ValueError, match="couldn't download"):
            editor_content.save(conn, town.slug, {**item, "id": out["id"]}, author="ed@x.org", images=broken)


def test_ensure_renders_once_from_a_kept_pdf(settings, tmp_path):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, _ = _topic_with_summary(conn)
        doc = _deck(conn, town)
        h = conn.execute("SELECT content_hash FROM documents WHERE id=%s", (doc,)).fetchone()["content_hash"]
        kept = page_image_dir(tmp_path, town.slug, h) / "original.pdf"
        kept.parent.mkdir(parents=True)
        kept.write_bytes(b"%PDF-1.4 fake")
        calls = []

        def fake(pdf, page):
            calls.append((pdf, page))
            return b"\xff\xd8jpeg", 1400, 1000

        assert page_images.ensure(conn, tmp_path, town.slug, doc, [1, 2], render=fake, fetch=False) == {"rendered": [1, 2], "kept": []}
        assert page_images.ensure(conn, tmp_path, town.slug, doc, [2], render=fake, fetch=False) == {"rendered": [], "kept": [2]}
        assert calls == [(kept, 1), (kept, 2)]
        assert conn.execute("SELECT width, height FROM page_images WHERE document_id=%s AND page=1", (doc,)).fetchone() == \
            {"width": 1400, "height": 1000}
        with pytest.raises(ValueError, match="no copy"):
            page_images.ensure(conn, tmp_path / "elsewhere", town.slug, doc, [3], render=fake, fetch=False)


@pytest.mark.skipif(not shutil.which("pdftoppm"), reason="poppler not installed")
def test_render_page_with_poppler(tmp_path):
    from pypdf import PdfWriter

    w = PdfWriter()
    w.add_blank_page(width=200, height=100)
    pdf = tmp_path / "p.pdf"
    with pdf.open("wb") as f:
        w.write(f)
    data, width, height = page_images.render_page(pdf, 1)
    assert data[:2] == b"\xff\xd8" and width == page_images.WIDTH and height == 700


def test_reader_page_uses_kept_images_and_pdf_without_fetching(settings, tmp_path):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, _ = _topic_with_summary(conn)
        doc = _deck(conn, town)
        h = conn.execute("SELECT content_hash FROM documents WHERE id=%s", (doc,)).fetchone()["content_hash"]
        d = page_image_dir(tmp_path, town.slug, h)
        calls = []

        def fake(pdf, page):
            calls.append(page)
            return b"\xff\xd8drawn", 1400, 1000

        # Nothing kept: no picture, and no download on a reader's request.
        assert page_images.reader_info(conn, tmp_path, town.slug, doc) == {"all": False, "pages": []}
        assert page_images.reader_page(conn, tmp_path, town.slug, doc, 1, render=fake) is None
        # An OCR page image kept at extraction.
        d.mkdir(parents=True)
        (d / "page-2.jpg").write_bytes(b"\xff\xd8ocr")
        assert page_images.reader_info(conn, tmp_path, town.slug, doc) == {"all": False, "pages": [2]}
        assert page_images.reader_page(conn, tmp_path, town.slug, doc, 2, render=fake) == b"\xff\xd8ocr"
        # A kept PDF: every page, drawn once and cached as view-<n>.jpg.
        (d / "original.pdf").write_bytes(b"%PDF-1.4 fake")
        assert page_images.reader_info(conn, tmp_path, town.slug, doc)["all"] is True
        assert page_images.reader_page(conn, tmp_path, town.slug, doc, 3, render=fake) == b"\xff\xd8drawn"
        assert page_images.reader_page(conn, tmp_path, town.slug, doc, 3, render=fake) == b"\xff\xd8drawn"
        assert calls == [3] and (d / "view-3.jpg").exists()
        assert page_images.reader_page(conn, tmp_path, town.slug, 999999, 1, render=fake) is None
