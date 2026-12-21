"""Partial topic refresh (ai/latest.py): The latest + next step between full rewrites, and when the queue picks it."""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from test_ai import _seed, meeting_summary
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db, freshness, work
from towndigest.ai import latest
from towndigest.ai.schemas import MeetingSummary
from towndigest.ai.summarize import store_summary
from towndigest.config import load_town

TID = "fy28-budget-override"


def test_partial_pass_queue_export_validate_import(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        mid = _seed(conn, town.slug)
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        old = (datetime.now(timezone.utc) - timedelta(days=12)).isoformat()
        story = {"latest": [{"date": "2026-11-01", "body": "Select Board", "text": "Earlier.", "items": []}],
                 "drivers": [], "issues": [], "stances": [], "shifts": [], "chapters": [], "by": "ai", "written_at": old}
        conn.execute("UPDATE topics SET dossier_at = now() - interval '12 days', data = %s WHERE topic_id=%s",
                     (Jsonb({"story": story}), TID))
        conn.commit()

        # page 12 days old, only a new meeting item since: the partial pass, not a full rewrite
        q = {x["topic_id"]: x for x in freshness.queue(conn, town.slug)}
        assert q[TID]["layers"] == ["latest"] and q[TID]["tokens"] == freshness.EST_LATEST

        out = tmp_path / "latest"
        assert [w["topic_id"] for w in latest.export_latest(conn, town.slug, out)] == [TID]
        recs = json.loads((out / "latest-manifest.json").read_text())[TID]["records"]
        ref = next(r for r in recs if r.startswith("mi:"))
        rec = recs[ref]
        good = {"topic_id": TID, "latest": [
                    {"date": rec["date"], "body": "Select Board", "text": "Departments prepare two budgets.", "items": [ref]},
                    {"date": rec["date"], "body": "Select Board", "text": "The board set the process.", "items": [ref]}],
                "next": {"date": rec.get("decide_by"), "what": "Budget vote", "body": "Select Board", "items": [ref]}}
        f = out / f"latest-out-{TID}.json"
        f.write_text(json.dumps({**good, "next": {**good["next"], "date": "2031-01-01"}}))
        assert any("not printed" in p for p in work.validate(f)[0])
        f.write_text(json.dumps(good))
        assert work.validate(f)[0] == []
        res = work.import_files(conn, town.slug, [f])
        assert res["latest"]["imported"] == [TID]
        data = conn.execute("SELECT data FROM topics WHERE topic_id=%s", (TID,)).fetchone()["data"]
        assert data["story"]["latest"][0]["text"] == "Departments prepare two budgets."
        assert data["story"]["latest_at"] and data["story"]["written_at"] == old      # the rest of the story stays
        assert data["next_deadline"]["what"] == "Budget vote"
        # nothing newer than the partial pass now: not due again
        assert TID not in {x["topic_id"] for x in freshness.queue(conn, town.slug) if x["layers"] == ["latest"]}
        assert latest.topics_for_latest(conn, town.slug) == []

        # a page over FULL_EVERY_DAYS old gets the full rewrite instead
        conn.execute("UPDATE topics SET dossier_at = now() - interval '40 days', data = jsonb_set(data, '{story,latest_at}', %s) "
                     "WHERE topic_id=%s", (Jsonb(old), TID))
        conn.commit()
        assert "dossier" in {x["topic_id"]: x for x in freshness.queue(conn, town.slug)}[TID]["layers"]
