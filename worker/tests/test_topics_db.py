"""Topic evidence, aliases, the review queue, admin edits, and the meeting-summary hand-off to agents."""
from __future__ import annotations

import json
from datetime import date

import pytest
from test_ai import _seed, meeting_summary, weekly_digest
from test_cards import BODY, card
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db, topics
from towndigest.ai import cards, handoff
from towndigest.ai.digest import apply_topic_updates
from towndigest.ai.schemas import MeetingSummary, WeeklyDigest
from towndigest.ai.summarize import build_meeting_prompt, input_hash, store_summary
from towndigest.config import load_town
from towndigest.enrich import run_enrich


TODAY = date(2026, 12, 24)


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


def test_summary_items_become_evidence_not_topics(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug, topic=False)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        conn.commit()
        assert not conn.execute("SELECT 1 FROM topics").fetchone()      # one item is not a topic
        # The id is still offered to the model for summaries, but not where only real topics will do (previews).
        assert [t["topic_id"] for t in topics.known_topics(conn, town.slug, held=True)] == ["fy28-budget-override"]
        assert topics.known_topics(conn, town.slug) == []
        m = conn.execute("SELECT * FROM topic_mentions WHERE meeting_id=%s", (mid,)).fetchall()
        assert len(m) == 1 and m[0]["category"] == "money" and m[0]["tax_level"] == "high" and m[0]["max_usd"] == 2610000
        assert m[0]["board"] == "Select Board" and m[0]["ref"] == f"mi:{mid}:0"

        # Re-storing replaces, never duplicates.
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        assert conn.execute("SELECT count(*) AS n FROM topic_mentions").fetchone()["n"] == 1


def test_resummary_keeps_evidence_dates_unless_it_changed(settings):  # noqa: F811
    """A re-summary that says the same thing (even renumbered) is not new evidence; a changed item is."""
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        conn.execute("UPDATE topic_mentions SET created_at = now() - interval '30 days' WHERE meeting_id=%s", (mid,))
        first = conn.execute("SELECT created_at FROM topic_mentions WHERE meeting_id=%s", (mid,)).fetchone()["created_at"]

        s = meeting_summary()      # same item, now second after a new untagged one
        s["items"].insert(0, {**s["items"][0], "title": "Minutes", "topic_id": "", "topic": ""})
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(s),
                      source="test", provider="fake", model=None, input_hash="h2")
        m = conn.execute("SELECT ref, created_at FROM topic_mentions WHERE meeting_id=%s", (mid,)).fetchall()
        assert [(r["ref"], r["created_at"]) for r in m] == [(f"mi:{mid}:1", first)]

        s["items"][1]["amounts"][0]["amount_usd"] = 3100000     # a new figure: that is new evidence
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(s),
                      source="test", provider="fake", model=None, input_hash="h3")
        assert conn.execute("SELECT created_at FROM topic_mentions WHERE meeting_id=%s", (mid,)).fetchone()["created_at"] > first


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
        assert topics.propose_unknown(conn, town.slug) == {"held": 1}     # a document alone doesn't make a topic
        _items(conn, town.slug, "cemetery-expansion", [("Select Board", date(2026, 10, 6)), ("Advisory Committee", date(2026, 11, 10))])
        assert topics.propose_unknown(conn, town.slug, today=TODAY) == {"new_topic": 1}
        pid = conn.execute("SELECT id FROM topic_proposals").fetchone()["id"]
        topics.decide_proposal(conn, town.slug, pid, "reject")
        assert topics.propose_unknown(conn, town.slug, today=TODAY) == {}


def _items(conn, slug, topic_id, meetings, decision="discussed"):
    """Meeting items about one matter: [(board, date), ...]."""
    for board, day in meetings:
        b = conn.execute("""INSERT INTO boards (town_slug, slug, name) VALUES (%s,%s,%s)
                            ON CONFLICT (town_slug, slug) DO UPDATE SET name=EXCLUDED.name RETURNING id""",
                         (slug, topics.slugify(board), board)).fetchone()["id"]
        mid = conn.execute("""INSERT INTO meetings (town_slug, board_id, meeting_date, title) VALUES (%s,%s,%s,%s) RETURNING id""",
                           (slug, b, day, board)).fetchone()["id"]
        s = meeting_summary()
        s["items"][0] |= {"topic_id": topic_id, "topic": topic_id.replace("-", " ").capitalize(), "title": f"{board} takes it up", "amounts": []}
        s["items"][0]["decision"] |= {"status": decision, "decide_by": None, "next_step": None}
        store_summary(conn, mid, slug, MeetingSummary.model_validate(s), source="test", provider="fake", model=None, input_hash="h")
    conn.commit()


