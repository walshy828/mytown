"""PDFs whose font layer is noise (glyph codes, private-use or shifted characters) are detected and OCR'd."""
from __future__ import annotations

from pathlib import Path

import pytest

from towndigest import textutil
from towndigest.extract import garbled_pages, word_count
from towndigest.textutil import extract_pdf, is_garbled, ocr_available, readable_words

FX = Path(__file__).parent / "fixtures"
TYPED = FX / "southborough_vacancies_2026-08-06.pdf"   # ordinary two-page text PDF

# The start of the stored text of a real Agenda Center minutes file (meeting 2764).
GLYPHS = """/0/1 /2/3 /i255/1 /5 /i255/6/1 /7 /0/8/9 /1 /10 /1 /7 /11 /8 /i255
/12/13 /13/14/15/16/i255/18/13/i255/19/20/16/i255/21 /18/22 /23/i255/24 /25/16/26/27/i255
/28/29/i255/31 /32/33/33/32 /34/i255/35/36/37/38/38/36/i255"""
GID = "/gid00050/gid00028/gid00047/gid00032/gid00045\n/gid00040/gid00091/gid00028 /gid00037/gid00028/gid00039"
PRIVATE_USE = "\uf037\uf023\uf023\uf035\uf029\uf033\uf030\uf02d\uf029\uf021\uf027 " * 6
SHIFTED = "([LVWLQJ\x033HDN\x03(OHYDWLRQ\x03RI\x03+LJKHVW\x03([LVWLQJ\x032XWOHW\x03([LVWLQJ\x03'XUDWLRQ"


@pytest.mark.parametrize("text", [GLYPHS, GID, PRIVATE_USE, SHIFTED], ids=["glyphs", "gid", "private-use", "shifted"])
def test_garbled_text_is_detected(text):
    assert is_garbled(text)


@pytest.mark.parametrize("text", [
    "The Select Board met on Tuesday and voted 5-0 to approve the minutes of the last meeting.",
    "Date          PR#/Warrant#     Amount\n6/10/2025     24/25-50     $1,204.00\n10/14/2025    26/8     $88.10",
    "Read it at https://southboroughma.gov/AgendaCenter/ViewFile/Minutes/_04062026-6738 or /1900/Town-Clerk",
    "Staff will:\n\uf0b7 review the plan\n\uf0b7 report to the Board in June with a full list of costs",
    "/0/1 /2/3",                       # too little to judge
    "",
], ids=["prose", "warrant-dates", "urls", "bullets", "tiny", "empty"])
def test_ordinary_text_is_not_garbled(text):
    assert not is_garbled(text)


def test_stored_body_is_judged_page_by_page():
    body = f"--- page 1 ---\nThe committee met and approved the minutes.\n\n--- page 2 ---\n{GLYPHS}"
    assert garbled_pages(body) == [2]
    assert word_count(body) == 7                  # the glyph codes are not words
    assert readable_words(GLYPHS) == 0


def _layer(monkeypatch, text):
    monkeypatch.setattr(textutil, "_text_layer", lambda page: text)


def test_garbled_page_goes_to_ocr(monkeypatch):
    _layer(monkeypatch, GLYPHS)
    monkeypatch.setattr(textutil, "ocr_available", lambda: True)
    # Fewer words than the glyph layer has "words": it must still win.
    monkeypatch.setattr(textutil, "_ocr_page", lambda pdf, n, tmp: ("Meeting canceled for lack of quorum", 93.0))
    r = extract_pdf(TYPED.read_bytes())
    meta = r.meta()
    assert meta["text_method"] == "ocr" and meta["ocr_pages"] == [1, 2] and meta["garbled_pages"] == [1, 2]
    assert "Meeting canceled" in r.text and "/i255" not in r.text


@pytest.mark.parametrize("ocr_tools", [True, False], ids=["ocr-reads-nothing", "no-ocr-tools"])
def test_glyph_codes_are_never_stored(monkeypatch, ocr_tools):
    _layer(monkeypatch, GLYPHS)
    monkeypatch.setattr(textutil, "ocr_available", lambda: ocr_tools)
    monkeypatch.setattr(textutil, "_ocr_page", lambda pdf, n, tmp: ("", None))
    monkeypatch.setattr(textutil, "_render_image", lambda pdf, n, stem: None)
    r = extract_pdf(TYPED.read_bytes())
    assert "/i255" not in r.text
    assert r.meta()["unreadable"] is True and r.meta()["garbled_pages"] == [1, 2]


def test_partly_garbled_page_keeps_its_readable_text_without_ocr(monkeypatch):
    prose = "The committee reviewed the site plan and asked the applicant to return in June with more detail. " * 3
    _layer(monkeypatch, prose + "\n" + SHIFTED * 4)
    monkeypatch.setattr(textutil, "ocr_available", lambda: False)
    r = extract_pdf(TYPED.read_bytes())
    assert "reviewed the site plan" in r.text and r.method == "text"


@pytest.mark.skipif(not ocr_available(), reason="pdftoppm/tesseract not installed")
def test_garbled_layer_is_read_from_the_page_image(monkeypatch):
    _layer(monkeypatch, GLYPHS)
    r = extract_pdf(TYPED.read_bytes())
    assert r.meta()["text_method"] == "ocr"
    assert "Southborough" in r.text and not is_garbled(r.text)
