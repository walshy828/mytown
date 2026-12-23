"""End-to-end collect against a real Postgres (docker compose `db`) with a fake HTTP client.

Skipped when Postgres isn't reachable. Uses a throwaway database `towndigest_test`
(TEST_DB_NAME=towndigest_test_2 etc. to run several groups of tests at once).
"""
from __future__ import annotations

import os
import shutil
from datetime import date
from pathlib import Path

import psycopg
import pytest

from towndigest import db
from towndigest.config import Settings, load_town
from towndigest.http import Fetched, FetchError
from towndigest.runner import run_town

ROOT = Path(__file__).resolve().parents[2]
FX = Path(__file__).parent / "fixtures"
BASE = "https://southboroughma.gov"


class FakeHttp:
    def __init__(self, routes: dict[str, tuple[str, bytes]]):
        self.routes = routes
        self.calls: list[str] = []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass

    def get(self, url, *, max_bytes=None):
        self.calls.append(url)
        if url not in self.routes:
            raise FetchError(f"HTTP 404 for {url}")
        ctype, body = self.routes[url]
        return Fetched(url, 200, ctype, body, {})


def _doc(text: str) -> tuple[str, bytes]:
    return ("text/html", f"<html><body><div id='content'><p>{text}</p></div></body></html>".encode())


@pytest.fixture
def settings(tmp_path):
    base = Settings.from_env()
    admin_url = base.database_url
    name = os.environ.get("TEST_DB_NAME") or "towndigest_test"
    assert name.startswith("towndigest_test")       # it is dropped first
    try:
        with psycopg.connect(admin_url, autocommit=True, connect_timeout=3) as c:
            c.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
            c.execute(f"CREATE DATABASE {name}")
    except psycopg.OperationalError:
        pytest.skip("Postgres not reachable (run `docker compose up -d db`)")
    test_url = admin_url.rsplit("/", 1)[0] + f"/{name}"
    s = base.model_copy(update={"database_url": test_url, "data_dir": tmp_path / "data"})
    with db.connect(test_url) as conn:
        db.migrate(conn, s.migrations_dir)
    return s


