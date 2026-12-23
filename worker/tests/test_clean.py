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
    assert "Line item    FY25    FY26" in out[1]                             # table gaps kept, narrowed to GAP_MAX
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


# ---- packet trimming ----

def _mins(date, n_pages, start=1):
    pages = {start: f"TOWN OF SOUTHBOROUGH SELECT BOARD Meeting Minutes\nMeeting Date: Tuesday, {date}\nPresent: A, B, C\n" + "Discussion of budget items. " * 120}
    for i in range(1, n_pages):
        pages[start + i] = f"{i * 45} " + "The Board discussed the matter at length. " * 100
    return pages


def test_prior_minutes_shortened_to_opening_and_stub():
    pages = {1: "Agenda item: approve minutes. " * 20, **_mins("November 17, 2026", 4, 2), 6: "Contract amendment text. " * 40}
    out, notes = clean.trim_pages(pages)
    assert 1 in out and 6 in out and out[6] == pages[6]          # neighbours untouched
    assert set(out) == {1, 2, 6}                                  # pages 3-5 folded into the stub on page 2
    assert "November 17, 2026" in out[2] and "pages 2-5" in out[2]
    assert len(out[2]) < 2000
    assert len(notes) == 1 and "2-5" in notes[0]


def test_two_adjacent_minutes_sets_are_separate_runs():
    pages = {**_mins("November 17, 2026", 3, 1), **_mins("December 2, 2026", 3, 4)}
    out, notes = clean.trim_pages(pages)
    assert set(out) == {1, 4} and len(notes) == 2


def test_recorded_instrument_shortened_but_policy_text_kept():
    deed = "The Grantor hereby conveys to the Grantee the premises with easements and covenants. Witness my hand. " * 40
    pages = {1: "Shade tree policy. The Town shall plant trees. " * 60, 2: deed, 3: deed, 4: "Warrant article text. " * 30}
    out, notes = clean.trim_pages(pages)
    assert out[1] == pages[1] and out[4] == pages[4]
    assert set(out) == {1, 2, 4} and len(notes) == 1


def test_short_runs_are_left_alone():
    pages = {1: "Meeting Minutes\nMeeting Date: Monday, May 4, 2026\nShort.", 2: "Other text. " * 30}
    out, notes = clean.trim_pages(pages)
    assert set(out) == {1, 2} and not notes


def test_fit_pages_cuts_longest_first_and_keeps_short_whole():
    pages = {1: "a" * 100, 2: "b" * 5000, 3: "c" * 5000, 4: "d" * 100}
    out, cut = clean.fit_pages(pages, 3200, floor=50)
    assert cut and out[1] == pages[1] and out[4] == pages[4]
    assert sum(len(t) for t in out.values()) <= 3200 + 2 * 40     # + the "rest not shown" tails
    assert out[2].startswith("b") and "not shown" in out[2]
    same, cut = clean.fit_pages(pages, 10**6)
    assert not cut and same == pages


def test_trim_packet_keeps_markers_and_text_without_markers():
    pages = {1: "Agenda item. " * 50, **_mins("November 17, 2026", 3, 2)}
    text = "".join(f"--- page {n} ---\n{t}\n" for n, t in pages.items())
    out, notes = clean.trim_packet(text, 100_000)
    assert "--- page 1 ---" in out and "--- page 2 ---" in out and "--- page 3 ---" not in out and notes
    assert clean.trim_packet("no markers here", 10) == ("no markers here", [])


def test_huge_table_gaps_are_narrowed():
    # some PDFs print tens of thousands of spaces between columns (one warrant: 65M characters, 99.9% spaces)
    page = "Article 1    Appropriation" + " " * 50_000 + "$1,200,000" + " " * 30_000 + "Finance\n" * 1
    out = clean.clean_pages({1: page})[1]
    assert len(out) < 80 and "$1,200,000" in out


def test_card_parts_sized_by_cleaned_text():
    from towndigest.ai.cards import doc_parts, plan_parts

    body = "".join(f"--- page {n} ---\nCol a{' ' * 20_000}Col b{' ' * 20_000}Col c\n" for n in range(1, 31))
    assert len(doc_parts(body, [])) >= 20          # raw size: a part every page or two
    assert plan_parts(body, []) == [(1, 30)]       # what the model reads: one part


def test_listings_are_skipped():
    from datetime import date

    from towndigest.ai.budget import doc_impact

    t = lambda title, **kw: doc_impact({"title": title, "doc_type": "study", **kw}, set(), {}, today=date(2026, 12, 16))[0]
    assert t("Fiscal Year 2024 Real Estate Assessments") == "skip"
    assert t("Abutters List for 12 Main St") == "skip"
    assert t("Special Town Meeting Warrant", keep=False) == "skip"
    assert t("FY27 Budget", doc_type="budget", year=2026, high_value=True) == "high"
    assert t("Old study", year=2009) == "low"


def test_tidy_speech_drops_noise_keeps_meaning():
    t = clean.tidy_speech
    assert t("Um, I think, you know, the the budget is, uh, fine.") == "I think the budget is fine."
    assert t("we don't we don't have a a plan") == "we don't have a plan"
    assert t("I I I think so") == "I think so"
    assert t("Well, the umbrella policy, um. Next.") == "Well, the umbrella policy. Next."
    # Meaning stays: assent, a real question, softeners, figures
    assert t("Okay. Correct. Right. Uh-huh. Mm-hmm.") == "Okay. Correct. Right. Uh-huh. Mm-hmm."
    assert t("Do you know the cost?") == "Do you know the cost?"
    assert t("it's sort of a gap") == "it's sort of a gap"
    assert t("we voted 5 5 times") == "we voted 5 5 times"
    assert t("It's the, uh, $1.4 million gap") == "It's the $1.4 million gap"


def test_speaker_label_only_when_speaker_changes():
    lines = []
    for i in range(12):
        who = "Ann Lee" if i < 6 else "Bo Park"
        lines.append(f"[0:{i:02d}:00] {who}: Point number {i}.")
    out = clean.clean_transcript("\n".join(lines)).splitlines()
    assert out[0] == "[0:00:00] Ann Lee: Point number 0."
    assert out[1] == "[0:01:00] Point number 1."
    assert out[6] == "[0:06:00] Bo Park: Point number 6."
    assert sum("Ann Lee:" in x for x in out) == 1


def test_compact_text_keeps_every_word_and_marks_columns():
    raw = ("      Nominal Capacity (MG)            1.30          0.275       0.460\n\n\n\n"
           "   The  board   voted to   approve.\nSalaries                 1,234,567\nSalaries ........... 12\n"
           "Signed                    Chair\n")
    out = clean.compact_text(raw)
    assert out.split("\n") == ["Nominal Capacity (MG) | 1.30 | 0.275 | 0.460", "", "The board voted to approve.",
                               "Salaries | 1,234,567", "Salaries … 12", "Signed Chair"]
    assert clean.norm(out) == clean.norm(raw)
    assert clean.compact_text(out) == out
