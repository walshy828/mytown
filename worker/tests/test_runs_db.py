"""Run bookkeeping against Postgres: live progress, Stop, custom date ranges, notices (oversized files, YouTube cool-down)."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from test_collect_db import BASE, FX, ROOT, FakeHttp, _doc, settings  # noqa: F401  (pytest fixture)
from test_youtube_db import FakeYouTube, _town

from towndigest import db
from towndigest.config import load_town
from towndigest.http import FetchError
from towndigest.runctx import Progress
from towndigest.runner import run_town
from towndigest.youtube import CaptionsRateLimited

TODAY = date(2026, 12, 5)


class SizedHttp(FakeHttp):
    """Answers like PoliteClient when a file is over max_bytes."""

    def __init__(self, routes, sizes):
        super().__init__(routes)
        self.sizes = sizes

    def get(self, url, *, max_bytes=None):
        if url in self.sizes and max_bytes and self.sizes[url] > max_bytes:
            self.calls.append(url)
            raise FetchError(f"GET {url} failed: too large: {self.sizes[url]} bytes > {max_bytes}")
        return super().get(url, max_bytes=max_bytes)


def _agenda_routes():
    return {
        f"{BASE}/AgendaCenter": ("text/html", (FX / "agendacenter_index.html").read_bytes()),
        f"{BASE}/AgendaCenter/ViewFile/Agenda/_12022026-2088?html=true": ("text/html", (FX / "agenda_wrapper.html").read_bytes()),
        f"{BASE}/DocumentCenter/View/9010": _doc("REVISED AGENDA Select Board December 2, 2026."),
        f"{BASE}/DocumentCenter/View/9011": _doc("REVISED PACKET Advisory projects a levy shortfall."),
        f"{BASE}/AgendaCenter/ViewFile/Agenda/_12152026-2101?html=true": _doc("Agenda for December 15, 2026 meeting."),
        f"{BASE}/AgendaCenter/ViewFile/Agenda/_12152026-2101": _doc("Agenda for December 15, 2026 meeting."),
        f"{BASE}/AgendaCenter/ViewFile/Minutes/_11182026-2070": _doc("MINUTES Select Board November 18, 2026."),
    }


def test_oversized_file_is_noted_once_not_retried(settings):
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    packet = f"{BASE}/DocumentCenter/View/9011"
    http = SizedHttp(_agenda_routes(), {packet: 269_252_414})
    r1 = run_town(settings, town, sources=["agendacenter"], http=http, today=TODAY)
    assert r1["status"] == "ok" and r1["errors"] == []
    assert len(r1["notices"]) == 1 and "257 MB" in r1["notices"][0]["error"] and "100 MB" in r1["notices"][0]["error"]
    assert http.calls.count(packet) == 1

    http.calls.clear()
    r2 = run_town(settings, town, sources=["agendacenter"], http=http, today=TODAY)
    assert packet not in http.calls and r2["notices"] == []     # remembered: not asked for again
    assert r2["counts"]["packet:too_large"] == 1

    # Raising the limit tries it again.
    next(s for s in town.sources if s.id == "agendacenter").__pydantic_extra__["max_pdf_mb"] = 300
    http.calls.clear()
    run_town(settings, town, sources=["agendacenter"], http=http, today=TODAY)
    assert packet in http.calls


def test_youtube_cooldown_is_shared_and_escalates(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    bot = RuntimeError("Sign in to confirm you're not a bot.")
    yt.fail = {"RGynYhVqyEE": bot}
    run_town(settings, town, sources=["youtube"], http=FakeHttp({}), today=TODAY, youtube=yt)

    class Counting(FakeYouTube):
        listed = 0

        def list_tab(self, channel_url, tab, limit):
            Counting.listed += 1
            return super().list_tab(channel_url, tab, limit)

    other = Counting()
    r = run_town(settings, town, sources=["sam-youtube", "nmc-youtube"], http=FakeHttp({}), today=TODAY, youtube=other)
    assert Counting.listed == 0                                 # the other channels wait too
    assert [n["source"] for n in r["notices"]] == ["sam-youtube", "nmc-youtube"]
    assert all("rate-limiting" in n["error"] for n in r["notices"])

    with db.connect(settings.database_url) as conn:            # the cool-down ends; YouTube objects again
        cd = db.get_state(conn, town.slug, "_youtube", "rate_limited")
        cd["until"] = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
        db.set_state(conn, town.slug, "_youtube", "rate_limited", cd)
        conn.commit()
    r = run_town(settings, town, sources=["youtube"], http=FakeHttp({}), today=TODAY, youtube=yt)
    assert "4 hours" in r["notices"][0]["error"]


def test_youtube_listing_429_starts_cooldown(settings):  # noqa: F811
    class Blocked(FakeYouTube):
        def list_tab(self, channel_url, tab, limit):
            raise CaptionsRateLimited("ERROR: HTTP Error 429: Too Many Requests")

    town = _town()
    r = run_town(settings, town, sources=["youtube"], http=FakeHttp({}), today=TODAY, youtube=Blocked())
    assert r["errors"] == [] and "429" in r["notices"][0]["error"]


def test_custom_range_keeps_to_the_chosen_dates(settings):  # noqa: F811
    town, yt = _town(), FakeYouTube()
    r = run_town(settings, town, sources=["youtube"], http=FakeHttp({}), today=TODAY, youtube=yt,
                 since=date(2026, 11, 1), until=date(2026, 11, 30), trigger="custom")
    # Dated titles outside November are left alone (Select Board 12/2, Trails 12/3, Select Board 6/3/25);
    # undated ones (Governance Study) are still checked, since the date is only known from the video.
    assert sorted(yt.detail_calls) == sorted(["_ChYxpYu5e8", "KATF-_ujRos", "Ga1M-0Ym1Dc"])
    assert r["window"] == ["2026-11-01", "2026-11-30"]
    with db.connect(settings.database_url) as conn:
        run = conn.execute("SELECT trigger, options, progress FROM runs WHERE id=%s", (r["run_id"],)).fetchone()
    assert run["trigger"] == "custom" and run["options"]["explicit_window"] is True
    assert run["options"]["sources"] == ["youtube"]
    assert run["progress"]["sources"][0]["id"] == "youtube" and run["progress"]["sources"][0]["status"] == "ok"
    assert run["progress"]["sources"][0]["new"] == len(r["items"]) > 0


def test_progress_records_each_source(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    http = FakeHttp({**_agenda_routes(),
                     "https://southboroughma.gov/DocumentCenter/View/2303":
                         ("application/pdf", (FX / "southborough_vacancies_2026-08-06.pdf").read_bytes())})
    r = run_town(settings, town, sources=["agendacenter", "vacancies"], http=http, today=TODAY)
    with db.connect(settings.database_url) as conn:
        p = conn.execute("SELECT progress FROM runs WHERE id=%s", (r["run_id"],)).fetchone()["progress"]
    assert p["done"] == p["total"] == 2 and p["current"] is None
    assert [(s["id"], s["status"]) for s in p["sources"]] == [("agendacenter", "ok"), ("vacancies", "ok")]
    assert all(s["started_at"] <= s["finished_at"] for s in p["sources"])


def test_stop_ends_the_run_after_the_current_step(settings, monkeypatch):  # noqa: F811
    monkeypatch.setattr(Progress, "STOP_CHECK_GAP", 0)
    town = _town()

    class StopsMidway(FakeYouTube):
        def details(self, vid):
            with db.connect(settings.database_url) as conn:     # someone presses Stop while the first video is read
                conn.execute("UPDATE runs SET stop_requested=true WHERE status='running'")
                conn.commit()
            return super().details(vid)

    yt = StopsMidway()
    r = run_town(settings, town, sources=["youtube", "sam-youtube"], http=FakeHttp({}), today=TODAY, youtube=yt)
    assert r["status"] == "stopped"
    assert len(yt.detail_calls) == 1                             # the video in hand finishes; no more
    with db.connect(settings.database_url) as conn:
        p = conn.execute("SELECT progress FROM runs WHERE id=%s", (r["run_id"],)).fetchone()["progress"]
    assert [(s["id"], s["status"]) for s in p["sources"]] == [("youtube", "stopped"), ("sam-youtube", "stopped")]
