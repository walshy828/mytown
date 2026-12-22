"""YouTube collector against Postgres with a fake YouTube client (no network)."""
from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from test_collect_db import ROOT, FakeHttp, settings  # noqa: F401  (pytest fixture)

from towndigest import db
from towndigest.adapters.youtube_channel import is_rate_limit, waiting
from towndigest.config import load_town
from towndigest.runner import run_town
from towndigest.youtube import CaptionsRateLimited, ListedVideo, VideoDetails

FX = Path(__file__).parent / "fixtures"
CAPTIONS = json.loads((FX / "select_board_2026-12-02_excerpt.json3").read_text())


class FakeYouTube:
    def __init__(self):
        self.streams = [
            ListedVideo("RGynYhVqyEE", "Select Board Meeting 12/2/26", 8963, "was_live"),
            ListedVideo("q6dFDA8ODf4", "Test", 160, "was_live"),
            ListedVideo("Ga1M-0Ym1Dc", "Governance Study", 4836, "was_live"),
            ListedVideo("OLD0000000a", "Select Board Meeting 6/3/25", 5000, "was_live"),
        ]
        self.videos = [
            ListedVideo("XhMoNcaxPzc", "Trails Committee 12/3/26", 4801, None),
            ListedVideo("_ChYxpYu5e8", "Capital Improvement & Planning Committee 11/16/26", 5005, None),
            ListedVideo("KATF-_ujRos", "Capital Improvement & Planning Committee 11/16/26", 5386, None),
        ]
        self.captioned = {"RGynYhVqyEE", "Ga1M-0Ym1Dc", "_ChYxpYu5e8", "KATF-_ujRos"}
        self.rate_limit_on: set[str] = set()
        self.detail_calls: list[str] = []

    def list_tab(self, channel_url, tab, limit):
        return {"streams": self.streams, "videos": self.videos}[tab]

    def details(self, vid):
        self.detail_calls.append(vid)
        # Governance Study streamed Nov 30 at 7pm Eastern = Dec 1 00:00 UTC
        ts = int(datetime(2026, 11, 30, 19, 0, tzinfo=ZoneInfo("America/New_York")).timestamp()) if vid == "Ga1M-0Ym1Dc" else None
        has = vid in self.captioned
        return VideoDetails(vid, "", 4000, "20261203", ts, "en-orig" if has else None,
                            "auto" if has else None, f"https://captions/{vid}" if has else None)

    def caption_json3(self, url):
        vid = url.rsplit("/", 1)[1]
        if vid in self.rate_limit_on:
            raise CaptionsRateLimited("HTTP Error 429")
        return CAPTIONS


def _town():
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    for s in town.sources:
        if s.type == "youtube_channel":
            s.options["seconds_between_videos"] = 0
    return town


