"""School sources: Drive meeting folders (recorded real listings) and cable-access YouTube titles."""
from __future__ import annotations

from datetime import date
from pathlib import Path

from test_collect_db import ROOT, FakeHttp, settings  # noqa: F401  (pytest fixture)
from test_youtube_db import CAPTIONS

from towndigest import db
from towndigest.adapters.drive_meeting_folders import DOWNLOAD, EMBED, classify_file, meeting_flags, parse_embedded_folder
from towndigest.config import load_town
from towndigest.runner import run_town
from towndigest.transcripts import parse_title
from towndigest.youtube import ListedVideo, VideoDetails

FX = Path(__file__).parent / "fixtures"
PDF = (FX / "southborough_vacancies_2026-08-06.pdf").read_bytes()   # any real PDF stands in for a packet


def test_parse_embedded_folder():
    root = parse_embedded_folder((FX / "drive_embedded_ssc_root.html").read_text())
    assert len(root) == 13 and root[0].is_folder
    assert root[0].title.startswith("A. 2026-2027 Southborough School Committee Minutes & Meeting Packe")
    assert root[0].id == "17RbQVYC6dMI63L0_VpMV-JZP7RlcMLXF"
    year = parse_embedded_folder((FX / "drive_embedded_ssc_2026-2027.html").read_text())
    titles = [e.title for e in year]
    assert "SSC 2026_12_09" in titles and "2026-2027 SSC Meeting Minutes" in titles
    files = parse_embedded_folder((FX / "drive_embedded_ssc_2026_12_09.html").read_text())
    assert [(f.title, f.is_folder, f.id) for f in files] == [
        ("Linked Agenda SSC 2026_12_09 (1).pdf", False, "1zUI51CERNwZRIVA0tj9tN1HE3qvoU8DJ")]


def test_classify_and_flags():
    assert classify_file("Linked Agenda SSC 2026_12_09 (1).pdf") == "packet"
    assert classify_file("Agenda RSC 2026_11_18.pdf") == "agenda"
    assert classify_file("SSC Open Meeting Minutes 2026_09_09 Approved.pdf") == "minutes"
    assert meeting_flags("SSC Special Open Meeting 2026_11_23 - Meeting Cancelled") == ("canceled", ["special"])
    assert meeting_flags("SSC Capital Planning Subcommittee 2026_11_16 - No Quorum") == ("held", ["no-quorum"])


def test_cable_titles():
    t = parse_title("Regional School Committee Meeting / May 20, 2026", "Southborough")
    assert t.meeting_date == date(2026, 5, 20) and t.board_raw == "Regional School Committee Meeting"
    t = parse_title("Southborough K-8 School Committee, Special Open meeting, April 2, 2026", "Southborough")
    assert t.meeting_date == date(2026, 4, 2)


def _drive_routes():
    year = parse_embedded_folder((FX / "drive_embedded_ssc_root.html").read_text())[0]
    routes = {
        EMBED.format(id="0B_9fFzfArzTWa0I2STZia0RRZnM") + "&resourcekey=0-pacMYS9swG0dD24P6jFQcg":
            ("text/html", (FX / "drive_embedded_ssc_root.html").read_bytes()),
        EMBED.format(id=year.id): ("text/html", (FX / "drive_embedded_ssc_2026-2027.html").read_bytes()),
        EMBED.format(id="1Yl2GseFc6_jzHM2D6umy82fkZp62gik4"): ("text/html", (FX / "drive_embedded_ssc_minutes.html").read_bytes()),
        EMBED.format(id="1t9l8MY759KUvja52IQ13PXED6txUWXZu"): ("text/html", (FX / "drive_embedded_ssc_2026_12_09.html").read_bytes()),
        DOWNLOAD.format(id="1zUI51CERNwZRIVA0tj9tN1HE3qvoU8DJ"): ("application/pdf", PDF),
    }
    # The other meeting folders in the window (and last school year's folder) are empty in this test.
    empty = "<html><body><div class='flip-entries'></div></body></html>".encode()
    for e in parse_embedded_folder((FX / "drive_embedded_ssc_root.html").read_text())[:2]:
        routes.setdefault(EMBED.format(id=e.id), ("text/html", empty))
    for e in parse_embedded_folder((FX / "drive_embedded_ssc_2026-2027.html").read_text()):
        routes.setdefault(EMBED.format(id=e.id), ("text/html", empty))
    for e in parse_embedded_folder((FX / "drive_embedded_ssc_minutes.html").read_text()):
        routes[DOWNLOAD.format(id=e.id)] = ("application/pdf", PDF)
    return routes


