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


def test_split_keys_catches_an_unquoted_comma():
    data = yaml.safe_load("options:\n  - {name: Plus gym, entrance and learning spaces, amount: 1}\n")
    assert split_keys(data) == ["options[0]: 'entrance and learning spaces' looks like text cut at a comma; quote the value before it"]
