"""Pass U: the checks on an article card (no database, no AI)."""
from towndigest import tm_cards as tc

TEXT = ("RESULT: PASSED, 90 for to 32 against.\n[W] Printed article: To appropriate $1,250,000 for the roof. "
        "The roof has leaked for two winters. Submitted by resident Pat Example, by Town Meeting.")
TASK = {"areas": ["schools", "roads"], "articles": [{
    "tm_key": "atm-2026-04-11", "num": 4, "date": "2026-04-11", "title": "Roof", "text": TEXT, "hash": "h",
    "src": {"W": {"kind": "warrant", "doc_id": 1, "page": 2, "text": TEXT},
            "D7": {"kind": "debate", "meeting_id": 9, "time": "0:10:00", "speaking_as": "resident", "as_body": None,
                   "stance": "against", "motion": "article", "quote": "it costs too much", "text": "it costs too much"}}}]}


def card(**kw):
    return {"meeting": "atm-2026-04-11", "num": 4, "title": "Replace the school roof", "area": "schools",
            "bottom_line": "Spends $1.25 million to replace the roof.", "what": "The old roof leaks when it rains.",
            "vote_story": None, "check": None,
            "for": [{"point": "The roof has leaked for two winters.", "src": "W", "quote": "The roof has leaked for two winters"}],
            "against": [{"point": "A resident said it costs too much.", "src": "D7", "quote": None}], **kw}


def test_a_good_card_keeps_its_sources():
    good, bad = tc.check([card()], TASK)
    assert bad == []
    assert [p["src"]["kind"] for p in good[0]["points"]] == ["warrant", "debate"]
    assert good[0]["points"][1]["quote"] == "it costs too much"      # from the record, not the writer


def test_rejects_what_the_record_does_not_say():
    for kw, why in (
            ({"bottom_line": "Spends $1.4 million to replace the roof."}, "figures not printed"),
            ({"for": [{"point": "The roof is very old now.", "src": "W", "quote": "the roof is a hundred years old"}]}, "not in W"),
            ({"for": [{"point": "A resident said it costs too much.", "src": "D7", "quote": None}]}, "not for it"),
            ({"for": [{"point": "The roof has leaked for years.", "src": "A", "quote": "x"}]}, "not evidence"),
            ({"what": "Pat Example asked for the new roof."}, "names a person"),
            ({"vote_story": "Voters passed it because they were worried about leaks."}, "why voters decided"),
            ({"area": "sports"}, "area must be"), ({"title": "To see if the Town will vote"}, "plain name")):
        good, bad = tc.check([card(**kw)], TASK)
        assert not good and why in bad[0], (why, bad)
    assert "no card for" in tc.check([], TASK)[1][0]


def test_a_body_after_by_is_not_a_person():
    assert tc.check([card(what="It needs a yes at Town Meeting to go ahead.")], TASK)[1] == []
