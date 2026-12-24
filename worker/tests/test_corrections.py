"""Corrections to the AI's reading of a source, applied everywhere it is used (design §15, build step 6)."""
from __future__ import annotations

import pytest
from test_ai import _seed, meeting_summary
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_topics_db import _card_doc, _town

from towndigest import corrections, db
from towndigest.ai import topic_passes
from towndigest.ai.schemas import MeetingSummary
from towndigest.ai.summarize import store_summary

TID = "fy28-budget-override"
PACKET = "--- page 1 ---\nFY28 levy outlook\nProjected levy shortfall: $2,850,000\n"


def _meeting(conn, summary=None):
    town = _town(conn)
    mid = _seed(conn, town.slug)
    _store(conn, town, mid, summary)
    doc, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="packet:1",
                                url="https://x/p", content_hash="p1", body=PACKET, title="Packet")
    conn.commit()
    return town, mid, doc


def _store(conn, town, mid, summary=None):
    store_summary(conn, mid, town.slug, MeetingSummary.model_validate(summary or meeting_summary()),
                  source="test", provider="fake", model=None, input_hash="h")
    conn.commit()


def _summary(conn, mid):
    return conn.execute("SELECT summary, summary_ai FROM meeting_summaries WHERE meeting_id=%s", (mid,)).fetchone()


