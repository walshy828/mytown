from pathlib import Path

import pytest

from towndigest import textutil
from towndigest.textutil import PageText, PdfText, _tsv_confidence, extract_pdf, ocr_available

FX = Path(__file__).parent / "fixtures"
SCAN = FX / "scanned_minutes_cemetery_2026-09-24.pdf"  # 4 page images, no text layer
TYPED = FX / "southborough_vacancies_2026-08-06.pdf"     # ordinary text PDF

needs_ocr = pytest.mark.skipif(not ocr_available(), reason="pdftoppm/tesseract not installed")


def test_text_pdf_is_not_ocrd(monkeypatch):
    def boom(*a, **k):
        raise AssertionError("OCR should not run on a text PDF")
    monkeypatch.setattr(textutil, "_ocr_page", boom)
    r = extract_pdf(TYPED.read_bytes())
    assert r.method == "text"
    assert r.meta()["text_method"] == "text"
    assert "ocr_pages" not in r.meta()
    assert r.text.startswith("--- page 1 ---")


def test_scan_without_ocr_is_flagged_unreadable():
    r = extract_pdf(SCAN.read_bytes(), ocr=False)
    meta = r.meta()
    assert r.method == "none"
    assert meta["unreadable"] is True
    assert meta["empty_pages"] == [1, 2, 3, 4]


def test_scan_when_ocr_tools_missing(monkeypatch):
    monkeypatch.setattr(textutil.shutil, "which", lambda name: None)
    meta = extract_pdf(SCAN.read_bytes()).meta()
    assert meta["ocr_unavailable"] is True
    assert meta["unreadable"] is True


@needs_ocr
def test_scan_is_read_by_ocr():
    r = extract_pdf(SCAN.read_bytes())
    meta = r.meta()
    assert meta["text_method"] == "ocr"
    assert meta["ocr_pages"] == [1, 2, 3, 4]
    assert meta["ocr_confidence"] > 70
    assert "unreadable" not in meta
    assert "--- page 1 (scanned; text read by OCR) ---" in r.text
    for phrase in ("Cemetery Expansion Committee", "Bob Bezokas", "Marguerite Landry",
                   "cremation rate", "Ease of Acquisition"):
        assert phrase in r.text, phrase
    # Page 3 is a table scanned sideways: orientation detection should still read it.
    page3 = r.text.split("--- page 3")[1].split("--- page 4")[0]
    assert "Wetlands Constraints" in page3


def test_meta_mixed_pages():
    r = PdfText("", [PageText(1, "text", 300), PageText(2, "ocr", 120, 90.0), PageText(3, "ocr", 80, 80.0),
                     PageText(4, "none", 0)])
    assert r.meta() == {"text_method": "mixed", "page_count": 4, "ocr_pages": [2, 3],
                        "ocr_confidence": 85.0, "empty_pages": [4]}


def test_tsv_confidence_uses_word_rows_only():
    header = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext"
    rows = [
        "1\t1\t0\t0\t0\t0\t0\t0\t100\t100\t-1\t",
        "5\t1\t1\t1\t1\t1\t0\t0\t10\t10\t90\tTown",
        "5\t1\t1\t1\t1\t2\t0\t0\t10\t10\t70\tMeeting",
        "5\t1\t1\t1\t1\t3\t0\t0\t10\t10\t95\t ",
    ]
    assert _tsv_confidence("\n".join([header, *rows])) == 80.0
    assert _tsv_confidence(header) is None


def _fake_ocr(monkeypatch, confs):
    def fake_ocr(pdf_path, n, tmp):
        return "word " * 50, confs[n]

    def fake_render(pdf_path, n, stem):
        stem.with_suffix(".jpg").write_bytes(b"jpg")

    monkeypatch.setattr(textutil, "ocr_available", lambda: True)
    monkeypatch.setattr(textutil, "_ocr_page", fake_ocr)
    monkeypatch.setattr(textutil, "_render_image", fake_render)


def test_low_confidence_pages_keep_their_images(monkeypatch, tmp_path):
    _fake_ocr(monkeypatch, {1: 95.0, 2: 55.0, 3: 91.0, 4: 40.0})
    img_dir = tmp_path / "southborough-ma" / "raw" / "pages" / "abc"
    r = extract_pdf(SCAN.read_bytes(), image_dir=img_dir)
    meta = r.meta(root=tmp_path)
    assert meta["low_confidence_pages"] == [2, 4]
    assert meta["page_images"] == "southborough-ma/raw/pages/abc"
    assert meta["image_pages"] == [2, 4] and "images_capped" not in meta
    assert sorted(p.name for p in img_dir.iterdir()) == ["page-2.jpg", "page-4.jpg"]