def test_a_matter_that_keeps_coming_back_is_recommended_not_created(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        _items(conn, town.slug, "subdivision-rules", [("Planning Board", date(2026, 9, 28))])
        _items(conn, town.slug, "planning-board-general", [("Planning Board", date(2026, m, 14)) for m in (9, 10, 11, 12)])
        assert topics.propose_unknown(conn, town.slug, today=TODAY) == {"held": 2}
        _items(conn, town.slug, "subdivision-rules", [("Planning Board", date(2026, 10, 19)), ("Planning Board", date(2026, 11, 16))])
        assert topics.propose_unknown(conn, town.slug, today=TODAY) == {"new_topic": 1, "held": 1}
        assert not conn.execute("SELECT 1 FROM topics").fetchone()
        p = conn.execute("SELECT * FROM topic_proposals").fetchone()
        assert (p["title"], p["proposed_by"]) == ("Subdivision rules", "rule:meeting-items")
        assert p["payload"]["why"] == "3 meetings, 1 board, over 49 days" and p["payload"]["meetings"] == 3
        topics.decide_proposal(conn, town.slug, p["id"], "create")
        t = conn.execute("SELECT origin, first_seen FROM topics WHERE topic_id='subdivision-rules'").fetchone()
        assert (t["origin"], t["first_seen"]) == ("discovered", date(2026, 9, 28))


def test_digest_updates_topics_but_never_makes_one(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug, topic=False)
        digest = WeeklyDigest.model_validate(weekly_digest(mid))
        apply_topic_updates(conn, town.slug, "2026-W49", digest)
        assert not conn.execute("SELECT 1 FROM topics").fetchone() and not conn.execute("SELECT 1 FROM topic_events").fetchone()


def _it(meeting, day, board="Planning Board", **kw):
    return {"meeting_id": meeting, "date": day, "board": board, "title": "Rules", "summary": "", "decision": "discussed",
            "decide_by": None, "next_step": None, "max_usd": None, **kw}


def test_recommend_rule():
    d, r = date, lambda *i: topics.recommend(list(i), TODAY)
    assert r(_it(1, d(2026, 12, 1))) is None
    assert r(_it(1, d(2026, 12, 1)), _it(2, d(2026, 12, 9), "Select Board")) is None                 # a week apart
    assert r(_it(1, d(2026, 11, 1)), _it(2, d(2026, 12, 9), "Select Board")) == "2 meetings, 2 boards, over 38 days"
    assert r(_it(1, d(2026, 11, 1)), _it(1, d(2026, 11, 1), "Select Board")) is None                 # one joint meeting
    assert r(_it(1, d(2026, 11, 1)), _it(2, d(2026, 12, 9))) is None                                 # one board, twice
    assert r(_it(1, d(2025, 10, 1)), _it(2, d(2026, 12, 9), "Select Board")) is None                 # over a year apart
    same = [_it(i, d(2026, 7 + i, 1)) for i in range(1, 5)]
    assert r(*same) == "4 meetings, 1 board, over 92 days"
    assert r(*[{**i, "title": "Hearing continued without testimony"} for i in same]) is None
    # Cannabis delivery: two boards, five weeks apart, but voted with nothing left to do.
    board = _it(1, d(2026, 11, 7), "Board of Health")
    assert r(board, _it(2, d(2026, 12, 11), "Select Board", decision="voted")) is None
    assert r(board, _it(2, d(2026, 12, 11), "Select Board", decision="voted", next_step="Rules due in March"))
    quiet = [_it(1, d(2026, 3, 1)), _it(2, d(2026, 5, 1), "Select Board")]
    assert r(*quiet) is None
    assert r(quiet[0], {**quiet[1], "decision": "deferred"})                                         # quiet, but still due
    assert r(_it(1, d(2026, 12, 1), max_usd=2e6)) == "Early: $2,000,000 is involved"
    assert r(_it(1, d(2026, 12, 1), title="Bylaw for the spring warrant", decision="scheduled")).startswith("Early: a warrant")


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


def test_move_mentions_survives_resync(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        topics.create_topic(conn, town.slug, {"topic_id": "0-main-street", "title": "0 Main Street (12 homes)",
                                              "parent_topic_id": "fy28-budget-override"})
        ref = conn.execute("SELECT ref FROM topic_mentions").fetchone()["ref"]
        with pytest.raises(topics.TopicError):   # wrong source topic: nothing moves
            topics.move_mentions(conn, town.slug, [ref], "0-main-street", from_topic="no-such-topic")
        assert topics.move_mentions(conn, town.slug, [ref], "0-main-street") == {"moved": 1, "to": "0-main-street"}
        topics.sync_meeting(conn, town.slug, mid)   # the summary still says the old topic id
        conn.commit()
        assert conn.execute("SELECT topic_id, found_by FROM topic_mentions").fetchall() == \
            [{"topic_id": "0-main-street", "found_by": "human"}]
        item = "SELECT summary->'items'->0->>'topic_id' AS t FROM meeting_summaries WHERE meeting_id=%s"
        assert conn.execute(item, (mid,)).fetchone()["t"] == "0-main-street"      # the topic page reads it here
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h2")   # a re-summary keeps the move
        assert conn.execute(item, (mid,)).fetchone()["t"] == "0-main-street"


def test_watched_topic_leaves_the_list_but_still_counts(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        topics.create_topic(conn, town.slug, {"topic_id": "bus-routes", "title": "Bus routes", "brief": "Kept."})
        _items(conn, town.slug, "bus-routes", [("Select Board", date(2026, 10, 6))])
        topics.watch_topic(conn, town.slug, "bus-routes")
        assert topics.known_topics(conn, town.slug) == []
        assert [(t["topic_id"], t["title"]) for t in topics.known_topics(conn, town.slug, held=True)] == [("bus-routes", "Bus routes")]
        topics.create_topic(conn, town.slug, {"topic_id": "bus-routes-general", "title": "Bus routes"})   # looks the same
        assert topics.propose_unknown(conn, town.slug, today=TODAY) == {"held": 1}      # not a merge with itself
        _items(conn, town.slug, "bus-routes", [("Planning Board", date(2026, 11, 10))])
        assert topics.propose_unknown(conn, town.slug, today=TODAY) == {"new_topic": 1}
        pid = conn.execute("SELECT id FROM topic_proposals").fetchone()["id"]
        topics.decide_proposal(conn, town.slug, pid, "create")
        t = conn.execute("SELECT hidden, status, brief, data FROM topics WHERE topic_id='bus-routes'").fetchone()
        assert (t["hidden"], t["status"], t["brief"], t["data"]) == (False, "open", "Kept.", {})
        topics.watch_topic(conn, town.slug, "bus-routes")
        topics.update_topic(conn, town.slug, "bus-routes", {"hidden": False})
        assert not conn.execute("SELECT 1 FROM topics WHERE data ? 'watch'").fetchone()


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
        # not named in this meeting's text: listed by id and title, first among the others
        assert "Other topics (id and title only; reuse the id if the text is about one of them):\n- costco (Costco)" in prompt
        # named: the brief and terms come along
        topics.create_topic(conn, town.slug, {"title": "Budget talks", "brief": "Talks about budgets.",
                                              "search_terms": ["budgets"]})
        prompt, _ = build_meeting_prompt(conn, mid, town.name, topics.known_topics(conn, town.slug))
        assert "- budget-talks (Budget talks): Talks about budgets. [look for: budgets]" in prompt.split("Other topics")[0]
        assert input_hash([]) == input_hash([])


def test_suggest_does_not_match_different_years():
    ts = [{"topic_id": "fy28-town-budget", "title": "FY28 town budget and a likely override"},
          {"topic_id": "library-renovation", "title": "Library renovation"}]
    best, score = topics.suggest("fy17-town-budget", "Fiscal 2017 town budget (Article 8)", ts)
    assert score < topics.MERGE_SUGGEST_AT
    best, score = topics.suggest("library-renovation-project", "Library renovation project", ts)
    assert best == "library-renovation" and score >= topics.MERGE_SUGGEST_AT


# ---------------- phase 2: passages, sweeps, reconcile, dossiers ----------------

from towndigest import sweep  # noqa: E402
from towndigest.ai import topic_passes  # noqa: E402

PAGES = ("--- page 1 ---\nPlanning Board hearing on the Costco site plan at 21 Coslin Drive. Traffic study reviewed; "
         "the applicant estimates 1,200 trips per day.\n--- page 2 ---\nThe board also discussed the library roof.\n"
         "--- page 3 ---\nOther business: Costco gift card raffle for the PTO.\n")


def test_chunks_split_pages_and_long_text():
    parts = sweep.chunks_of(PAGES)
    assert [p for p, _, _ in parts] == [1, 2, 3]
    long = "\n\n".join(f"[0:{i:02d}:00] " + "word " * 120 for i in range(40))
    parts = sweep.chunks_of(long)
    assert len(parts) > 5 and all(len(t) <= sweep.CHUNK_CHARS * 1.3 for _, _, t in parts)
    assert parts[0][1] == "0:00:00"


def _costco(conn, town):
    topics.create_topic(conn, town.slug, {"title": "Costco", "topic_id": "costco", "brief": "The proposed Costco store.",
                                          "search_terms": ["Costco", "Coslin Drive"], "exclude_terms": ["gift card"]})
    doc_id, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="pb:1",
                                   url="https://x/pb1", content_hash="p1", body=PAGES, meta={})
    conn.commit()
    return doc_id


def test_match_judge_import(settings, tmp_path):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        doc_id = _costco(conn, town)
        assert sweep.chunk_documents(conn, town.slug) == {"documents": 1, "chunks": 3, "document_ids": [doc_id]}
        assert sweep.chunk_documents(conn, town.slug)["documents"] == 0          # unchanged text isn't redone
        res = sweep.match_topics(conn, town.slug)
        assert res["new_candidates"] == 1                                         # page 3 is excluded (gift card)
        assert sweep.match_topics(conn, town.slug)["new_candidates"] == 0

        files = sweep.export_judge(conn, town.slug, tmp_path)
        task = json.loads(open(files[0]).read())
        cid = task["candidates"][0]["candidate_id"]
        assert task["topic"]["brief"] == "The proposed Costco store." and "page 1" in task["candidates"][0]["source"]
        out = tmp_path / "judge-out-001.json"
        out.write_text(json.dumps({"verdicts": [{"candidate_id": cid, "verdict": "about", "confidence": "high",
                                                 "quote": "Planning Board hearing on the Costco site plan",
                                                 "note": "The Planning Board held a hearing on the site plan."}]}))
        assert sweep.validate_judge(out) == []
        bad = json.loads(out.read_text())
        bad["verdicts"][0]["quote"] = "The Select Board approved Costco"
        (tmp_path / "judge-out-002.json").write_text(json.dumps(bad))
        (tmp_path / "judge-in-002.json").write_text(json.dumps(task))
        assert any("not in the passage" in p for p in sweep.validate_judge(tmp_path / "judge-out-002.json"))

        res = sweep.import_judge(conn, town.slug, [out])
        assert res == {"verdicts": {"about": 1}, "rejected": []}
        m = conn.execute("SELECT * FROM topic_mentions WHERE source='sweep'").fetchone()
        assert (m["topic_id"], m["document_id"], m["page"], m["status"]) == ("costco", doc_id, 1, "accepted")

        # The text changes: passages are rebuilt, the evidence stays; nothing new to judge for an already-relevant document.
        conn.execute("UPDATE documents SET body=body || %s WHERE id=%s", ("--- page 4 ---\nCostco parking count.\n", doc_id))
        conn.commit()
        out2 = sweep.index_new(conn, town.slug)
        assert out2["documents"] == 1 and out2["match"]["new_candidates"] == 0
        assert conn.execute("SELECT count(*) AS n FROM topic_mentions WHERE source='sweep'").fetchone()["n"] == 1


def test_index_new_leaves_documents_unindexed_when_matching_fails(settings, monkeypatch):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        doc_id = _costco(conn, town)
        monkeypatch.setattr(sweep, "match_topics", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")))
        with pytest.raises(RuntimeError):
            sweep.index_new(conn, town.slug)
        monkeypatch.undo()
        assert topics.status(conn, town.slug)["documents_not_chunked"] == 1
        out = sweep.index_new(conn, town.slug)
        assert out["documents"] == 1
        assert out["match"]["by_topic"] == {"costco": 1}
        assert conn.execute("SELECT count(*) AS n FROM topic_candidates WHERE document_id=%s", (doc_id,)).fetchone()["n"] == 1


def test_match_step_for_one_topic_still_matches_the_others(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        _costco(conn, town)
        topics.create_topic(conn, town.slug, {"title": "Water tank", "topic_id": "tank", "search_terms": ["Atwood tank"]})
        conn.execute("UPDATE topics SET swept_at=now()")     # both already searched once
        conn.commit()
    run_enrich(settings, town, steps=["match"], trigger="cli", topic_ids=["tank"])
    with db.connect(settings.database_url) as conn:
        assert conn.execute("SELECT count(*) AS n FROM topic_candidates WHERE topic_id='costco'").fetchone()["n"] == 1


def test_status_ignores_documents_that_are_never_indexed(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        db.upsert_document(conn, town.slug, source_id="school", kind="school_post", external_key="post:1",
                           url="https://x/p1", content_hash="s1", body=PAGES, meta={})
        db.upsert_document(conn, town.slug, source_id="youtube", kind="transcript", external_key="yt:1",
                           url="https://x/y1", content_hash="y1", body=PAGES, meta={"superseded_by": 1})
        conn.commit()
        assert topics.status(conn, town.slug)["documents_not_chunked"] == 0


def test_sweep_skips_meetings_already_tagged(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        topics.update_topic(conn, town.slug, "fy28-budget-override", {"search_terms": ["budgets"]})
        sweep.chunk_documents(conn, town.slug)
        assert sweep.match_topics(conn, town.slug)["new_candidates"] == 0       # the transcript's meeting already counts


def test_reconcile_roundtrip(settings, tmp_path):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        conn.execute("INSERT INTO topics (town_slug, topic_id, title) VALUES (%s,'library-building','Library building')",
                     (town.slug,))
        _card_doc(conn, town, "library-roof", "Library roof")
        _items(conn, town.slug, "library-roof", [("Select Board", date(2026, 10, 6)), ("Library Trustees", date(2026, 11, 10))])
        topics.propose_unknown(conn, town.slug, today=TODAY)
        [f] = topic_passes.export_reconcile(conn, town.slug, tmp_path)
        task = json.loads(open(f).read())
        pid = task["proposals"][0]["proposal_id"]
        assert task["proposals"][0]["evidence"][0]["quote"] and any(t["topic_id"] == "library-building" for t in task["known_topics"])
        bad = {"recommendations": [{"proposal_id": pid, "action": "merge", "into": "nope", "reason": "x"}]}
        assert topic_passes.check_reconcile(task, bad)
        good = {"recommendations": [{"proposal_id": pid, "action": "merge", "into": "library-building", "title": None,
                                     "brief": None, "search_terms": [], "reason": "Same building."}]}
        assert topic_passes.check_reconcile(task, good) == []
        topic_passes.import_reconcile(conn, town.slug, task, good, model="test")
        p = conn.execute("SELECT status, payload FROM topic_proposals WHERE id=%s", (pid,)).fetchone()
        assert p["status"] == "pending" and p["payload"]["model"]["into"] == "library-building"   # a person still decides


def test_dossier_roundtrip(settings, tmp_path):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        conn.commit()
        [w] = topic_passes.export_dossiers(conn, town.slug, tmp_path)
        assert w["topic_id"] == "fy28-budget-override"
        src = (tmp_path / "dossier-in-fy28-budget-override.md").read_text()
        assert "Projected levy shortfall" in src and "CURRENT TIMELINE" in src
        page = {"topic_id": "fy28-budget-override", "title": "Ignored", "status": "open",
                "what_it_is": "The town's next budget.", "why_it_matters": "Tax bills may rise.",
                "who_decides": "Town Meeting", "next_deadline": {"date": "2027-01-05", "what": "Budget vote", "body": "Select Board"},
                "key_numbers": [{"label": "Projected levy shortfall", "value": 2610000, "unit": "usd", "as_of": "2026-12", "is_estimate": True, "role": "gap"}],
                "timeline": [{"date": "2026-12-02", "body": "Select Board", "entry": "Asked for two budgets.", "meeting_id": mid}],
                "open_questions": [], "risks": ["Override may fail"], "opportunities": [],
                "sources": [{"field": "what_it_is", "index": None, "text": "The town's next budget.", "evidence": ["E1"]},
                            {"field": "why_it_matters", "index": None, "text": "Tax bills may rise.", "evidence": ["E1"]},
                            {"field": "risks", "index": 0, "text": "Override may fail", "evidence": ["E1"]}]}
        out = tmp_path / "dossier-out-fy28-budget-override.json"
        out.write_text(json.dumps({**page, "key_numbers": [{**page["key_numbers"][0], "value": 9999999}]}))
        assert any("not printed" in p for p in topic_passes.validate_dossier(out))
        out.write_text(json.dumps({**page, "timeline": [{**page["timeline"][0], "meeting_id": 424242}]}))
        assert any("not in the evidence" in p for p in topic_passes.validate_dossier(out))
        out.write_text(json.dumps(page))
        assert topic_passes.validate_dossier(out) == []
        assert topic_passes.import_dossiers(conn, town.slug, [out]) == {"imported": ["fy28-budget-override"], "rejected": []}
        t = conn.execute("SELECT title, data, dossier_at FROM topics WHERE topic_id='fy28-budget-override'").fetchone()
        assert t["title"] == "FY28 budget and override" and t["data"]["who_decides"] == "Town Meeting" and t["dossier_at"]
        assert topic_passes.topics_needing_dossier(conn, town.slug) == []        # nothing new since


def test_areas_load_propose_confirm_and_delete(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        for tid in ("town-budget", "school-budget", "neary", "elementary", "loose"):
            conn.execute("INSERT INTO topics (town_slug, topic_id, title) VALUES (%s,%s,%s)", (town.slug, tid, tid))
        data = {"areas": [
            {"id": "budget", "title": "Budgets", "topics": ["town-budget", {"id": "school-budget", "also": ["schools"]}]},
            {"id": "schools", "title": "Schools", "topics": ["elementary", {"id": "neary", "parent": "elementary"}, "gone"]},
        ]}
        out = topics.load_areas(conn, town.slug, data)
        assert out["areas_added"] == 2 and out["proposed"] == 4 and out["unknown_topics"] == ["gone"]
        row = lambda tid: conn.execute("SELECT * FROM topics WHERE topic_id=%s", (tid,)).fetchone()  # noqa: E731
        assert (row("school-budget")["area_id"], row("school-budget")["also_area_ids"]) == ("budget", ["schools"])
        assert row("neary")["parent_topic_id"] == "elementary" and row("neary")["grouping_by"] == "proposed"

        # Saving other fields (the form also sends the unchanged parent) doesn't confirm a proposed grouping.
        topics.update_topic(conn, town.slug, "neary", {"title": "Neary School", "parent_topic_id": "elementary"})
        assert row("neary")["grouping_by"] == "proposed"
        # An edit by hand is kept when the file is loaded again; a title edited in admin too.
        topics.update_topic(conn, town.slug, "town-budget", {"area_id": "schools", "also_area_ids": "budget, schools"})
        assert row("town-budget")["grouping_by"] == "human" and row("town-budget")["also_area_ids"] == ["budget"]
        topics.save_area(conn, town.slug, {"area_id": "budget", "title": "Budgets and taxes"})
        out = topics.load_areas(conn, town.slug, data)
        assert out["kept_human"] == 1 and row("town-budget")["area_id"] == "schools"
        assert conn.execute("SELECT title FROM topic_areas WHERE area_id='budget'").fetchone()["title"] == "Budgets and taxes"
        with pytest.raises(topics.TopicError):
            topics.update_topic(conn, town.slug, "loose", {"area_id": "nowhere"})

        assert topics.confirm_grouping(conn, town.slug, area_id="schools") == {"confirmed": 2}   # elementary, neary
        assert topics.save_area(conn, town.slug, {"title": "Public works"}) == {"area_id": "public-works"}

        out = topics.delete_area(conn, town.slug, "schools", move_to="public-works")
        assert out["moved"] == 3 and row("neary")["area_id"] == "public-works"
        assert row("school-budget")["also_area_ids"] == []


TERMS_PAGES = ("--- page 1 ---\nPayment in lieu of taxes: the PILOT agreement with the college was renewed.\n"
               "--- page 2 ---\nThe library will pilot a new lending program this spring.\n"
               "--- page 3 ---\nEncompass prevention coalition met on youth vaping.\n"
               "--- page 4 ---\nEncompass Health opened a rehabilitation hospital on Route 9.\n")


def test_term_rules_case_and_context(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        topics.create_topic(conn, town.slug, {"title": "PILOT payments", "topic_id": "pilot-payments",
                                              "search_terms": ["pilot"]})
        topics.create_topic(conn, town.slug, {"title": "Substance misuse prevention", "topic_id": "prevention",
                                              "search_terms": ["Encompass"]})
        db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="t:1",
                           url="https://x/t1", content_hash="t1", body=TERMS_PAGES, meta={})
        conn.commit()
        sweep.chunk_documents(conn, town.slug)
        assert sweep.match_topics(conn, town.slug)["by_topic"] == {"pilot-payments": 2, "prevention": 2}

        # tightened terms: only the matching passages stay in the queue
        topics.update_topic(conn, town.slug, "pilot-payments", {"search_terms": ['"PILOT"']})
        topics.update_topic(conn, town.slug, "prevention", {"search_terms": ["Encompass + prevention | coalition"]})
        res = sweep.match_topics(conn, town.slug)
        assert res["dropped_pending"] == {"pilot-payments": 1, "prevention": 1}
        pages = {(r["topic_id"], r["page"]) for r in conn.execute(
            "SELECT k.topic_id, c.page FROM topic_candidates k JOIN doc_chunks c ON c.id=k.chunk_id")}
        assert pages == {("pilot-payments", 1), ("prevention", 3)}
        conn.execute("DELETE FROM topic_candidates")
        sweep.match_topics(conn, town.slug)
        terms = {r["topic_id"]: r["terms"] for r in conn.execute("SELECT topic_id, terms FROM topic_candidates")}
        assert terms == {"pilot-payments": ['"PILOT"'], "prevention": ["Encompass + prevention | coalition"]}


def test_term_report_flags_noisy_terms(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        doc_id = _costco(conn, town)
        sweep.chunk_documents(conn, town.slug)
        for i in range(9):   # judged history: 7 of 9 "not" for Coslin Drive
            chunk = conn.execute("""INSERT INTO doc_chunks (town_slug, document_id, seq, page, text)
                                    VALUES (%s,%s,%s,1,'Coslin Drive') RETURNING id""",
                                 (town.slug, doc_id, 100 + i)).fetchone()["id"]
            conn.execute("""INSERT INTO topic_candidates (town_slug, topic_id, chunk_id, document_id, terms, status)
                            VALUES (%s,'costco',%s,%s,%s,%s)""",
                         (town.slug, chunk, doc_id, ["Coslin Drive"], "not" if i < 7 else "about"))
        rep = {r["term"]: r for r in sweep.term_report(conn, town.slug)}
        assert rep["Coslin Drive"]["noisy"] and rep["Coslin Drive"]["not_share"] == 0.78
        assert not rep["Costco"]["noisy"]


def test_reindexing_the_same_text_keeps_verdicts(settings, monkeypatch):  # noqa: F811
    """Passages cut a new way: judged and waiting candidates move along, and nothing is matched or judged again."""
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        topics.create_topic(conn, town.slug, {"title": "Costco", "topic_id": "costco", "search_terms": ["Costco"]})
        body = "--- page 1 ---\n" + "\n".join(f"Costco line {i}" + " " * 300 + f"note {i}" for i in range(13)) + (
            "\n--- page 2 ---\nThe board also discussed Costco on the second page.\n")
        doc_id, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="pb:9",
                                       url="https://x/pb9", content_hash="p9", body=body, meta={})
        conn.commit()
        with monkeypatch.context() as m:                    # the old way: padding left in, so page 1 is several passages
            m.setattr(sweep, "compact_text", lambda t: t)
            sweep.index_new(conn, town.slug)
        conn.execute("UPDATE doc_chunk_state SET version=1")
        old = conn.execute("SELECT k.id, c.page FROM topic_candidates k JOIN doc_chunks c ON c.id=k.chunk_id ORDER BY k.id").fetchall()
        p1, p2 = [k["id"] for k in old if k["page"] == 1], [k["id"] for k in old if k["page"] == 2]
        assert len(p1) == 2 and len(p2) == 1
        conn.execute("UPDATE topic_candidates SET status='not' WHERE id=%s", (p1[0],))
        conn.execute("UPDATE topic_candidates SET status='about', judged_by='model:x' WHERE id=%s", (p1[1],))
        conn.commit()

        out = sweep.index_new(conn, town.slug)
        assert out["reindexed"] == 1 and out["chunks"] == 2 and out["match"]["new_candidates"] == 0
        got = conn.execute("SELECT k.id, c.page, k.status, k.judged_by FROM topic_candidates k "
                           "JOIN doc_chunks c ON c.id=k.chunk_id ORDER BY c.page").fetchall()
        assert [(g["id"], g["page"], g["status"], g["judged_by"]) for g in got] == [
            (p1[1], 1, "about", "model:x"), (p2[0], 2, "pending", None)]
        assert sweep.index_new(conn, town.slug)["documents"] == 0

        conn.execute("UPDATE documents SET body = body || ' More on Costco.' WHERE id=%s", (doc_id,))   # new text: judged afresh
        assert "reindexed" not in sweep.index_new(conn, town.slug)


def test_exact_copies_are_indexed_once(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        topics.create_topic(conn, town.slug, {"title": "Costco", "topic_id": "costco", "search_terms": ["Costco"]})
        body = "--- page 1 ---\nThe Costco traffic study was reviewed. " + "It covers the Route 9 ramps in detail. " * 8
        def add(key, text=body, meeting=None):
            return db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key=key,
                                      url=f"https://x/{key}", content_hash=key, body=text, meta={}, meeting_id=meeting)[0]
        first, copy, other = add("a"), add("b"), add("c", body + " And more.")
        out = sweep.index_new(conn, town.slug)
        assert out["copies"] == 1
        have = lambda: {r["document_id"] for r in conn.execute("SELECT document_id FROM doc_chunks")}  # noqa: E731
        assert have() == {first, other}
        assert conn.execute("SELECT meta->>'copy_of' c FROM documents WHERE id=%s", (copy,)).fetchone()["c"] == str(first)
        assert sweep.index_new(conn, town.slug) == {"documents": 0, "chunks": 0, "match": {"new_candidates": 0}}

        # a verdict on a copy indexed before this rule moves to the one kept
        conn.execute("UPDATE documents SET meta = meta - 'copy_of' WHERE id=%s", (copy,))
        chunk = conn.execute("INSERT INTO doc_chunks (town_slug, document_id, seq, page, text) VALUES (%s,%s,0,1,%s) RETURNING id",
                             (town.slug, copy, body)).fetchone()["id"]
        conn.execute("DELETE FROM topic_candidates WHERE document_id=%s", (first,))
        conn.execute("""INSERT INTO topic_candidates (town_slug, topic_id, chunk_id, document_id, terms, status)
                        VALUES (%s,'costco',%s,%s,'{Costco}','not')""", (town.slug, chunk, copy))
        assert sweep.mark_copies(conn, town.slug) == 1
        assert [tuple(r.values()) for r in conn.execute("SELECT document_id, status FROM topic_candidates WHERE status='not'")] == [(first, "not")]

        # its text changes: it is its own document again
        conn.execute("UPDATE documents SET body = body || ' Revised.' WHERE id=%s", (copy,))
        sweep.mark_copies(conn, town.slug)
        sweep.index_new(conn, town.slug)
        assert have() == {first, copy, other}