def test_figure_correction_reaches_every_reader_and_outlives_a_resummary(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, mid, doc = _meeting(conn)
        base = {"meeting_id": mid, "item_idx": 0, "wrong": "$2.61M", "right": "$2,850,000",
                "cite": f"doc {doc} p 1", "reason": "The packet prints the shortfall as $2.85M"}
        with pytest.raises(ValueError, match="say why"):
            corrections.save(conn, town.slug, {**base, "reason": ""}, author="ed@x.org")
        with pytest.raises(ValueError, match="isn't in this item"):
            corrections.save(conn, town.slug, {**base, "wrong": "$9.9M"}, author="ed@x.org")
        with pytest.raises(ValueError, match="2900000 isn't printed"):
            corrections.save(conn, town.slug, {**base, "right": "$2,900,000"}, author="ed@x.org")
        with pytest.raises(ValueError, match="not this meeting's own summary"):
            corrections.save(conn, town.slug, {**base, "cite": f"meeting {mid}"}, author="ed@x.org")
        out = corrections.save(conn, town.slug, base, author="ed@x.org")

        row = _summary(conn, mid)
        it = row["summary"]["items"][0]
        assert it["amounts"][0]["amount_usd"] == 2850000 and row["summary_ai"]["items"][0]["amounts"][0]["amount_usd"] == 2610000
        assert it["editor_corrections"][0]["right"] == "$2,850,000"
        # The topic writer's evidence and the mention's max figure use the corrected figure.
        [e] = topic_passes.evidence(conn, town.slug, TID)
        assert e["amounts"][0]["amount_usd"] == 2850000 and e["editor_corrections"]
        assert conn.execute("SELECT max_usd FROM topic_mentions WHERE meeting_id=%s", (mid,)).fetchone()["max_usd"] == 2850000

        # The AI summarizes the meeting again: the correction is applied to the new text.
        _store(conn, town, mid, meeting_summary(headline="Board weighs a $2.61M gap"))
        row = _summary(conn, mid)
        assert row["summary"]["items"][0]["amounts"][0]["amount_usd"] == 2850000
        assert row["summary_ai"]["headline"] == "Board weighs a $2.61M gap"
        assert row["summary"]["headline"] == "Board weighs a $2,850,000 gap"

        # Undo: back to the AI's version, nothing kept aside.
        corrections.revoke(conn, town.slug, out["id"], by="ed@x.org")
        row = _summary(conn, mid)
        assert row["summary_ai"] is None and row["summary"]["items"][0]["amounts"][0]["amount_usd"] == 2610000


def test_text_correction_needs_review_when_the_item_changes(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, mid, doc = _meeting(conn)
        corrections.save(conn, town.slug, {"meeting_id": mid, "item_idx": 0, "wrong": "Budget B", "right": "a level-funded budget",
                                           "cite": f"doc {doc} p 1", "reason": "Budget B is the packet's name for it"},
                         author="ed@x.org")
        assert "a level-funded budget" in _summary(conn, mid)["summary"]["items"][0]["summary"]
        other = meeting_summary()
        other["items"][0]["title"] = "Fire station roof repairs"
        _store(conn, town, mid, other)
        [c] = corrections.needs_review(conn, town.slug)
        assert "Fire station roof repairs" in c["review_note"]
        assert "Budget B" in _summary(conn, mid)["summary"]["items"][0]["summary"]   # not applied blindly


def _dues(*whats):
    return {**meeting_summary(), "deadlines": [{"date": "2027-01-05", "what": w, "body": "Select Board"} for w in whats]}


def test_deadline_correction_follows_its_text_and_undoes(settings):  # noqa: F811
    due, other = "Select Board discusses a charge for a subcommittee", "Budget books are due to the Advisory Committee"
    with db.connect(settings.database_url) as conn:
        town, mid, doc = _meeting(conn, _dues(other, due))
        base = {"meeting_id": mid, "deadline_idx": 1, "wrong": "discusses", "right": "may discuss",
                "cite": f"doc {doc} p 1", "reason": "Only suggested"}
        for bad, why in (({"deadline_idx": 2}, "no deadline 3"), ({"item_idx": 0}, "not both"), ({"wrong": "votes"}, "isn't in this deadline"),
                         ({"correction_action": "remove"}, "only a meeting summary item"),
                         ({"right": "weighs $9,900,000"}, "isn't printed"), ({"cite": f"meeting {mid}"}, "not this meeting's own summary")):
            with pytest.raises(ValueError, match=why):
                corrections.save(conn, town.slug, {**base, **bad}, author="ed@x.org")
        out = corrections.save(conn, town.slug, base, author="ed@x.org")
        whats = lambda: [d["what"] for d in _summary(conn, mid)["summary"]["deadlines"]]  # noqa: E731
        fixed = "Select Board may discuss a charge for a subcommittee"
        assert whats() == [other, fixed] and _summary(conn, mid)["summary_ai"]["deadlines"][1]["what"] == due
        assert _summary(conn, mid)["summary"]["deadlines"][1]["editor_corrections"][0]["id"] == out["id"]

        _store(conn, town, mid, _dues(due, other))      # a re-summary puts it first: found by its text
        assert whats() == [fixed, other]
        _store(conn, town, mid, _dues(other))           # gone: flagged, nothing else is touched
        assert whats() == [other]
        [c] = corrections.needs_review(conn, town.slug)
        assert "no deadline says" in c["review_note"]
        _store(conn, town, mid, _dues(other, due))
        assert corrections.needs_review(conn, town.slug) == [] and whats() == [other, fixed]
        corrections.revoke(conn, town.slug, out["id"], by="ed@x.org")
        assert whats() == [other, due] and _summary(conn, mid)["summary_ai"] is None


def test_no_date_clears_a_guessed_date_only(settings):  # noqa: F811
    s = meeting_summary()
    s["items"][0]["decision"].update(decide_by="2027-01-05", next_step="Back on 2027-01-05, perhaps")
    with db.connect(settings.database_url) as conn:
        town, mid, doc = _meeting(conn, s)
        out = corrections.save(conn, town.slug, {"meeting_id": mid, "item_idx": 0, "wrong": "2027-01-05", "right": "no date",
                                                 "cite": f"doc {doc} p 1", "reason": "Only suggested"}, author="ed@x.org")
        d = _summary(conn, mid)["summary"]["items"][0]["decision"]
        assert d["decide_by"] is None and d["next_step"] == "Back on 2027-01-05, perhaps"
        corrections.revoke(conn, town.slug, out["id"], by="ed@x.org")
        assert _summary(conn, mid)["summary"]["items"][0]["decision"]["decide_by"] == "2027-01-05"


def test_remove_item_drops_it_everywhere_and_undo_restores(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, mid, _ = _meeting(conn)
        with pytest.raises(ValueError, match="say why"):
            corrections.save(conn, town.slug, {"meeting_id": mid, "item_idx": 0, "correction_action": "remove"}, author="ed@x.org")
        out = corrections.save(conn, town.slug, {"meeting_id": mid, "item_idx": 0, "correction_action": "remove",
                                                 "reason": "This was the previous meeting's item"}, author="ed@x.org")
        assert _summary(conn, mid)["summary"]["items"][0]["editor_removed"]["reason"] == "This was the previous meeting's item"
        m = conn.execute("SELECT status, found_by FROM topic_mentions WHERE ref=%s", (f"mi:{mid}:0",)).fetchone()
        assert (m["status"], m["found_by"]) == ("rejected", "human")
        assert topic_passes.evidence(conn, town.slug, TID) == []
        _store(conn, town, mid)    # a re-summary keeps it removed
        assert conn.execute("SELECT status FROM topic_mentions WHERE ref=%s", (f"mi:{mid}:0",)).fetchone()["status"] == "rejected"

        corrections.revoke(conn, town.slug, out["id"], by="ed@x.org")
        assert "editor_removed" not in _summary(conn, mid)["summary"]["items"][0]
        m = conn.execute("SELECT status, found_by FROM topic_mentions WHERE ref=%s", (f"mi:{mid}:0",)).fetchone()
        assert (m["status"], m["found_by"]) == ("accepted", "summary")


def test_card_correction_is_scoped_to_the_page(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        doc = _card_doc(conn, town)
        with pytest.raises(ValueError, match="isn't in this card"):   # the Library section is on page 3, not 2
            corrections.save(conn, town.slug, {"document_id": doc, "page": 2, "wrong": "Lent books.",
                                               "right": "Lent 120,400 items.", "cite": f"doc {doc} p 3", "reason": "x"},
                             author="ed@x.org")
        with pytest.raises(ValueError, match="only a meeting summary item"):
            corrections.save(conn, town.slug, {"document_id": doc, "page": 3, "correction_action": "remove", "reason": "x"},
                             author="ed@x.org")
        corrections.save(conn, town.slug, {"document_id": doc, "page": 3, "wrong": "Lent books.", "right": "Lent 120,400 items.",
                                           "cite": f"doc {doc} p 3", "reason": "Say how many"}, author="ed@x.org")
        c = conn.execute("SELECT card, card_ai FROM document_cards WHERE document_id=%s", (doc,)).fetchone()
        assert c["card"]["sections"][0]["summary"] == "Lent 120,400 items." and c["card_ai"]["sections"][0]["summary"] == "Lent books."
        assert c["card"]["editor_corrections"][0]["page"] == 3