def test_confident_ocr_keeps_no_images(monkeypatch, tmp_path):
    _fake_ocr(monkeypatch, {n: 96.0 for n in range(1, 5)})
    r = extract_pdf(SCAN.read_bytes(), image_dir=tmp_path / "imgs")
    assert "page_images" not in r.meta() and "low_confidence_pages" not in r.meta()
    assert not (tmp_path / "imgs").exists()


def test_image_cap_for_ordinary_documents(monkeypatch, tmp_path):
    _fake_ocr(monkeypatch, {n: 50.0 for n in range(1, 5)})
    monkeypatch.setattr(textutil, "MAX_PAGE_IMAGES", 2)
    meta = extract_pdf(SCAN.read_bytes(), image_dir=tmp_path / "imgs").meta()
    assert meta["image_pages"] == [1, 2] and meta["images_capped"] is True
    assert meta["low_confidence_pages"] == [1, 2, 3, 4]   # all still listed for review


def test_high_value_keeps_every_scanned_page(monkeypatch, tmp_path):
    _fake_ocr(monkeypatch, {1: 95.0, 2: 96.0, 3: 40.0, 4: 97.0})
    monkeypatch.setattr(textutil, "MAX_PAGE_IMAGES", 1)   # the cap does not apply
    meta = extract_pdf(SCAN.read_bytes(), image_dir=tmp_path / "imgs", high_value=True).meta()
    assert meta["image_pages"] == [1, 2, 3, 4] and "images_capped" not in meta
    assert (tmp_path / "imgs" / "original.pdf").read_bytes() == SCAN.read_bytes()
    assert meta["original_pdf"] == str(tmp_path / "imgs" / "original.pdf")


def test_ordinary_documents_do_not_keep_the_original(monkeypatch, tmp_path):
    _fake_ocr(monkeypatch, {n: 50.0 for n in range(1, 5)})
    meta = extract_pdf(SCAN.read_bytes(), image_dir=tmp_path / "imgs").meta(tmp_path)
    assert "original_pdf" not in meta and not (tmp_path / "imgs" / "original.pdf").exists()


def test_pages_are_read_in_parallel_with_the_same_result(monkeypatch, tmp_path):
    import threading
    import time

    seen, lock = set(), threading.Lock()
    confs = {1: 95.0, 2: 55.0, 3: 91.0, 4: 40.0}

    def slow_ocr(pdf_path, n, tmp):
        with lock:
            seen.add(threading.current_thread().name)
        time.sleep(0.05)
        return f"page {n} " + "word " * 50, confs[n]

    monkeypatch.setattr(textutil, "ocr_available", lambda: True)
    monkeypatch.setattr(textutil, "_ocr_page", slow_ocr)
    monkeypatch.setattr(textutil, "_render_image", lambda pdf, n, stem: stem.with_suffix(".jpg").write_bytes(b"j"))
    calls = []
    r = extract_pdf(SCAN.read_bytes(), image_dir=tmp_path / "i", page_threads=4,
                    progress=lambda d, t: calls.append((d, t)))
    assert len(seen) > 1                                       # more than one thread did OCR
    assert [p.n for p in r.pages if p.method == "ocr"] == [1, 2, 3, 4]
    assert r.text.index("page 1 ") < r.text.index("page 2 ") < r.text.index("page 4 ")   # page order kept
    assert r.image_pages == [2, 4] and calls[-1] == (4, 4)


def test_nul_characters_are_dropped():
    assert textutil._tidy("Annual\x00 Report\x00") == "Annual Report"


def test_surrogates_never_reach_utf8(tmp_path):
    bad = "Agenda \ud800 item \ud83d\ude00"
    assert textutil.clean_text(bad) == "Agenda \ufffd item \U0001f600"
    textutil.sha256(bad)
    rel = textutil.write_raw(tmp_path, "t", "agendas/a.txt", bad, {"title": bad})
    assert "\ufffd" in (tmp_path / rel).read_text(encoding="utf-8")
