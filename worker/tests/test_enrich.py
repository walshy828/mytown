"""Server-mode enrichment runs (summaries -> match -> judge -> rank) and the score history."""
from __future__ import annotations

import json
from datetime import date, datetime, timedelta

from test_ai import FakeProvider, _seed, meeting_summary
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_topics_db import PAGES, _town

from towndigest import db, enrich, topics
from towndigest.ai.providers import Result
from towndigest.ai.schemas import MeetingSummary


class JudgeFake(FakeProvider):
    """Summaries as FakeProvider; for judging, 'about' every candidate with a quote taken from its passage."""

    def generate(self, system, prompt, schema, *, max_output_tokens=16000):
        if schema is not enrich.Verdicts:
            return super().generate(system, prompt, schema, max_output_tokens=max_output_tokens)
        task = json.loads(prompt)
        self.calls.append(("Verdicts", task["topic"]["topic_id"]))
        v = [{"candidate_id": c["candidate_id"], "verdict": "about", "confidence": "high",
              "quote": c["passage"].strip()[:60], "note": "A hearing on it."} for c in task["candidates"]]
        return Result(enrich.Verdicts.model_validate({"verdicts": v}), "fake", "fake-1", {})


class Dec9(datetime):
    """The clock run_enrich reads, stopped at noon on Dec 9, 2026."""

    @classmethod
    def now(cls, tz=None):
        return datetime(2026, 12, 9, 12, tzinfo=tz)


def test_enrich_run_all_steps(settings, monkeypatch):  # noqa: F811
    monkeypatch.setattr(enrich, "datetime", Dec9)   # the seeded meeting is Dec 2; summaries look back 21 days
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        _seed(conn, town.slug)
        topics.create_topic(conn, town.slug, {"title": "Costco", "topic_id": "costco", "search_terms": ["Costco"],
                                              "exclude_terms": ["gift card"]})
        db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="pb:1",
                           url="https://x/pb1", content_hash="p1", body=PAGES, meta={})
        conn.commit()
    fake = JudgeFake()
    out = enrich.run_enrich(settings, town, steps=["summaries", "match", "judge", "rank"], trigger="test", provider=fake)
    assert out["status"] == "ok", out["errors"]
    c = out["counts"]
    assert c["summaries"] == 1 and c["new_matches"] == 1 and c["evidence_added"] == 1 and c["topics_ranked"] >= 2
    with db.connect(settings.database_url) as conn:
        r = conn.execute("SELECT trigger, status, sources, progress FROM runs WHERE id=%s", (out["run_id"],)).fetchone()
        assert r["trigger"] == "enrich" and r["sources"] == ["summaries", "match", "judge", "rank"]
        assert [s["status"] for s in r["progress"]["sources"]] == ["ok", "ok", "ok", "ok"]
        assert conn.execute("SELECT count(*) AS n FROM topic_mentions WHERE source='sweep'").fetchone()["n"] == 1
        assert conn.execute("SELECT count(*) AS n FROM topic_score_history").fetchone()["n"] >= 2


def test_enrich_refuses_a_second_run(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        conn.execute("INSERT INTO runs (town_slug, trigger, sources, status) VALUES (%s, 'enrich', '{rank}', 'running')",
                     (town.slug,))
        conn.commit()
    try:
        enrich.run_enrich(settings, town, steps=["rank"])
        raise AssertionError("expected EnrichRunning")
    except enrich.EnrichRunning:
        pass


def test_snapshot_new_to_five(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _seed(conn, town.slug, topic=False)
        for i in range(5):
            topics.create_topic(conn, town.slug, {"title": f"T{i}", "topic_id": f"t-{i}"})
        today = date.today()
        first = enrich.snapshot(conn, town.slug, day=today - timedelta(days=8))
        assert first["previous"] is None and first["new_to_five"] == []
        from towndigest.ai.summarize import store_summary
        topics.create_topic(conn, town.slug, {"title": "FY28 budget and override", "topic_id": "fy28-budget-override"})
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        conn.commit()
        snap = enrich.snapshot(conn, town.slug, day=today)
        assert snap["five"][0]["topic_id"] == "fy28-budget-override"
        assert snap["new_to_five"] == ["fy28-budget-override"] and len(snap["left_five"]) == 1
        assert enrich.snapshot(conn, town.slug, day=today)["new_to_five"] == ["fy28-budget-override"]  # same-day redo
        b = enrich.backfill(conn, town.slug, 3)
        assert b["days"] == 3
        # As of 3 days ago the meeting (2026-12-02) may or may not have happened; history never counts later evidence.
        rows = conn.execute("SELECT count(DISTINCT day) AS n FROM topic_score_history").fetchone()["n"]
        assert rows == 5


def test_the_freshness_step_works_out_the_refresh_plan_and_alerts_once(settings, monkeypatch):  # noqa: F811
    from towndigest import notify, refresh_plan
    sent = []
    monkeypatch.setattr(notify, "send", lambda *a, **k: sent.append(k["title"]))
    row = {"id": "golf", "title": "Golf", "state": "due", "why": ["Not checked for 6 months"]}
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        conn.commit()
        assert refresh_plan.alert(settings, town, conn, [row]) is True
        assert refresh_plan.alert(settings, town, conn, [row]) is False                       # still waiting: said once
        assert refresh_plan.alert(settings, town, conn, [{**row, "state": "ok"}]) is False    # done
        assert refresh_plan.alert(settings, town, conn, [row]) is True                        # due again
    assert len(sent) == 2 and "1 hand-kept page due" in sent[0]
    out = enrich.run_enrich(settings, town, steps=["freshness"], trigger="test")
    assert out["status"] == "ok" and "refresh_due" in out["counts"], out["errors"]
    with db.connect(settings.database_url) as conn:
        assert "entries" in conn.execute("SELECT value FROM app_settings WHERE town_slug=%s AND key='refresh_plan'", (town.slug,)).fetchone()["value"]
