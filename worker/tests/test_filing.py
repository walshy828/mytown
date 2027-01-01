"""Routine business, sleeping topics, the wording match and the weekly filing check (docs/topic-promotion-design.md)."""
from __future__ import annotations

from datetime import date, timedelta

import pytest
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_topics_db import _town

from towndigest import db, filing, rank, related, topics
from towndigest.ai.providers import Result

TODAY = date.today()


def _item(conn, slug, title, topic_id, days_ago, *, summary="", board="select-board", decision="discussed", next_step=None, decide_by=None):
    """One summarized meeting with one item; returns the meeting id."""
    b = conn.execute("SELECT id FROM boards WHERE town_slug=%s AND slug=%s", (slug, board)).fetchone()["id"]
    day = TODAY - timedelta(days=days_ago)
    mid = db.upsert_meeting(conn, slug, b, day, title=None, status="held", flags=[], video_urls=[], source_refs={"t": title})
    row = conn.execute("SELECT summary FROM meeting_summaries WHERE meeting_id=%s", (mid,)).fetchone()
    items = (row["summary"]["items"] if row else []) + [{
        "title": title, "topic": title, "topic_id": topic_id, "summary": summary or title, "category": "attention", "amounts": [],
        "decision": {"status": decision, "next_step": next_step, "decide_by": decide_by}}]
    from psycopg.types.json import Jsonb
    conn.execute("""INSERT INTO meeting_summaries (meeting_id, town_slug, summary, input_hash, source, provider, prompt_version) VALUES (%s,%s,%s,'h','test','fake','1')
                    ON CONFLICT (meeting_id) DO UPDATE SET summary=EXCLUDED.summary""", (mid, slug, Jsonb({"items": items})))
    topics.sync_meeting(conn, slug, mid)
    conn.commit()
    return mid


def _asleep(conn):
    return {r["topic_id"] for r in conn.execute("SELECT topic_id FROM topic_rest WHERE asleep").fetchall()}


class Files:
    """Answers the filing check from {title: (verdict, id, name, confidence)}; everything else stays."""
    name, model = "fake", "fake-1"
    matters: list = []

    def __init__(self, answers=None, terms=None):
        self.answers, self.terms, self.prompts = answers or {}, terms or {}, []

    def generate(self, system, prompt, schema, *, max_output_tokens=0, thinking="default"):
        import json
        self.prompts.append(prompt)
        rows = [json.loads(x) for x in prompt.splitlines() if x.startswith("{")]
        if schema is filing.TermsOut:
            return Result(schema.model_validate({"topics": [{"topic_id": r["topic_id"], "terms": self.terms.get(r["topic_id"], [])} for r in rows]}), "fake", "fake-1", {})
        if schema is filing.MattersOut:
            return Result(schema.model_validate({"matters": self.matters}), "fake", "fake-1", {})
        out = []
        for r in rows:
            v, i, n, c = self.answers.get(r["title"], ("stay", "", "", "high"))
            out.append({"n": r["n"], "verdict": v, "id": i, "name": n, "confidence": c, "reason": "It names it."})
        return Result(schema.model_validate({"items": out}), "fake", "fake-1", {})


