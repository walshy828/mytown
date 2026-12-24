"""Tracing a board's recommendations to what happened next (docs/board-impact-design.md)."""
from __future__ import annotations

import copy

from towndigest import rec_trace as rt

TASK = {
    "board": "zba", "until": "2026-12-24", "bodies": ["zba", "select-board", "planning-board", "town-meeting", "other"], "candidates": ["mi:1:0", "mi:1:1"],
    "pool": {
        "mi:1:0": {"date": "2026-07-15", "body": "zba", "name": "ZBA", "text": "Two-family draft approved and sent to the Select Board for Town Meeting", "action": None},
        "mi:1:1": {"date": "2026-07-15", "body": "zba", "name": "ZBA", "text": "Porch variance approved at Main Street", "action": None},
        "mi:2:0": {"date": "2026-09-15", "body": "select-board", "name": "Select Board", "text": "The board supports the two-family article as printed", "action": None},
        "mi:3:0": {"date": "2026-08-01", "body": "planning-board", "name": "Planning Board", "text": "The two-family article hearing was opened by the board", "action": None},
        "tm:stm:2": {"date": "2026-10-17", "body": "town-meeting", "name": "Town Meeting article", "text": "Two-family dwellings RESULT: failed, 85 for to 80 against", "action": "failed"},
    }}
GOOD = {"asks": [{"refs": ["mi:1:0"], "ask": "Allow two-family homes without the two-year wait", "to": "town-meeting",
                  "quote": "Two-family draft approved and sent to the Select Board", "result": "refused", "follow": "tm:stm:2",
                  "follow_quote": "Two-family dwellings RESULT: failed, 85 for", "why": "It is the article the ZBA drafted."}],
        "not_asks": [{"ref": "mi:1:1", "why": "its own variance"}]}


def _with(**change):
    got = copy.deepcopy(GOOD)
    got["asks"][0].update(change)
    return "\n".join(rt.check(got, TASK))


def test_a_good_trace_passes():
    assert rt.check(GOOD, TASK) == []


def test_quotes_must_be_printed():
    assert "follow_quote" in _with(follow_quote="Two-family dwellings RESULT: passed by a lot")
    assert "quote (5 to 40 words)" in _with(quote="words that were never said by anyone")


def test_follow_must_be_the_right_body_and_later():
    assert "Planning Board's" in _with(to="select-board", follow="mi:3:0", follow_quote="The two-family article hearing was opened")
    assert "later item" in _with(follow="mi:1:0", follow_quote="Two-family draft approved and sent to")


def test_another_board_may_have_it_on_the_way_to_town_meeting():
    hearing = {"follow": "mi:3:0", "follow_quote": "The two-family article hearing was opened"}
    assert _with(result="taken_up", **hearing) == ""
    assert _with(result="changed", **hearing) == ""          # another body did it another way
    assert "Planning Board's" in _with(result="adopted", **hearing)


def test_every_candidate_is_placed_once():
    assert rt.check({"asks": GOOD["asks"], "not_asks": []}, TASK) == ["mi:1:1: not placed in asks or not_asks"]
    twice = {**GOOD, "not_asks": [*GOOD["not_asks"], {"ref": "mi:1:0", "why": "x"}]}
    assert rt.check(twice, TASK) == ["mi:1:0: placed 2 times"]


def test_none_is_split_by_date():
    none = {**GOOD["asks"][0], "result": "none", "follow": None, "follow_quote": None}
    assert rt.final_result(none, TASK) == "no_answer"                                          # a Town Meeting came and went
    assert rt.final_result({**none, "to": "select-board"}, TASK) == "pending"                   # 162 days
    assert rt.final_result({**none, "to": "select-board"}, {**TASK, "until": "2027-02-01"}) == "no_answer"


def test_candidates_are_votes_that_are_not_housekeeping():
    def it(title, status):
        return {"title": title, "summary": "", "decision": {"status": status}}
    assert rt.is_candidate(it("Porch approved", "voted"))
    assert not rt.is_candidate(it("Minutes approved", "voted"))
    assert not rt.is_candidate(it("Draft recommended to the Select Board", "discussed"))
    assert not rt.is_candidate({**it("Porch approved", "voted"), "editor_removed": {"id": 1}})