def test_drive_collect(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    fake = FakeHttp(_drive_routes())
    r = run_town(settings, town, sources=["ssc-drive"], http=fake, today=date(2026, 12, 5))
    assert r["errors"] == [], r["errors"]
    with db.connect(settings.database_url) as conn:
        rows = conn.execute(
            """SELECT to_char(m.meeting_date,'YYYY-MM-DD') AS d, b.slug, m.status, m.flags,
                      coalesce(array_agg(d.kind ORDER BY d.kind) FILTER (WHERE d.id IS NOT NULL), '{}') AS kinds
                 FROM meetings m JOIN boards b ON b.id=m.board_id LEFT JOIN documents d ON d.meeting_id=m.id
                GROUP BY m.id, b.slug ORDER BY m.meeting_date, b.slug""").fetchall()
        by = {(x["d"], x["slug"]): x for x in rows}
        assert by[("2026-12-09", "school-committee")]["status"] == "scheduled"
        assert by[("2026-12-09", "school-committee")]["kinds"] == ["packet"]
        assert by[("2026-11-23", "school-committee")]["status"] == "canceled"
        assert "no-quorum" in by[("2026-11-16", "ssc-capital-planning")]["flags"]
        assert by[("2026-09-09", "school-committee")]["kinds"] == ["minutes"]
        assert by[("2026-10-02", "school-committee")]["kinds"] == ["minutes"]     # special meeting minutes
    # Second run: listing dates unchanged → no downloads.
    fake.calls.clear()
    r2 = run_town(settings, town, sources=["ssc-drive"], http=fake, today=date(2026, 12, 5))
    assert r2["new_items"] == 0 and not any("uc?export=download" in c for c in fake.calls)


class FakeCable:
    def list_tab(self, channel_url, tab, limit):
        if tab != "videos":
            return []
        if "UCs4MKkThBjpiU4LnmlP37Bg" in channel_url:      # Southborough Access Media
            return [ListedVideo("sam1", "Southborough K-8 School Committee, November 9, 2026", 7000, None),
                    ListedVideo("sam2", "Southborough Holiday Tree Lighting 2026", 3000, None)]
        return [                                            # Northborough Media Connection
            ListedVideo("nmc1", "Combined and Regional School Committee Meeting / November 18, 2026", 7000, None),
            ListedVideo("nmc2", "Northborough School Committee Meeting / November 4, 2026", 7000, None),
            ListedVideo("nmc3", "Northborough Planning Board / November 3, 2026", 7000, None),
        ]

    def details(self, vid):
        return VideoDetails(vid, "", 7000, "20261120", None, "en", "auto", f"https://c/{vid}")

    def caption_json3(self, url):
        return CAPTIONS


def test_cable_channels_filter_and_board_rules(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    for s in town.sources:
        if s.type == "youtube_channel":
            s.seconds_between_videos = 0
    r = run_town(settings, town, sources=["sam-youtube", "nmc-youtube"], http=FakeHttp({}), today=date(2026, 12, 5),
                 youtube=FakeCable())
    assert r["errors"] == []
    with db.connect(settings.database_url) as conn:
        got = conn.execute(
            """SELECT d.source_id, b.slug, to_char(m.meeting_date,'YYYY-MM-DD') AS date FROM documents d
                 JOIN meetings m ON m.id=d.meeting_id JOIN boards b ON b.id=m.board_id ORDER BY d.source_id, b.slug""").fetchall()
    # Only school committee meetings that involve Southborough are kept; Combined goes to its own board.
    assert [(g["source_id"], g["slug"], g["date"]) for g in got] == [
        ("nmc-youtube", "combined-school-committees", "2026-11-18"),
        ("sam-youtube", "school-committee", "2026-11-09"),
    ]
