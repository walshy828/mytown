"""References to meeting-summary items follow their item when a meeting is re-summarized."""
from __future__ import annotations

from psycopg.types.json import Jsonb
from test_ai import _seed, meeting_summary
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db, item_refs
from towndigest.ai.schemas import MeetingSummary
from towndigest.ai.summarize import store_summary
from towndigest.config import load_town


def test_match_items_by_title_then_closest():
    old = [{"title": "FY28 budget guidance"}, {"title": "Library roof bids"}, {"title": "Minutes"}]
    new = [{"title": "Minutes"}, {"title": "FY28 Budget Guidance"}, {"title": "Library roof bid results"}]
    assert item_refs.match_items(old, new) == {0: 1, 1: 2, 2: 0}
    assert item_refs.match_items([{"title": "Costco site plan"}], [{"title": "Dog park"}]) == {0: None}
    # same title, different topic: not the same item
    assert item_refs.match_items([{"title": "Update", "topic_id": "a"}], [{"title": "Updates", "topic_id": "b"}]) == {0: None}


def test_resummary_moves_refs_everywhere(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = load_town(ROOT / "towns" / "southborough-ma.yaml")
        db.sync_town(conn, town)
        mid = _seed(conn, town.slug)
        s = meeting_summary()
        s["items"].append({**s["items"][0], "title": "Library roof bids", "topic_id": "library-roof", "topic": "Library roof"})
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(s), source="test", provider="fake", model=None,
                      input_hash="h")
        tid = "fy28-budget-override"
        conn.execute("UPDATE topics SET data=%s WHERE topic_id=%s", (Jsonb({
            "roadmap": {"stages": [{"label": "Guidance", "items": [f"mi:{mid}:0", f"mi:{mid}:1"]}]},
            "key_numbers": [{"label": "Gap", "value": 2610000, "source": {"kind": "meeting", "meeting_id": mid, "item": 0}}],
            "sources": [{"cites": [{"meeting": mid, "item": 1}]}]}), tid))
        conn.execute("""INSERT INTO curations (town_slug, topic_id, target_kind, target_key, action, author)
                        VALUES (%s,%s,'mention',%s,'hide','e@x')""", (town.slug, tid, f"mi:{mid}:0"))
        conn.commit()

        # re-summary: a new first item, the budget item now second, the library item gone
        s2 = meeting_summary()
        s2["items"].insert(0, {**s2["items"][0], "title": "Call to order", "topic_id": "", "topic": ""})
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(s2), source="test", provider="fake", model=None,
                      input_hash="h2")
        data = conn.execute("SELECT data FROM topics WHERE topic_id=%s", (tid,)).fetchone()["data"]
        assert data["roadmap"]["stages"][0]["items"] == [f"mi:{mid}:1"]           # moved; the gone item dropped
        assert data["key_numbers"][0]["source"]["item"] == 1
        assert data["sources"][0]["cites"][0]["item"] is None                       # still links to the meeting
        assert conn.execute("SELECT target_key FROM curations").fetchone()["target_key"] == f"mi:{mid}:1"


def test_resummary_moves_refs_when_the_meeting_id_is_the_last_key(settings):  # noqa: F811
    """jsonb prints {"item": 0, "meeting": 38} with the meeting last, so no comma follows it."""
    with db.connect(settings.database_url) as conn:
        town = load_town(ROOT / "towns" / "southborough-ma.yaml")
        db.sync_town(conn, town)
        mid = _seed(conn, town.slug)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()), source="test",
                      provider="fake", model=None, input_hash="h")
        tid = "fy28-budget-override"
        conn.execute("UPDATE topics SET data=%s WHERE topic_id=%s",
                     (Jsonb({"sources": [{"cites": [{"meeting": mid, "item": 0}]}]}), tid))
        assert item_refs.remap(conn, town.slug, mid, {0: 2})["moved"] == 1
        data = conn.execute("SELECT data FROM topics WHERE topic_id=%s", (tid,)).fetchone()["data"]
        assert data["sources"][0]["cites"][0]["item"] == 2
