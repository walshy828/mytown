"""What's behind the record (ai_freshness view) and when the nightly alert goes out."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from test_ai import _seed, meeting_summary
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db, freshness
from towndigest.ai.schemas import MeetingSummary
from towndigest.ai.summarize import store_summary
from towndigest.config import load_town

NOW = datetime(2026, 12, 21, 12, tzinfo=timezone.utc)


def _row(kind="dossier", rank=3, since_days=10, next_date=None):
    return {"kind": kind, "key": "x", "title": "X", "href": "/topics/x", "written_at": None, "behind": 2,
            "since": NOW - timedelta(days=since_days), "detail": "2 new meeting items", "rank": rank, "next_date": next_date}


def test_urgent_is_five_or_decision_soon_and_a_week_behind():
    assert [r["why"] for r in freshness.urgent([_row()], now=NOW)] == ["in the Five (#3)"]
    assert freshness.urgent([_row(since_days=3)], now=NOW) == []                       # not a week yet
    assert freshness.urgent([_row(rank=30)], now=NOW) == []                            # not in the Five
    assert len(freshness.urgent([_row(rank=30, next_date="2026-12-24")], now=NOW)) == 1  # decision this week
    assert freshness.urgent([_row(kind="summary")], now=NOW) == []                     # meetings: the nightly run's job


def test_view_counts_material_evidence_and_alert_repeats_only_on_change(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        mid = _seed(conn, town.slug)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        tid = "fy28-budget-override"
        conn.execute("UPDATE topic_mentions SET created_at = now() - interval '10 days' WHERE topic_id=%s", (tid,))
        conn.execute("""UPDATE topics SET dossier_at = now() - interval '20 days',
                          data = %s WHERE topic_id=%s""",
                     (Jsonb({"roadmap": {"written_at": (datetime.now(timezone.utc) - timedelta(days=1)).isoformat(), "stages": []}}), tid))
        conn.execute("""INSERT INTO topic_score_history (town_slug, day, topic_id, rank, score, base_score, raw)
                        VALUES (%s, %s, %s, 1, 90, 90, 1)""", (town.slug, date.today(), tid))
        conn.commit()
        rows = {(r["kind"], r["key"]): r for r in freshness.ledger(conn, town.slug)}
        assert rows[("dossier", tid)]["detail"] == "1 new meeting item" and rows[("dossier", tid)]["rank"] == 1
        assert ("roadmap", tid) not in rows                  # written after the evidence
        assert ("story", tid) not in rows                    # never written: not "behind"

        first = freshness.alert(settings, town, conn)
        assert first == {"urgent": 1, "sent": True}
        assert freshness.alert(settings, town, conn)["sent"] is False     # same list: no repeat


def test_queue_cooldown_allowance_and_tonight_export(settings, tmp_path):  # noqa: F811
    from towndigest.ai import topic_passes

    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        mid = _seed(conn, town.slug)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        tid = "fy28-budget-override"
        conn.execute("""INSERT INTO topic_score_history (town_slug, day, topic_id, rank, score, base_score, raw)
                        VALUES (%s, %s, %s, 1, 90, 90, 1)""", (town.slug, date.today(), tid))
        conn.execute("UPDATE topics SET dossier_at = now() - interval '1 day' WHERE topic_id=%s", (tid,))
        conn.execute("UPDATE topic_mentions SET created_at = now() WHERE topic_id=%s", (tid,))
        conn.commit()
        q = freshness.queue(conn, town.slug)
        assert [(x["topic_id"], x["layers"], x["cooling"]) for x in q] == [(tid, ["dossier"], True)]   # a week, the Five too

        conn.execute("UPDATE topics SET dossier_at = now() - interval '8 days' WHERE topic_id=%s", (tid,))
        conn.commit()
        freshness.set_allowance(conn, town.slug, daily_tokens=10)          # smaller than one topic: still goes
        t = freshness.tonight(conn, town.slug)
        assert [x["topic_id"] for x in t["topics"]] == [tid] and t["tokens"] > 10
        assert freshness.tonight_topics(conn, town.slug, "dossier") == [tid]
        assert freshness.tonight_topics(conn, town.slug, "story") == []
        out = topic_passes.export_dossiers(conn, town.slug, tmp_path, topic_ids=freshness.tonight_topics(conn, town.slug, "dossier"))
        assert [w["topic_id"] for w in out] == [tid]
