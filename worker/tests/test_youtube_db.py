"""YouTube collector against Postgres with a fake YouTube client (no network)."""
from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from test_collect_db import ROOT, FakeHttp, settings  # noqa: F401  (pytest fixture)

from towndigest import db
from towndigest import youtube_queue as yq
from towndigest.adapters.youtube_channel import is_rate_limit, waiting
from towndigest.boards import resolve_board, slugify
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
        self.fail: dict[str, Exception] = {}
        self.detail_calls: list[str] = []
        self.limits: list[int] = []

    def list_tab(self, channel_url, tab, limit):
        self.limits.append(limit)
        return {"streams": self.streams, "videos": self.videos}[tab]

    def details(self, vid):
        self.detail_calls.append(vid)
        if vid in self.fail:
            raise self.fail[vid]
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
            s.model_extra["seconds_between_videos"] = 0      # `options` is a copy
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


BOT = RuntimeError("Sign in to confirm you\u2019re not a bot.")


def _run(settings, town, yt, drain=False, **kw):  # noqa: F811
    kw.setdefault("today", date(2026, 12, 5))
    return run_town(settings, town, trigger="queue" if drain else "cli", sources=["youtube"], http=FakeHttp({}),
                    youtube=yt, drain=drain, **kw)


def _end_pause(conn, town):
    cd = db.get_state(conn, town.slug, *yq.COOLDOWN_KEY)
    db.set_state(conn, town.slug, *yq.COOLDOWN_KEY, {**cd, "until": "2026-01-01T00:00:00+00:00"})
    conn.commit()