def test_a_topic_sleeps_and_wakes(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        s = _town(conn).slug
        for t in ("old", "dated", "child", "parent", "boosted"):
            topics.create_topic(conn, s, {"title": t, "topic_id": t,})
        topics.update_topic(conn, s, "child", {"parent_topic_id": "parent"})
        topics.update_topic(conn, s, "boosted", {"boost": 10, "boost_reason": "x"})
        for t in ("old", "parent", "boosted"):
            _item(conn, s, f"About {t}", t, 95)
        _item(conn, s, "About dated", "dated", 96, decide_by=str(TODAY + timedelta(days=30)))
        _item(conn, s, "About child", "child", 5)
        assert _asleep(conn) == {"old"}
        rows = rank.topic_scores(conn, s)
        _item(conn, s, "Old is back", "old", 1)
        assert _asleep(conn) == set()
        assert rows[-1]["topic_id"] == "old"


def test_routine_business_is_a_place_to_file_not_a_topic(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        s = _town(conn).slug
        topics.create_topic(conn, s, {"title": "Select Board business", "topic_id": "select-board-general"})
        topics.make_routine(conn, s, "select-board-general", "select-board")
        assert topics.known_topics(conn, s) == []
        known = topics.known_topics(conn, s, held=True)
        assert [t["topic_id"] for t in known] == ["select-board-general"]
        assert "Routine business" in topics.topic_lines(known)
        for d in (70, 40, 10):
            _item(conn, s, f"Licenses {d}", "select-board-general", d)
        topics.propose_unknown(conn, s)
        assert not conn.execute("SELECT 1 FROM topic_proposals").fetchone()
        assert topics.update_topic(conn, s, "select-board-general", {"hidden": False})["routine_board"] is None


def test_wording_points_at_another_topic(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        s = _town(conn).slug
        for t, title in (("fay-park", "Fay Memorial Park splash pad"), ("cpa", "Community preservation projects"), ("wells", "Water wells")):
            topics.create_topic(conn, s, {"title": title, "topic_id": t})
        for d in (60, 50, 40):
            _item(conn, s, "Fay Memorial Park splash pad design", "fay-park", d, summary="The splash pad at Fay Memorial Park.")
            _item(conn, s, "Preservation grant list", "cpa", d + 1, summary="The yearly list of grants.")
            _item(conn, s, "Well testing results", "wells", d + 2, summary="Water quality in the wells.")
        _item(conn, s, "Splash pad at Fay Memorial Park wins a grant", "cpa", 5, summary="The state pays half of the splash pad.")
        assert related.build(conn, s)["elsewhere"] == 1
        r = conn.execute("SELECT topic_id FROM topic_related WHERE place=1 AND title LIKE 'Splash%%'").fetchone()
        assert r["topic_id"] == "fay-park"
        assert [i["title"] for i in filing.due_items(conn, s)[0]] == ["Splash pad at Fay Memorial Park wins a grant"]   # no broad topic needed


def test_filing_check_suggests_moves_and_counts_matters(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        s = _town(conn).slug
        for t in ("capital-plan", "fay-park", "schools"):
            topics.create_topic(conn, s, {"title": t, "topic_id": t, "search_terms": ["x"]})
        topics.update_topic(conn, s, "capital-plan", {"broad": True})
        park = _item(conn, s, "Park money", "capital-plan", 9)
        _item(conn, s, "Radio list", "capital-plan", 8)
        _item(conn, s, "Office move raised", "capital-plan", 80, board="select-board")
        _item(conn, s, "Office move rent", "capital-plan", 50, board="planning-board")
        _item(conn, s, "Office move again", "capital-plan", 20, board="planning-board")
        ai = Files({"Park money": ("topic", "fay-park", "", "high"), "Radio list": ("topic", "made-up", "", "high"),
                    **{f"Office move {w}": ("matter", "office-move", "Office move", "high") for w in ("raised", "rent", "again")}})
        out = filing.run(conn, s, ai)
        assert out["items"]["checked"] == 5 and out["items"]["topic"] == 1 and out["items"]["matter"] == 3 and not out["errors"]
        assert filing.due_items(conn, s)[0] == []            # each item is read once
        # nothing moved by itself
        assert conn.execute("SELECT topic_id FROM topic_mentions WHERE meeting_id=%s", (park,)).fetchone()["topic_id"] == "capital-plan"
        sug = conn.execute("SELECT * FROM topic_suggestions WHERE kind='move'").fetchall()
        assert [x["topic_id"] for x in sug] == ["fay-park"]
        assert filing.decide(conn, s, sug[0]["id"], "approve")["moved"] == 1
        assert conn.execute("SELECT topic_id FROM topic_mentions WHERE meeting_id=%s", (park,)).fetchone()["topic_id"] == "fay-park"
        with pytest.raises(topics.TopicError):
            filing.decide(conn, s, sug[0]["id"], "approve")
        # the matter came back at two boards: recommended, and making it a topic takes its items along
        p = conn.execute("SELECT * FROM topic_proposals WHERE topic_id='office-move' AND status='pending'").fetchone()
        assert p["title"] == "Office move"
        topics.decide_proposal(conn, s, p["id"], "create")
        assert conn.execute("SELECT count(*) AS n FROM topic_mentions WHERE topic_id='office-move'").fetchone()["n"] == 3


def test_matters_inside_a_broad_topic_are_found_together(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        s = _town(conn).slug
        topics.create_topic(conn, s, {"title": "Housing", "topic_id": "housing", "search_terms": ["x"]})
        topics.update_topic(conn, s, "housing", {"broad": True})
        for title, d, b in (("55-plus draft", 60, "planning-board"), ("55-plus at the ZBA", 40, "select-board"), ("55-plus wording", 20, "planning-board"), ("Trust report", 10, "select-board")):
            _item(conn, s, title, "housing", d, board=b)
        ai = Files()
        ai.matters = [{"id": "55-plus-bylaw", "name": "55-plus bylaw", "items": [1, 2, 3, 99]}, {"id": "trust-report", "name": "Trust report", "items": [4]}]
        out = filing.run(conn, s, ai)
        assert out["matters"]["matters"] == 1
        p = conn.execute("SELECT * FROM topic_proposals WHERE status='pending'").fetchall()
        assert [x["topic_id"] for x in p] == ["55-plus-bylaw"] and len(p[0]["payload"]["items"]) == 3


def test_a_dismissed_move_is_not_suggested_again(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        s = _town(conn).slug
        for t in ("capital-plan", "fay-park"):
            topics.create_topic(conn, s, {"title": t, "topic_id": t, "search_terms": ["x"]})
        topics.update_topic(conn, s, "capital-plan", {"broad": True})
        _item(conn, s, "Park money", "capital-plan", 9)
        ai = Files({"Park money": ("topic", "fay-park", "", "high")})
        filing.run(conn, s, ai)
        filing.decide(conn, s, conn.execute("SELECT id FROM topic_suggestions").fetchone()["id"], "dismiss")
        assert filing.run(conn, s, ai)["moves"] == 0


def test_search_terms_are_tried_before_they_are_offered(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        s = _town(conn).slug
        topics.create_topic(conn, s, {"title": "Costco", "topic_id": "costco"})
        _item(conn, s, "Costco traffic", "costco", 5)
        from towndigest import sweep
        db.upsert_document(conn, s, source_id="town_docs", kind="town_doc", external_key="d1", url="https://x/1", content_hash="p1",
                           body="The Costco site plan on Turnpike Road was reviewed. " * 5, meta={})
        sweep.chunk_documents(conn, s)
        filing.run(conn, s, Files(terms={"costco": ["Costco", "Unknown Phrase"]}))
        r = conn.execute("SELECT * FROM topic_suggestions WHERE kind='terms'").fetchone()
        assert [t["term"] for t in r["payload"]["terms"]] == ["Costco"]
        filing.decide(conn, s, r["id"], "approve", terms="Costco, Dell site")
        t = conn.execute("SELECT search_terms, swept_at FROM topics WHERE topic_id='costco'").fetchone()
        assert t["search_terms"] == ["Costco", "Dell site"] and t["swept_at"] is None


def test_closing_and_reopening_are_suggested(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        s = _town(conn).slug
        for t in ("voted", "more-to-do", "fresh"):
            topics.create_topic(conn, s, {"title": t, "topic_id": t})
        _item(conn, s, "Voted it", "voted", 40, decision="voted")
        _item(conn, s, "Voted a step", "more-to-do", 40, decision="voted", next_step="Town Meeting")
        _item(conn, s, "Voted lately", "fresh", 10, decision="voted")
        assert filing.suggest_rest(conn, s) == {"close": ["voted"], "reopen": []}
        filing.decide(conn, s, conn.execute("SELECT id FROM topic_suggestions").fetchone()["id"], "dismiss")
        assert filing.suggest_rest(conn, s)["close"] == []       # not asked again until it meets again
        topics.update_topic(conn, s, "voted", {"status": "closed"})
        conn.execute("UPDATE topics SET closed_on=%s WHERE topic_id='voted'", (TODAY - timedelta(days=30),))
        topics.update_topic(conn, s, "voted", {"status": "closed", "title": "Voted"})     # saving the form keeps the day
        _item(conn, s, "Voted matter reconsidered", "voted", 3)
        assert filing.suggest_rest(conn, s)["reopen"] == ["voted"]
        filing.decide(conn, s, conn.execute("SELECT id FROM topic_suggestions WHERE status='pending'").fetchone()["id"], "approve")
        t = conn.execute("SELECT status, closed_on FROM topics WHERE topic_id='voted'").fetchone()
        assert t["status"] == "open" and t["closed_on"] is None
