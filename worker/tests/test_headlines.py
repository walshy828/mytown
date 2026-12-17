import json

from towndigest.ai.headlines import check_headline, facts, figures_missing, validate_file

SUMMARY = {
    "headline": "The School Committee voted 5-0 to support a $26,893,215 FY28 school budget, 2.98% above FY27.",
    "summary": "The committee backed the budget a month early so the town has numbers for its override decision.",
    "detailed_summary": "Three residents spoke. The fire station is now expected to finish in April.",
    "items": [
        {"title": "FY28 school budget", "summary": "Voted 5-0.", "kind": "vote", "category": "money",
         "amounts": [{"label": "FY28 budget", "amount_usd": 26893215}, {"label": "capital", "amount_usd": 1662000}],
         "decision": {"status": "decided", "next_step": None, "decide_by": "2027-01-05"}},
        {"title": "Removed", "summary": "x", "editor_removed": True, "amounts": [{"label": "z", "amount_usd": 999}]},
    ],
    "public_comment": {"count": 3, "themes": ["class sizes"]},
}
F = facts(1, "School Committee", "2026-12-09", SUMMARY)


def test_facts_skip_removed_items():
    assert [it["title"] for it in F["items"]] == ["FY28 school budget"]


def test_good_headline_passes():
    assert check_headline("Committee backs $26.9M budget, 2.98% up, a month early", F) == []
    assert check_headline("Fire station completion slips to April as three residents speak", F) == []
    assert check_headline("Committee votes 5-0 for FY28 school budget ahead of override talks", F) == []


def test_rounded_amounts_match():
    assert figures_missing("$1.7M capital list advances", F) == []
    assert figures_missing("$1.662 million capital list advances", F) == []
    assert figures_missing("$27M budget", F) == []          # 26.89M rounds to 27M


def test_invented_numbers_fail():
    assert figures_missing("$30M budget passes", F) == ["$30M"]
    assert figures_missing("Budget passes 4-1", F) == ["4-1"]
    assert figures_missing("Budget rises 5.5%", F) == ["5.5%"]
    assert figures_missing("$999 item", F) == ["$999"]        # only in an item an editor removed


def test_labels_are_not_figures():
    assert figures_missing("FY28 plan heads to 40B review for 300th year", F) == []


def test_style_rules():
    assert any("hype" in p for p in check_headline("Residents slam the FY28 school budget at the meeting", F))
    assert any("question" in p for p in check_headline("Will the FY28 school budget pass at Town Meeting?", F))
    assert any("characters" in p for p in check_headline("Budget " + "very " * 20 + "long", F))
    assert any("words" in p for p in check_headline("Budget passes", F))
    assert any("full stop" in p for p in check_headline("Committee backs the FY28 school budget a month early.", F))
    assert check_headline("", F) == ["news_headline is empty"]
    assert any("board name" in p for p in check_headline("School Committee backs the FY28 school budget a month early", F))


def test_validate_file(tmp_path):
    (tmp_path / "headlines-in-001.json").write_text(json.dumps({"meetings": [F, {**F, "meeting_id": 2}]}))
    out = tmp_path / "headlines-out-001.json"
    out.write_text(json.dumps([{"meeting_id": 1, "news_headline": "Committee backs $26.9M school budget a month early"},
                               {"meeting_id": 7, "news_headline": "x"}]))
    problems = validate_file(out)
    assert any("meeting_id 7" in p for p in problems)
    assert any("meeting 2: no headline" in p for p in problems)
    assert not any(p.startswith("meeting 1 ") for p in problems)
