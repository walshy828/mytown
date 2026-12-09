"""Topic evidence, aliases, the review queue, admin edits, and the meeting-summary hand-off to agents."""
from __future__ import annotations

import json
from datetime import date

import pytest
from test_ai import _seed, meeting_summary
from test_cards import BODY, card
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db, topics
from towndigest.ai import cards, handoff
from towndigest.ai.schemas import MeetingSummary
from towndigest.ai.summarize import build_meeting_prompt, input_hash, store_summary
from towndigest.config import load_town


def _town(conn):
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    db.sync_town(conn, town)
    return town


def _card_doc(conn, town, initiative_id="library-renovation-project", topic="Library renovation"):
    doc_id, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="ar:2025",
                                   url="https://x/ar2025", content_hash="c1", body=BODY, meta={"pages": 3})
    c = card()
    c["date"] = "2026-11-30"
    c["sections"][0]["initiatives"] = [{"topic": topic, "topic_id": initiative_id, "status": None,
                                        "note": "The library plans a renovation.",
                                        "source": {"page": 3, "quote": "Circulation reached 120,400 items", "read_from": "text"}}]
    cards.store_card(conn, town.slug, doc_id, 1, 1, 1, 3, cards.DocumentCard.model_validate(c),
                     source="test", provider=None, model=None, input_hash="x")
    conn.commit()
    return doc_id


