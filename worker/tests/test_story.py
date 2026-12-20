import copy

from towndigest.ai import story as s

RECS = {
    "mi:1:0": {"ref": "mi:1:0", "date": "2026-08-11", "board": "Select Board", "summary": "Two budgets asked for.",
               "discussion": {"positions": [{"point": "x"}]}},
    "mi:2:0": {"ref": "mi:2:0", "date": "2026-10-30", "board": "Personnel Board", "vote": "Unanimous (4-0)",
               "summary": "Recommended both."},
    "mi:3:1": {"ref": "mi:3:1", "date": "2026-12-15", "board": "Select Board", "summary": "Draft with a 3.81% increase.",
               "discussion": {"positions": [{"point": "y"}]}},
}
ENTRY = {"records": RECS, "stages": 3}

GOOD = {
    "topic_id": "fy28",
    "latest": [{"date": "2026-12-15", "body": "Select Board", "text": "A draft with a 3.81% increase.", "items": ["mi:3:1"]},
               {"date": "2026-10-30", "body": "Personnel Board", "text": "Recommended both.", "items": ["mi:2:0"]}],
    "drivers": [],
    "issues": [{"question": "A or B?", "status": "open", "decided_by": ["Select Board"], "options": ["A", "B"],
                "points": [{"option": "A", "side": "for", "point": "Keeps services.", "who": "Fire Chief", "items": ["mi:3:1"]}],
                "agreement": None, "consensus": "unclear", "consensus_note": "No vote yet.", "still_open": [],
                "items": ["mi:1:0", "mi:3:1"]}],
    "stances": [{"proposal": "Budgets A and B", "body": "Personnel Board", "stance": "recommended", "vote": "4-0",
                 "date": "2026-10-30", "item": "mi:2:0"}],
    "shifts": [{"issue": 0, "who": "Select Board", "date": "2026-12-15", "from": "two budgets", "to": "one draft",
                "because": "not stated", "items": ["mi:1:0", "mi:3:1"]}],
    "chapters": [{"title": "Two budgets", "start": "2026-08", "end": "2026-10", "text": "Asked for two.",
                  "milestones": ["mi:2:0"], "items": ["mi:1:0", "mi:2:0"], "stages": [0]},
                 {"title": "A draft", "start": "2026-12", "end": "2026-12-16", "text": "Draft.", "milestones": [],
                  "items": ["mi:3:1"], "stages": [2]}],
}


def problems(change=None):
    d = copy.deepcopy(GOOD)
    if change:
        change(d)
    return s.check_story("fy28", s.Story.model_validate(d), ENTRY)


def test_good_story_passes():
    assert problems() == []


def test_figures_must_be_printed_in_what_is_cited():
    def f(d): d["latest"][1]["text"] = "Recommended a $2.5 million cut."
    assert any("not printed" in p for p in problems(f))


def test_vote_must_match_the_record():
    def wrong(d): d["stances"][0]["vote"] = "3-1"
    assert any("records 'Unanimous (4-0)'" in p for p in problems(wrong))
    def novote(d): d["stances"][0]["vote"] = None
    assert any("needs the vote" in p for p in problems(novote))


def test_points_need_discussion_notes_and_known_refs():
    def f(d): d["issues"][0]["points"][0]["items"] = ["mi:9:9"]
    assert any("not in the record" in p for p in problems(f))
    def g(d): d["issues"][0]["points"][0]["option"] = "C"
    assert any("not one of the options" in p for p in problems(g))


def test_chapters_run_forwards_and_hold_their_items():
    def f(d): d["chapters"][1]["start"] = "2026-09"
    assert any("starts before" in p for p in problems(f))
    def g(d): d["chapters"][0]["items"].append("mi:3:1")
    assert any("outside" in p for p in problems(g))


def test_shift_needs_two_meetings():
    def f(d): d["shifts"][0]["items"] = ["mi:3:1"]
    assert any("at least 2" in p for p in problems(f))


def test_stored_keeps_from_key():
    st = s.Story.model_validate(GOOD)
    assert s.stored(st)["shifts"][0]["from"] == "two budgets"
