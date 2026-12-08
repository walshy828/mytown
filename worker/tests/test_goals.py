from pathlib import Path

import pytest

from towndigest.adapters.page_watch import doc_label, document_links
from towndigest.goals import flatten, load_goals

TOWNS = Path(__file__).resolve().parents[2] / "towns"


def test_town_goals_file_is_valid():
    plans, goals, articles = flatten(load_goals(TOWNS, "southborough-ma"))
    assert plans[0]["plan_id"] == "fy27-select-board"
    ids = {g["goal_id"] for g in goals}
    assert {"atwood-tower", "recc", "neary-project", "stormwater-enterprise"} <= ids
    assert all(g["timeline"] == "FY27" for g in goals)
    assert [a["num"] for a in articles] == list(range(1, 9))
    assert next(a for a in articles if a["num"] == 2)["result"] == "failed"


def test_flatten_rejects_unknown_goal_reference():
    data = {"plans": [{"id": "p", "title": "P", "areas": [{"title": "A", "goals": [{"id": "a", "title": "A"}]}]}],
            "town_meetings": [{"id": "stm", "title": "STM", "date": "2026-10-17",
                               "articles": [{"num": 1, "title": "x", "goal_ids": ["nope"]}]}]}
    with pytest.raises(ValueError, match="unknown goal ids"):
        flatten(data)


def test_document_links_dedupe_skip_and_extra():
    links = [
        {"label": "Click here to view the warrant Saturday, October 17–10:00 AM Trottier Middle School Auditorium and more text "
                  "that goes on far too long to be a title",
         "url": "https://southboroughma.gov/DocumentCenter/View/6336/Warrant-for-101726-STM-92426"},
        {"label": "October 17, 2026, Special Town Meeting Minutes", "url": "https://southboroughma.gov/DocumentCenter/View/6517"},
        {"label": "Winter Parking Ban (PDF)", "url": "https://southboroughma.gov/DocumentCenter/View/5301/Winter-Parking-Ban-25-26"},
        {"label": "Elections", "url": "https://www.sec.state.ma.us/OVR/"},
    ]
    extra = [{"label": "Minutes again", "url": "https://southboroughma.gov/DocumentCenter/View/6517/STM-Minutes"}]
    docs = document_links(links, None, "parking", extra)
    assert [d["key"] for d in docs] == ["6517", "6336"]
    assert docs[0]["label"] == "Minutes again"
    assert docs[1]["label"] == "Warrant for 101726 STM 92426"


def test_doc_label_falls_back_to_slug():
    assert doc_label("", "https://x/DocumentCenter/View/6376/Warrant-for-Special-Town-Meeting-Signed-Finalpdf") == \
        "Warrant for Special Town Meeting Signed Final"
    assert doc_label("", "https://x/DocumentCenter/View/6517") == "Document 6517"
    assert doc_label("here.", "https://x/DocumentCenter/View/6400/STM-Results") == "STM Results"
