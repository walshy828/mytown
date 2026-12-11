"""Schools page planning layer: citation checks (no database)."""
from __future__ import annotations

import yaml

from towndigest.schools import resolve, split_keys

DOCS = {59: {"id": 59, "title": "SSC packet", "url": "https://drive/x", "meeting_date": "2026-12-09",
             "body": "--- page 1 ---\nagenda\n--- page 53 ---\nInitial Budget Requests (Oct) $29,513,273 $3,398,555\n"}}
MEETINGS = {42: {"id": 42, "board": "Southborough School Committee", "meeting_date": "2026-09-09"}}


def test_resolve_links_cites_and_checks_pages_and_dollars():
    data = {
        "next_year": {"stages": [{"stage": "Requests", "amount": 29513273, "increase": 3398555}], "stages_cite": {"doc": 59, "page": 53},
                      "recommended": 26893215, "cite": {"doc": 59, "page": 53}},
        "principals_cite": {"meeting": 42},
        "bad": {"cite": {"doc": 59, "page": 99}},
        "gone": {"cite": {"meeting": 7}},
    }
    errors, warnings = resolve(data, DOCS, MEETINGS)
    assert data["next_year"]["stages_cite"]["url"] == "https://drive/x#page=53"
    assert data["principals_cite"]["url"] == "/meetings/42" and data["principals_cite"]["date"] == "2026-09-09"
    assert any("no page 99" in e for e in errors) and any("meeting 7 not found" in e for e in errors)
    # the stages' figures are on page 53; the recommended figure isn't, and the stages (cited apart) are not re-checked
    assert warnings == ["next_year.cite: $26,893,215 is not printed on document 59 page 53"]


def test_image_cite_skips_the_printed_check_but_not_the_page_check():
    data = {"chart": {"years": [{"fy": 2026, "amount": 2557023}], "years_cite": {"doc": 59, "page": 53, "image": True}},
            "bad": {"amount": 2557023, "cite": {"doc": 59, "page": 98, "image": True}}}
    errors, warnings = resolve(data, DOCS, MEETINGS)
    assert warnings == [] and errors == ["bad.cite: document 59 has no page 98 (it has 2)"]


def test_split_keys_catches_an_unquoted_comma():
    data = yaml.safe_load("options:\n  - {name: Plus gym, entrance and learning spaces, amount: 1}\n")
    assert split_keys(data) == ["options[0]: 'entrance and learning spaces' looks like text cut at a comma; quote the value before it"]


# ---------------- drafting an update from a packet ----------------

from pathlib import Path

from towndigest.schools import build_task, check_patch, render

PACKET = (Path(__file__).parent / "fixtures" / "schools_packet.txt").read_text()
PKT = {77: {"id": 77, "title": "SSC packet 12/9", "url": "https://drive/p", "meeting_date": "2026-12-09", "body": PACKET}}
BASE_TEXT = """\
# header comment
as_of: 2026-11-12

# kept by hand
district:
  name: Southborough Public Schools

next_year:
  fiscal_year: 2028
  # the stages so far
  stages:
    - {stage: Requests, month: October, amount: 29513273}
  stages_cite: {doc: 77, page: 3}

risks:
  - {text: "An old risk.", cite: {doc: 77, page: 3}}
"""
BASE = yaml.safe_load(BASE_TEXT)


def test_task_file_leaves_out_ledger_pages_and_blank_leaves_out_the_current_file():
    meta = {"id": 77, "title": "SSC packet 12/9", "board": "Southborough School Committee", "meeting_date": "2026-12-09"}
    md, keep, ledger = build_task(meta, PACKET, BASE_TEXT, BASE)
    assert keep == [1, 3, 4] and ledger == [2]
    assert "--- page 3 ---" in md and "$29,513,273" in md and "DEPT HEADS" not in md
    assert "## SCHEMA" in md and "stages:" in md and "<dollars>" in md and "## CURRENT FILE" in md
    assert "schools-out-77.yaml" in md
    blank, _, _ = build_task(meta, PACKET, BASE_TEXT, BASE, blank=True, pages={3})
    assert "## CURRENT FILE" not in blank and "--- page 1 ---" not in blank and "--- page 3 ---" in blank


def test_good_patch_applies_and_keeps_untouched_sections_text():
    patch = yaml.safe_load("""
doc: 77
summary: Preliminary and recommended budgets added.
changes:
  - path: as_of
    value: 2026-12-09
    why: packet date
  - path: next_year.stages
    op: append
    value:
      - {stage: Preliminary budget, month: November, amount: 27514571, increase: 1399853, pct: 5.36}
      - {stage: "Superintendent's recommended budget", month: December, amount: 26893215, increase: 778497, pct: 2.98}
    why: two new stages
  - path: next_year.recommended
    value: 26893215
    why: recommended budget
  - path: next_year.cite
    value: {doc: 77, page: 3}
    why: source
  - path: current_year.revolving.funds
    value:
      - {name: Food services, balance: 71701, projected: 505722}
    why: revolving funds (cents rounded as the page prints them)
  - path: current_year.revolving.cite
    value: {doc: 77, page: 4}
    why: source
""")
    errors, warnings, draft = check_patch(patch, BASE, PKT, {})
    assert errors == [] and warnings == []
    assert [s["amount"] for s in draft["next_year"]["stages"]] == [29513273, 27514571, 26893215]
    text = render(BASE_TEXT, BASE, draft)
    assert yaml.safe_load(text) == draft
    assert "# kept by hand\ndistrict:\n  name: Southborough Public Schools\n" in text   # untouched block kept verbatim
    assert "risks:\n  - {text: \"An old risk.\"" in text
    assert "- {stage: Preliminary budget, month: November, amount: 27514571" in text   # rows stay one per line


def test_bad_patch_is_rejected():
    patch = yaml.safe_load("""
doc: 77
changes:
  - path: risks
    op: append
    value:
      - {text: "No source given."}
    why: new risk
  - path: next_year.recommended
    value: 26900000
    why: a rounded figure, with a cite
  - path: next_year.cite
    value: {doc: 77, page: 3}
    why: source
  - path: next_year.stages
    match: {stage: Vote}
    value: {stage: Vote, amount: 1}
    why: no such stage
  - path: district.name
    value: X
    why: not allowed
  - path: risks
    op: append
    value:
      - {text: "Cites a page that isn't there.", cite: {doc: 77, page: 9}}
""")
    errors, _, _ = check_patch(patch, BASE, PKT, {})
    text = "\n".join(errors)
    assert "changes[0] (risks): risks[0]: no cite for text" in text
    assert "next_year.recommended: $26,900,000 is not printed on document 77 page 3" in text
    assert "picks 0 items" in text
    assert "'district' can't be changed here" in text
    assert "changes[5] (risks): say why" in text and "has no page 9" in text
