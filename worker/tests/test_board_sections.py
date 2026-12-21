"""Board charters and profiles in the database: loaded from the files, human sections win, profiles come due."""
from __future__ import annotations

from datetime import date

import yaml
from test_ai import _seed, meeting_summary
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import board_profiles as bp
from towndigest import db, freshness
from towndigest.ai.schemas import MeetingSummary
from towndigest.ai.summarize import store_summary
from towndigest.config import load_town


def _towns(tmp_path, profile_by="agent"):
    d = tmp_path / "towns" / "southborough-ma" / "boards"
    d.mkdir(parents=True)
    (d / "select-board.yaml").write_text(yaml.safe_dump({
        "slug": "select-board", "name": "Select Board", "area": "government", "roster_names": [], "meeting_boards": ["select-board"],
        "charter": {"by": "human", "kind": "standing", "powers": "decides", "basis": "mgl", "cites": []},
        "profile": {"by": profile_by, "as_of": "2026-11-01", "summary": "Runs the town.", "focus": [], "pattern": "Decides.",
                    "outcomes": []}}))
    return tmp_path / "towns"


def test_sections_load_human_wins_and_profiles_come_due(settings, tmp_path):  # noqa: F811
    towns = _towns(tmp_path)
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        assert bp.load_files(conn, towns, town.slug) == {"loaded": 1, "kept": 0}     # the human charter stays in the file
        b = bp.load_all(towns, town.slug)[0]
        assert bp.current(conn, town.slug, b, "charter")["by"] == "human"
        assert bp.current(conn, town.slug, b, "profile")["summary"] == "Runs the town."
        assert bp.due(conn, town.slug, b, "charter") is False and bp.due(conn, town.slug, b, "profile") is False

        bp.store_section(conn, town.slug, "select-board", "profile",
                         {"summary": "Newer.", "focus": [], "pattern": "Decides.", "outcomes": []}, as_of="2026-11-01")
        assert bp.current(conn, town.slug, b, "profile")["summary"] == "Newer."
        assert bp.load_files(conn, towns, town.slug)["kept"] == 1                    # the database copy is as new

        # three summarized Select Board meetings after the profile: due, and on the ledger
        for day in (date(2026, 12, 2), date(2026, 12, 9), date(2026, 12, 16)):
            mid = _seed(conn, town.slug) if day.day == 2 else db.upsert_meeting(
                conn, town.slug, conn.execute("SELECT id FROM boards WHERE slug='select-board'").fetchone()["id"], day,
                title=None, status="held", flags=[], video_urls=[], source_refs={})
            store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                          source="test", provider="fake", model=None, input_hash="h")
        conn.commit()
        assert bp.due(conn, town.slug, b, "profile") is True
        assert [r["key"] for r in freshness.board_rows(conn, towns, town.slug)] == ["select-board"]

    # a profile an editor wrote in the file is never replaced or due
    towns2 = _towns(tmp_path / "h", profile_by="human")
    with db.connect(settings.database_url) as conn:
        b2 = bp.load_all(towns2, town.slug)[0]
        assert bp.current(conn, town.slug, b2, "profile")["by"] == "human" and bp.due(conn, town.slug, b2, "profile") is False