def test_collect_agendas_vacancies_databank(settings):
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    routes = {
        f"{BASE}/AgendaCenter": ("text/html", (FX / "agendacenter_index.html").read_bytes()),
        f"{BASE}/AgendaCenter/ViewFile/Agenda/_12022026-2088?html=true": ("text/html", (FX / "agenda_wrapper.html").read_bytes()),
        f"{BASE}/DocumentCenter/View/9010": _doc("REVISED AGENDA Select Board December 2, 2026. FY28 budget guidance. Atwood tank."),
        f"{BASE}/DocumentCenter/View/9011": _doc("REVISED PACKET Advisory projects a $2.61M FY28 levy shortfall."),
        f"{BASE}/AgendaCenter/ViewFile/Agenda/_12152026-2101?html=true": ("application/pdf", (FX / "southborough_vacancies_2026-08-06.pdf").read_bytes()),
        f"{BASE}/AgendaCenter/ViewFile/Agenda/_12152026-2101": ("application/pdf", (FX / "southborough_vacancies_2026-08-06.pdf").read_bytes()),
        f"{BASE}/AgendaCenter/ViewFile/Minutes/_11182026-2070": _doc("MINUTES Select Board November 18, 2026. Voted 5-0 to approve the warrant."),
        "https://southboroughma.gov/DocumentCenter/View/2303": ("application/pdf", (FX / "southborough_vacancies_2026-08-06.pdf").read_bytes()),
    }
    inbox = settings.data_dir / town.slug / "inbox" / "databank"
    inbox.mkdir(parents=True)
    shutil.copy(FX / "databank_tax_rates_by_class.csv", inbox / "tax-rates-by-class.csv")

    fake = FakeHttp(routes)
    today = date(2026, 12, 5)
    srcs = ["agendacenter", "vacancies", "databank"]
    r1 = run_town(settings, town, http=fake, today=today, sources=srcs)
    assert r1["errors"] == [], r1["errors"]
    assert r1["status"] == "ok"

    with db.connect(settings.database_url) as conn:
        docs = {d["external_key"]: d for d in conn.execute("SELECT external_key, kind, meeting_id, chars FROM documents")}
        assert set(docs) >= {
            "agendacenter:12022026-2088:agenda", "agendacenter:12022026-2088:packet",
            "agendacenter:12152026-2101:agenda", "agendacenter:11182026-2070:minutes",
        }
        # Nov 16 CIPC is before the 10-day window and has no minutes → not fetched
        assert not any(k.startswith("agendacenter:11162026") for k in docs)
        # Jan 2025 Trails minutes are older than minutes_recheck_days → not fetched
        assert not any(k.startswith("agendacenter:01092025") for k in docs)

        m = conn.execute("""SELECT m.status, m.flags, m.video_urls, b.slug FROM meetings m JOIN boards b ON b.id=m.board_id
                            WHERE m.meeting_date='2026-12-02'""").fetchone()
        assert m["slug"] == "select-board" and m["status"] == "held"
        assert m["flags"] == ["revised"] and m["video_urls"] == ["https://youtu.be/RGynYhVqyEE"]
        canceled = conn.execute("SELECT m.status, b.slug, b.configured FROM meetings m JOIN boards b ON b.id=m.board_id WHERE m.meeting_date='2026-12-03'").fetchone()
        assert canceled == {"status": "canceled", "slug": "trails-committee", "configured": False}

        snap = conn.execute("SELECT total_open, as_of FROM vacancy_snapshots").fetchone()
        assert snap == {"total_open": 48, "as_of": date(2026, 8, 6)}
        zba = conn.execute("SELECT board_id FROM vacancies WHERE board_name='Zoning Board Of Appeals'").fetchone()
        assert zba["board_id"] is not None   # matched to the configured ZBA board

        rate = conn.execute("SELECT value, unit FROM fiscal_metrics WHERE fiscal_year=2026 AND metric='tax-rates-by-class:residential'").fetchone()
        assert float(rate["value"]) == 15.92 and rate["unit"] == "usd_per_1000"

        search = conn.execute("SELECT external_key FROM documents d WHERE EXISTS (SELECT 1 FROM doc_chunks c "
                              "WHERE c.document_id=d.id AND c.tsv @@ plainto_tsquery('english','levy shortfall'))").fetchall()
        assert [s["external_key"] for s in search] == ["agendacenter:12022026-2088:packet"]

    assert (settings.data_dir / town.slug / "inbox" / "databank" / "imported" / "tax-rates-by-class.csv").exists()
    raw = list((settings.data_dir / town.slug / "raw" / "agendas").glob("2026-12-02_select-board_*_packet.txt"))
    assert raw and "levy shortfall" in raw[0].read_text()

    # Second run: idempotent — nothing new, the packet isn't re-downloaded, vacancy PDF unchanged.
    fake.calls.clear()
    r2 = run_town(settings, town, http=fake, today=today, sources=srcs)
    assert r2["status"] == "ok" and r2["new_items"] == 0
    assert f"{BASE}/DocumentCenter/View/9011" not in fake.calls
    with db.connect(settings.database_url) as conn:
        assert conn.execute("SELECT count(*) AS n FROM vacancy_snapshots").fetchone()["n"] == 1
        assert conn.execute("SELECT count(*) AS n FROM runs").fetchone()["n"] == 2


def test_refused_connections_pause_source(settings):
    """A dropped TLS handshake pauses the source instead of retrying on every run."""
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")

    class Refusing(FakeHttp):
        def get(self, url, *, max_bytes=None):
            self.calls.append(url)
            raise FetchError(f"GET {url} failed: [SSL: UNEXPECTED_EOF_WHILE_READING] EOF occurred in violation of protocol")

    fake = Refusing({})
    r1 = run_town(settings, town, sources=["agendacenter"], http=fake, today=date(2026, 12, 5))
    assert "refusing connections" in r1["errors"][0]["error"] and "Paused until" in r1["errors"][0]["error"]
    fake.calls.clear()
    r2 = run_town(settings, town, sources=["agendacenter"], http=fake, today=date(2026, 12, 5))
    assert fake.calls == [] and r2["errors"] == [] and r2["notices"][0]["error"].startswith("Paused until")
    assert r2["status"] == "ok"
    with db.connect(settings.database_url) as conn:
        conn.execute("DELETE FROM source_state WHERE key='paused_until'")
        conn.commit()
    ok = FakeHttp({f"{BASE}/AgendaCenter": ("text/html", b"<html><body>no rows</body></html>")})
    r3 = run_town(settings, town, sources=["agendacenter"], http=ok, today=date(2026, 12, 5))
    assert ok.calls == [f"{BASE}/AgendaCenter"]   # resumes after the pause is cleared
