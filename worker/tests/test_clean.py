from towndigest.ai import clean
from towndigest.ai.cards import split_pages
from towndigest.topics import parse_term, term_in_text, topic_lines, Term


def _doc(n=5):
    return "".join(
        f"--- page {i} ---\n          Annual Town Report 2025\n\n      Section {i} text about the   library   budget.\n"
        f"The trustees met {i} times.\nCirculation rose again.\nHours were extended.\n"
        f"Salaries ............................ 12,345\n"
        f"Line item            FY25          FY26\n"
        f"Books               1,000         1,200\n\n          Page {i} of {n}\n" for i in range(1, n + 1))


def test_running_headers_kept_once_and_page_numbers_dropped():
    out = clean.clean_pages(split_pages(_doc()))
    assert "Annual Town Report 2025" in out[1] and all("Annual Town Report" not in out[i] for i in range(2, 6))
    assert all("Page " not in t for t in out.values())
    assert "Salaries … 12,345" in out[1]
    assert "Section 1 text about the library budget." in out[1]              # prose spacing collapsed
    assert "Line item            FY25" in out[1]                             # table spacing kept
    assert sum(map(len, out.values())) < len(_doc()) * 0.7


def test_quotes_still_match_after_cleaning():
    raw = split_pages(_doc())
    tidy = clean.clean_pages(raw)
    for n in raw:
        assert clean.norm(tidy[n]).replace("annual town report 2025 ", "") in clean.norm(raw[n])


def test_short_documents_and_blank_pages():
    assert clean.clean_for_ai("Hello    world\n\n\n\nBye") == "Hello world\n\nBye"
    out = clean.clean_for_ai("--- page 1 ---\nSome real text on the first page here.\n--- page 2 ---\n  3  \n")
    assert "--- page 2 ---\n(blank page)" in out and out.startswith("--- page 1 ---")


def test_scanned_page_markers_are_kept():
    out = clean.clean_for_ai("--- page 7 (scanned; text read by OCR) ---\nWarrant article seven text.\n")
    assert out.startswith("--- page 7 (scanned; text read by OCR) ---")


def test_transcript_thinned_to_paragraphs():
    tr = "\n".join(f"[0:{m:02d}:{s:02d}] line {m}-{s} [laughter]" for m in range(3) for s in range(0, 60, 10))
    out = clean.clean_for_ai(tr, "transcript")
    assert out.splitlines()[0].startswith("[0:00:00] line 0-0 line 0-10")
    assert len(out.splitlines()) == 4 and "[laughter]" not in out           # every ~45 s
    assert clean.is_transcript(tr)


def test_duplicate_pages_point_to_first_copy():
    seen = {}
    page = "\nThe same long page of text. " * 20
    a = clean.dedupe_pages({1: page, 2: "short"}, 10, seen)
    b = clean.dedupe_pages({1: "other", 5: page}, 11, seen)
    assert a[1] == page and b[5].strip() == "(same text as document 10 page 1; not repeated here)"
    c = clean.dedupe_pages({9: page}, 10, seen)
    assert "page 1 of this document" in c[9]


def test_parse_term_syntax():
    assert parse_term("Coslin Drive") == Term("Coslin Drive")
    assert parse_term('"PILOT"') == Term("PILOT", True)
    assert parse_term("Encompass + prevention | coalition") == Term("Encompass", False, ("prevention", "coalition"))
    assert term_in_text(parse_term('"PILOT"'), "the PILOT deal") and not term_in_text(parse_term('"PILOT"'), "a pilot")
    assert not term_in_text(parse_term("Encompass + coalition"), "Encompass Health")


def test_topic_lines_brief_only_for_named_topics():
    ts = [{"topic_id": "costco", "title": "Costco site (Dell)", "brief": "The store.", "search_terms": ["Coslin Drive"]},
          {"topic_id": "library", "title": "Library roof", "brief": "Roof work.", "search_terms": []}]
    out = topic_lines(ts, "Traffic at Coslin Drive was discussed.")
    named, other = out.split("Other topics")
    assert "- costco (Costco site (Dell)): The store. [look for: Coslin Drive]" in named
    assert "- library (Library roof)" in other and "Roof work." not in out
    assert "Roof work." in topic_lines(ts)                                   # no text: the full list as before


def test_dedupe_same_document_twice_is_not_a_copy():
    seen = {}
    page = "\nThe same long page of text. " * 20
    clean.dedupe_pages({1: page}, 10, seen)
    assert clean.dedupe_pages({1: page}, 10, seen)[1] == page
