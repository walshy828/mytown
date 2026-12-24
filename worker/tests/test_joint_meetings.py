"""Two boards sitting together: the summary is filed under one, and the other's profile still reads it (view joint_meetings)."""
from __future__ import annotations

from datetime import date

from test_ai import meeting_summary
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import board_profiles as bp
from towndigest import db
from towndigest.ai.schemas import MeetingSummary
from towndigest.ai.summarize import store_summary
from towndigest.config import load_town

DAY = date(2026, 12, 17)


def _meeting(conn, town, slug, day=DAY, title=None):
    board = conn.execute("SELECT id FROM boards WHERE town_slug=%s AND slug=%s", (town, slug)).fetchone()["id"]
    return db.upsert_meeting(conn, town, board, day, title=title, status="held", flags=[], video_urls=[], source_refs={})


def _video(conn, town, mid, title):
    db.upsert_document(conn, town, source_id="youtube", kind="transcript", external_key=f"yt:{mid}", url=f"https://y/{mid}",
                       content_hash=str(mid), body="[0:00:01] Call to order.", meeting_id=mid, title=title, meta={})


def _summarize(conn, town, mid):
    store_summary(conn, mid, town, MeetingSummary.model_validate(meeting_summary()), source="test", provider="fake", model=None, input_hash="h")


def _rows(conn):
    return [(r["board"], r["held_with_board"]) for r in conn.execute("SELECT board, held_with_board FROM joint_meetings")]


def test_a_shared_session_counts_for_both_boards(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    esbc = {"slug": "esbc", "name": "Elementary School Building Committee", "meeting_boards": ["esbc"]}
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        ours, theirs = _meeting(conn, town.slug, "esbc"), _meeting(conn, town.slug, "school-committee")
        planning = _meeting(conn, town.slug, "planning-board")                       # met that night on its own
        _video(conn, town.slug, theirs, "Southborough K-8 School Committee and Elementary School Building Committee December 17, 2026")
        assert _rows(conn) == []                                                      # nothing to point at before the summary
        _summarize(conn, town.slug, theirs)
        assert _rows(conn) == [("esbc", "school-committee")]
        items = bp.meeting_items(conn, town.slug, esbc)
        assert items and all(i["ref"].startswith(f"mi:{theirs}:") and i["date"] == "2026-12-17" for i in items)
        assert bp.meeting_counts(conn, town.slug, esbc)["summarized"] == 1

        # once it has a video of its own, it stands on its own
        _video(conn, town.slug, ours, "Elementary School Building Committee")
        assert _rows(conn) == [] and planning


def test_a_name_inside_the_other_boards_name_is_not_a_joint_meeting(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        _meeting(conn, town.slug, "school-committee")
        regional = _meeting(conn, town.slug, "regional-school-committee", title="Regional School Committee")
        _video(conn, town.slug, regional, "N/S Regional School Committee December 17, 2026")
        _summarize(conn, town.slug, regional)
        assert _rows(conn) == []