def test_summary_items_become_evidence_and_topics(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        conn.commit()
        t = conn.execute("SELECT title, origin, first_seen FROM topics WHERE topic_id='fy28-budget-override'").fetchone()
        assert (t["title"], t["origin"], t["first_seen"]) == ("FY28 budget and override", "discovered", date(2026, 12, 2))
        m = conn.execute("SELECT * FROM topic_mentions WHERE meeting_id=%s", (mid,)).fetchall()
        assert len(m) == 1 and m[0]["category"] == "money" and m[0]["tax_level"] == "high" and m[0]["max_usd"] == 2610000
        assert m[0]["board"] == "Select Board" and m[0]["ref"] == f"mi:{mid}:0"

        # Re-storing replaces, never duplicates.
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        assert conn.execute("SELECT count(*) AS n FROM topic_mentions").fetchone()["n"] == 1


def test_card_ids_go_to_review_and_merge(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        conn.execute("INSERT INTO topics (town_slug, topic_id, title) VALUES (%s,'library-renovation','Library renovation')",
                     (town.slug,))
        doc_id = _card_doc(conn, town)
        assert not conn.execute("SELECT 1 FROM topics WHERE topic_id='library-renovation-project'").fetchone()
        assert topics.propose_unknown(conn, town.slug) == {"merge": 1}
        p = conn.execute("SELECT * FROM topic_proposals").fetchone()
        assert p["topic_id"] == "library-renovation-project" and p["target_id"] == "library-renovation"
        assert p["payload"]["mentions"] == 1

        out = topics.decide_proposal(conn, town.slug, p["id"], "merge")
        assert out["into"] == "library-renovation" and out["mentions_moved"] == 1
        assert conn.execute("SELECT status FROM topic_proposals").fetchone()["status"] == "approved"
        # Re-syncing the card keeps the alias: the evidence stays with the canonical topic.
        topics.sync_document(conn, town.slug, doc_id)
        assert conn.execute("SELECT topic_id, raw_topic_id FROM topic_mentions").fetchone() == \
            {"topic_id": "library-renovation", "raw_topic_id": "library-renovation-project"}
        assert topics.propose_unknown(conn, town.slug) == {}


def test_rejected_card_id_is_not_proposed_again(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        _card_doc(conn, town, "cemetery-expansion", "Cemetery expansion")
        assert topics.propose_unknown(conn, town.slug) == {"new_topic": 1}
        pid = conn.execute("SELECT id FROM topic_proposals").fetchone()["id"]
        topics.decide_proposal(conn, town.slug, pid, "reject")
        assert topics.propose_unknown(conn, town.slug) == {}


def test_merge_existing_topics_moves_history(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        conn.execute("INSERT INTO topics (town_slug, topic_id, title) VALUES (%s,'fy28-budget','FY28 budget')", (town.slug,))
        conn.execute("""INSERT INTO topic_events (town_slug, topic_id, event_date, entry)
                        VALUES (%s,'fy28-budget-override','2026-12-02','Guidance set')""", (town.slug,))
        conn.commit()
        topics.merge_topics(conn, town.slug, "fy28-budget-override", "fy28-budget")
        assert not conn.execute("SELECT 1 FROM topics WHERE topic_id='fy28-budget-override'").fetchone()
        assert conn.execute("SELECT topic_id FROM topic_events").fetchone()["topic_id"] == "fy28-budget"
        assert conn.execute("SELECT topic_id FROM topic_mentions").fetchone()["topic_id"] == "fy28-budget"
        # A new summary using the old id lands on the merged topic and doesn't recreate the old one.
        topics.sync_meeting(conn, town.slug, mid)
        conn.commit()
        assert not conn.execute("SELECT 1 FROM topics WHERE topic_id='fy28-budget-override'").fetchone()
        with pytest.raises(topics.TopicError):
            topics.merge_topics(conn, town.slug, "fy28-budget", "fy28-budget-override")   # resolves to itself


def test_admin_topic_boost_and_known_topics(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        today = date(2026, 12, 9)
        t = topics.create_topic(conn, town.slug, {"title": "Costco on Route 9", "brief": "The proposed Costco store.",
                                                  "search_terms": "Costco, wholesale club", "boost": 20,
                                                  "boost_reason": "Residents asking"}, today=today)
        assert t["topic_id"] == "costco-on-route-9" and t["origin"] == "admin" and t["status"] == "watching"
        assert t["search_terms"] == ["Costco", "wholesale club"] and t["boost_until"] == date(2027, 1, 8)
        with pytest.raises(topics.TopicError):
            topics.create_topic(conn, town.slug, {"title": "Costco on Route 9"})
        lines = topics.topic_lines(topics.known_topics(conn, town.slug))
        assert "- costco-on-route-9 (Costco on Route 9): The proposed Costco store. [look for: Costco, wholesale club]" in lines

        conn.execute("INSERT INTO topics (town_slug, topic_id, title) VALUES (%s,'other','Other')", (town.slug,))
        topics.update_topic(conn, town.slug, "other", {"featured": True})
        topics.update_topic(conn, town.slug, "costco-on-route-9", {"featured": True, "boost": 0})
        rows = {r["topic_id"]: r for r in conn.execute("SELECT topic_id, featured, boost, boost_until FROM topics")}
        assert rows["costco-on-route-9"]["featured"] and not rows["other"]["featured"]
        assert rows["costco-on-route-9"]["boost"] == 0 and rows["costco-on-route-9"]["boost_until"] is None

        topics.update_topic(conn, town.slug, "other", {"hidden": True})
        assert "other" not in topics.topic_lines(topics.known_topics(conn, town.slug))
        with pytest.raises(topics.TopicError):
            topics.update_topic(conn, town.slug, "other", {"boost": 99})


def test_summary_handoff_export_validate_import(settings, tmp_path):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug)
        out = tmp_path / "summaries"
        written = handoff.export_summaries(conn, town.slug, town.name, out, today=date(2026, 12, 5))
        assert [w["meeting_id"] for w in written] == [mid]
        text = (out / f"summary-in-{mid}.md").read_text()
        assert "KNOWN TOPICS" in text and "TRANSCRIPT (automatic captions)" in text

        good = out / f"summary-out-{mid}.json"
        good.write_text(json.dumps(meeting_summary()))
        problems, warnings = handoff.validate_file(good)
        assert problems == [] and warnings == []          # the shortfall is marked as an estimate

        bad = meeting_summary()
        bad["items"][0]["topic_id"] = "FY28 Budget"
        bad["items"][0]["amounts"][0]["is_estimate"] = False
        badf = out / "summary-out-999.json"
        (out / "summary-in-999.md").write_text(text)
        badf.write_text(json.dumps(bad))
        problems, warnings = handoff.validate_file(badf)
        assert any("kebab-case" in p for p in problems) and any("isn't printed" in w for w in warnings)

        res = handoff.import_summaries(conn, town.slug, [good])
        assert res == {"imported": [str(mid)], "rejected": []}
        row = conn.execute("SELECT source, input_hash FROM meeting_summaries WHERE meeting_id=%s", (mid,)).fetchone()
        assert row["source"] == "agent"
        assert conn.execute("SELECT count(*) AS n FROM topic_mentions WHERE meeting_id=%s", (mid,)).fetchone()["n"] == 1
        # Current now: not exported again unless asked.
        assert handoff.export_summaries(conn, town.slug, town.name, out, today=date(2026, 12, 5)) == []
        assert len(handoff.export_summaries(conn, town.slug, town.name, out, meeting_ids=[mid], redo=True)) == 1

        # Documents changed after export → rejected.
        db.upsert_document(conn, town.slug, source_id="agendacenter", kind="minutes", external_key="min:X",
                           url="https://m/X", content_hash="m1", body="Voted 5-0.", meeting_id=mid)
        conn.commit()
        assert handoff.import_summaries(conn, town.slug, [good])["rejected"]


def test_prompt_lists_admin_topics_first(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug)
        topics.create_topic(conn, town.slug, {"title": "Costco", "search_terms": ["Costco"]})
        prompt, _ = build_meeting_prompt(conn, mid, town.name, topics.known_topics(conn, town.slug))
        assert "KNOWN TOPICS: \n- costco (Costco) [look for: Costco]" in prompt
        assert input_hash([]) == input_hash([])


def test_suggest_does_not_match_different_years():
    ts = [{"topic_id": "fy28-town-budget", "title": "FY28 town budget and a likely override"},
          {"topic_id": "library-renovation", "title": "Library renovation"}]
    best, score = topics.suggest("fy17-town-budget", "Fiscal 2017 town budget (Article 8)", ts)
    assert score < topics.MERGE_SUGGEST_AT
    best, score = topics.suggest("library-renovation-project", "Library renovation project", ts)
    assert best == "library-renovation" and score >= topics.MERGE_SUGGEST_AT
