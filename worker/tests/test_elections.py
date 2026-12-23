from towndigest import elections as el


def _contest(**o):
    return {"office": "Moderator", "seats": 1, "page": 1, "candidates": [{"name": "A", "votes": 1320}], "others": 0,
            "blanks": 80, "total": 1400, **o}


def test_parts_add_to_the_total_and_are_printed():
    page = {1: "A 1,320\nBlanks 80\nTotal 1,400"}
    e = {"date": "2023-05-09", "kind": "annual", "contests": [_contest()]}
    assert el.check([e], page) == []
    assert "add to" in el.check([{**e, "contests": [_contest(blanks=81)]}], page)[0]
    lost = _contest(candidates=[{"name": "A", "votes": 1300}], blanks=100)
    assert "not printed" in el.check([{**e, "contests": [lost]}], page)[0]
    assert el.check([{**e, "contests": [{**lost, "image": True}]}], page) == []


def test_pages_of_one_election_are_combined():
    a = {"date": "2013-05-13", "kind": "annual", "ballots_cast": None, "contests": [_contest()]}
    b = {"date": "2013-05-13", "kind": "annual", "ballots_cast": 1400, "questions": [{"num": "1"}]}
    [got] = el.combine([a, b])
    assert len(got["contests"]) == 1 and len(got["questions"]) == 1 and got["ballots_cast"] == 1400


def test_a_tie_for_the_last_seat_names_no_one_for_it():
    c = {"seats": 2, "candidates": [{"name": "A", "votes": 9}, {"name": "B", "votes": 5}, {"name": "C", "votes": 5}]}
    assert el.winners(c) == ["A"]


def test_a_re_merge_keeps_what_was_written_by_hand():
    old = {"questions": [{"num": "1", "about": "Roof", "article": {"meeting": "atm", "num": 4}, "yes": 1}]}
    got = el.keep_hand({"questions": [{"num": "1", "yes": 2}]}, old)
    assert got["questions"][0] == {"num": "1", "yes": 2, "about": "Roof", "article": {"meeting": "atm", "num": 4}}


def test_build_attaches_the_article():
    q = {"num": "1", "page": 1, "text": "Shall", "yes": 2, "no": 1, "blanks": 0, "total": 3, "article": {"meeting": "atm", "num": 4}}
    e = {"date": "2026-05-12", "kind": "annual", "doc": 1, "questions": [q]}
    got = el.build([e], {("atm", 4): {"title": "Roof"}})["elections"][0]["questions"][0]
    assert got["passed"] and got["article"] == {"title": "Roof"}
