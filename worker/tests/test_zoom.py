"""Zoom details from the Virtual Meetings page: parsing, and matching to meetings in Postgres."""
from __future__ import annotations

from datetime import date
from pathlib import Path

from test_collect_db import ROOT, BASE, FakeHttp, settings  # noqa: F401  (pytest fixture)

from towndigest import db
from towndigest.adapters.zoom_meetings import parse_page, parse_when
from towndigest.config import load_town
from towndigest.runner import run_town

FX = Path(__file__).parent / "fixtures"
URL = "https://www.southboroughma.gov/674/Virtual-Meetings"


def test_parse_when():
    assert parse_when("December 7, 2026 6:00 PM") == (date(2026, 12, 7), "6:00 PM")
    assert parse_when("Dec 7, 2026") == (date(2026, 12, 7), None)
    assert parse_when("TBD") is None


def test_parse_page_reads_link_id_passcode():
    rows = parse_page((FX / "virtual_meetings.html").read_text())
    assert len(rows) == 3
    r = rows[0]
    assert (r.meeting_date, r.time, r.board) == (date(2026, 12, 7), "6:00 PM", "Capital Improvement & Planning Committee")
    assert r.url == "https://us02web.zoom.us/j/81529259868?pwd=2dB6dlzsS5d74LtdCoDe1wcG9QLZsh.1"
    assert (r.webinar_id, r.passcode) == ("815 2925 9868", "445047")
    assert rows[2].url is None and rows[2].webinar_id is None


def test_collect_attaches_zoom_to_meeting(settings):
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    html = (FX / "virtual_meetings.html").read_bytes()
    http = FakeHttp({URL: ("text/html", html)})
    run_town(settings, town, sources=["zoom"], http=http, today=date(2026, 12, 7))
    with db.connect(settings.database_url) as conn:
        rows = conn.execute(
            "SELECT m.meeting_date, m.status, b.name, m.source_refs->'zoom' AS z FROM meetings m JOIN boards b ON b.id=m.board_id ORDER BY 1").fetchall()
        assert len(rows) == 2                       # the row with no link or ID is skipped
        assert rows[0]["z"]["passcode"] == "445047" and rows[0]["status"] == "scheduled"
        # a canceled meeting keeps its status when Zoom details are refreshed
        conn.execute("UPDATE meetings SET status='canceled' WHERE meeting_date='2026-12-10'")
    run_town(settings, town, sources=["zoom"], http=http, today=date(2026, 12, 7))
    with db.connect(settings.database_url) as conn:
        r = conn.execute("SELECT status, source_refs->'zoom'->>'webinar_id' AS w FROM meetings WHERE meeting_date='2026-12-10'").fetchone()
        assert (r["status"], r["w"]) == ("canceled", "844 9552 3548")