def test_one_refused_video_does_not_stop_the_rest(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    yt.rate_limit_on = {"RGynYhVqyEE"}
    r = _run(settings, town, yt)
    assert r["errors"] == [] and r["status"] == "ok"
    assert r["counts"]["transcript:new"] == 3 and r["counts"]["youtube:captions_refused"] == 1
    with db.connect(settings.database_url) as conn:
        assert yq.cooldown(conn, town.slug) is None
        st = db.get_state(conn, town.slug, "youtube", "yt:RGynYhVqyEE")
        assert st["status"] == "queued" and st["refusals"] == 1
        assert "RGynYhVqyEE" not in {x["video_id"] for x in waiting(conn, town.slug)}      # set aside for a day
        for _ in range(2):
            assert not yq.captions_refused(conn, town.slug, "youtube", "RGynYhVqyEE", "x", "429")
        assert db.get_state(conn, town.slug, "youtube", "yt:RGynYhVqyEE")["status"] == "failed"


def test_two_refused_videos_in_a_row_pause(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    yt.rate_limit_on = {"RGynYhVqyEE", "Ga1M-0Ym1Dc"}
    r = _run(settings, town, yt)
    assert r["errors"] == [] and r["status"] == "ok"   # a rate limit is waited out: a notice, not an error
    assert "2 hours" in r["notices"][-1]["error"]
    assert yt.detail_calls == ["RGynYhVqyEE", "Ga1M-0Ym1Dc"]


def test_pause_then_one_video_then_faster(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    yt.fail = {"RGynYhVqyEE": BOT}
    _run(settings, town, yt)
    assert yt.detail_calls == ["RGynYhVqyEE"]
    _run(settings, town, yt, drain=True)
    assert yt.detail_calls == ["RGynYhVqyEE"]           # paused: nothing asked
    with db.connect(settings.database_url) as conn:
        assert len(waiting(conn, town.slug)) == 5
        _end_pause(conn, town)

    yt.detail_calls.clear()
    yt.streams = yt.videos = []                         # a queue run never lists the channel
    _run(settings, town, yt, drain=True)
    assert len(yt.detail_calls) == 1 and yt.detail_calls != ["RGynYhVqyEE"]     # one try, on another video
    _run(settings, town, yt, drain=True)
    assert len(yt.detail_calls) == 3                    # then two
    yt.fail = {}
    r = _run(settings, town, yt, drain=True, today=date(2027, 3, 1))            # long past the look-back window
    assert r["errors"] == []
    with db.connect(settings.database_url) as conn:
        assert not [x for x in waiting(conn, town.slug) if x["value"]["status"] == "queued"]
        assert yq.batch_size(conn, town.slug) == 6
        assert db.get_state(conn, town.slug, *yq.COOLDOWN_KEY)["strikes"] == 1
        yq.clean_batch(conn, town.slug)
        assert db.get_state(conn, town.slug, *yq.COOLDOWN_KEY)["strikes"] == 0
        assert yq.start_cooldown(conn, town.slug, "x")["hours"] == 2
        assert yq.start_cooldown(conn, town.slug, "x")["hours"] == 4


def test_old_video_without_captions_is_settled_at_once(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    r = _run(settings, town, yt, today=date(2026, 12, 30))
    assert r["counts"]["transcript:no_captions"] == 1   # Trails, Dec 3: 27 days on, first time asked


def test_not_started_yet_is_not_an_error(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    yt.fail = {"RGynYhVqyEE": RuntimeError("This live event will begin in a few moments.")}
    r = _run(settings, town, yt)
    assert r["errors"] == []
    with db.connect(settings.database_url) as conn:
        assert db.get_state(conn, town.slug, "youtube", "yt:RGynYhVqyEE")["status"] == "pending"


def test_deep_listing_only_queues_and_is_not_repeated(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    window = {"since": date(2026, 1, 1), "until": date(2026, 12, 5)}
    r = _run(settings, town, yt, **window)
    assert yt.detail_calls == [] and r["counts"]["youtube:deferred"] == 5
    assert max(yt.limits) > 120
    yt.limits.clear()
    _run(settings, town, yt, **window)
    assert set(yt.limits) == {60}
    yt.limits.clear()
    _run(settings, town, yt, since=date(2025, 1, 1), until=date(2026, 12, 5))
    assert max(yt.limits) > 120                          # further back than before: listed again


def test_status_and_edits(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    _run(settings, town, yt, since=date(2026, 1, 1), until=date(2026, 12, 5))
    with db.connect(settings.database_url) as conn:
        s = yq.status(conn, town)
        json.dumps(s, default=str)
        assert s["due"] == 5 and s["cooldown"] is None and s["batch"] == 6
        last = s["queue"][-1]["video_id"]
        yq.act(conn, town, {"action": "first", "source_id": "youtube", "video_id": last})
        assert yq.status(conn, town)["queue"][0]["video_id"] == last
        yq.act(conn, town, {"action": "skip", "source_id": "youtube", "video_id": last})
        s = yq.status(conn, town)
        assert s["due"] == 4 and s["stuck"][0]["status"] == "skipped"
        yq.act(conn, town, {"action": "retry", "source_id": "youtube", "video_id": last})
        assert yq.status(conn, town)["due"] == 5
        with pytest.raises(ValueError):
            yq.act(conn, town, {"action": "resume"})
        yq.start_cooldown(conn, town.slug, "bot check")
        yq.act(conn, town, {"action": "resume"})
        s = yq.status(conn, town)
        assert s["cooldown"] is None and s["batch"] == 1


def test_only_one_process_asks_at_a_time(settings):  # noqa: F811
    town = _town()
    with db.connect(settings.database_url) as a, db.connect(settings.database_url) as b:
        q = "SELECT pg_try_advisory_lock(hashtext(%s)) AS got"
        with yq.one_at_a_time(a, town.slug):
            assert not b.execute(q, (f"youtube:{town.slug}",)).fetchone()["got"]
        a.commit()
        assert b.execute(q, (f"youtube:{town.slug}",)).fetchone()["got"]


def test_bot_check_counts_as_rate_limit():
    assert is_rate_limit(RuntimeError("Sign in to confirm you\u2019re not a bot."))
    assert not is_rate_limit(RuntimeError("Private video"))


def test_video_title_board_variants():
    town = _town()
    index = {slugify(n): slug for slug, b in town.boards.items() for n in (slug, b.name, *b.aliases)}
    for raw, want in [("Board of Trustees of the Affordable Housing Trust (AHT)", "affordable-housing-trust"),
                      ("Capital Improvement & Planning Committee (CIPC)", "cipc"),
                      ("Master Plan Implementation Committee (MPIC)", "master-plan-implementation-committee"),
                      ("Select Board Meeting", "select-board")]:
        assert resolve_board(index, raw) == want
    assert resolve_board({slugify("Community Preservation Committee"): 1}, "Community Preservation Committee Pt 2") == 1


def test_old_undated_videos_stay_out_of_a_window(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    old = int(datetime(2022, 3, 1, tzinfo=ZoneInfo("America/New_York")).timestamp())
    yt.streams = [ListedVideo("OLDUNDATED1", "Select Board", 100, "was_live", old)]
    yt.videos = []
    run_town(settings, town, sources=["youtube"], http=FakeHttp({}), today=date(2026, 12, 5), youtube=yt)
    assert yt.detail_calls == []
    with db.connect(settings.database_url) as conn:
        assert db.get_state(conn, town.slug, "youtube", "yt:OLDUNDATED1") is None