def test_youtube_collect(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    r = run_town(settings, town, sources=["youtube"], http=FakeHttp({}), today=date(2026, 12, 5), youtube=yt)
    assert r["errors"] == []
    assert sorted(i["title"] for i in r["items"]) == [
        "Capital Improvement & Planning Committee 11/16/26",
        "Capital Improvement & Planning Committee 11/16/26",
        "Governance Study",
        "Select Board Meeting 12/2/26",
    ]
    assert "q6dFDA8ODf4" not in yt.detail_calls       # "Test" streams skipped
    assert "OLD0000000a" not in yt.detail_calls       # older than the window

    with db.connect(settings.database_url) as conn:
        gov = conn.execute("""SELECT to_char(m.meeting_date,'YYYY-MM-DD') AS d, b.slug FROM documents d
                              JOIN meetings m ON m.id=d.meeting_id JOIN boards b ON b.id=m.board_id
                              WHERE d.external_key='yt:Ga1M-0Ym1Dc'""").fetchone()
        assert gov == {"d": "2026-11-30", "slug": "governance-study"}     # local date, not UTC
        cipc = conn.execute("""SELECT m.flags, cardinality(m.video_urls) AS n FROM meetings m JOIN boards b ON b.id=m.board_id
                               WHERE b.slug='cipc' AND m.meeting_date='2026-11-16'""").fetchone()
        assert cipc == {"flags": ["multiple-videos"], "n": 2}
        body = conn.execute("SELECT body FROM documents WHERE external_key='yt:RGynYhVqyEE'").fetchone()["body"]
        assert body.startswith("[0:03:28] Are you ready?")
        trails = db.get_state(conn, town.slug, "youtube", "yt:XhMoNcaxPzc")
        assert trails["status"] == "pending"

    raw = list((settings.data_dir / town.slug / "raw" / "youtube").glob("2026-12-02_select-board_RGynYhVqyEE.md"))
    assert raw and "Auto-captions misspell names" in raw[0].read_text()

    # Next run: done videos aren't re-checked; Trails is retried and still pending.
    yt.detail_calls.clear()
    r2 = run_town(settings, town, sources=["youtube"], http=FakeHttp({}), today=date(2026, 12, 6), youtube=yt)
    assert yt.detail_calls == ["XhMoNcaxPzc"] and r2["new_items"] == 0

    # Ten days after first seen with no captions → give up, but keep the video on the meeting.
    r3 = run_town(settings, town, sources=["youtube"], http=FakeHttp({}), today=date(2026, 12, 15), youtube=yt)
    assert r3["counts"].get("transcript:no_captions") == 1
    with db.connect(settings.database_url) as conn:
        assert db.get_state(conn, town.slug, "youtube", "yt:XhMoNcaxPzc")["status"] == "no_captions"
        m = conn.execute("""SELECT m.video_urls FROM meetings m JOIN boards b ON b.id=m.board_id
                            WHERE b.slug='trails-committee' AND m.meeting_date='2026-12-03'""").fetchone()
        assert m["video_urls"] == ["https://www.youtube.com/watch?v=XhMoNcaxPzc"]


def test_youtube_rate_limit_stops_run(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    yt.rate_limit_on = {"RGynYhVqyEE"}
    r = run_town(settings, town, sources=["youtube"], http=FakeHttp({}), today=date(2026, 12, 5), youtube=yt)
    assert r["errors"] == [] and r["status"] == "ok"   # a rate limit is waited out: a notice, not an error
    assert len(r["notices"]) == 1 and "429" in r["notices"][0]["error"] and "2 hours" in r["notices"][0]["error"]
    assert yt.detail_calls == ["RGynYhVqyEE"]          # stopped after the 429


def test_rate_limited_videos_stay_queued_and_drain_later(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    yt.rate_limit_on = {"RGynYhVqyEE"}                  # the first video listed
    run_town(settings, town, sources=["youtube"], http=FakeHttp({}), today=date(2026, 12, 5), youtube=yt)
    with db.connect(settings.database_url) as conn:
        assert {r["video_id"] for r in waiting(conn, town.slug)} >= {"RGynYhVqyEE", "Ga1M-0Ym1Dc", "_ChYxpYu5e8"}
        conn.execute("DELETE FROM source_state WHERE town_slug=%s AND source_id='_youtube'", (town.slug,))
        conn.commit()

    yt.rate_limit_on = set()
    yt.streams = yt.videos = []                         # a queue run never lists the channel
    r = run_town(settings, town, trigger="queue", sources=["youtube"], http=FakeHttp({}), youtube=yt, drain=True,
                 today=date(2027, 3, 1))                # long past the look-back window
    assert r["errors"] == []
    assert r["counts"]["transcript:new"] == 4
    with db.connect(settings.database_url) as conn:
        assert not [x for x in waiting(conn, town.slug) if x["value"]["status"] == "queued"]


def test_bot_check_counts_as_rate_limit():
    assert is_rate_limit(RuntimeError("Sign in to confirm you\u2019re not a bot."))
    assert not is_rate_limit(RuntimeError("Private video"))
