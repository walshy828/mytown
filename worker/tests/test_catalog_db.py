"""Document catalog against a real Postgres with a fake site. Skipped when Postgres isn't reachable."""
from __future__ import annotations

import json
from datetime import date

from towndigest import db
from towndigest.catalog import export_untriaged, import_triage
from towndigest.config import load_town
from towndigest.runner import run_town
from test_collect_db import FX, ROOT, FakeHttp, settings  # noqa: F401 - pytest fixture

BASE = "https://southboroughma.gov"


class FakeSite(FakeHttp):
    """Document Center IDs 1..8 with 3 and 6 deleted, and the Archive Center pages."""

    def __init__(self, titles: dict[int, str]):
        super().__init__({
            f"{BASE}/Archive.aspx": ("text/html", (FX / "archive_index.html").read_bytes()),
            **{f"{BASE}/Archive.aspx?AMID={a}": ("text/html", b"<html></html>") for a in (36, 37, 38, 39, 40, 41)},
            f"{BASE}/Archive.aspx?AMID=42": ("text/html", (FX / "archive_amid42.html").read_bytes()),
        })
        self.titles = titles
        self.peeks: list[int] = []

    def peek(self, url):
        i = int(url.rsplit("/", 1)[1])
        self.peeks.append(i)
        if i in self.titles:
            return 301, f"{BASE}/DocumentCenter/View/{i}/{self.titles[i]}?bidId="
        return 404, None


TITLES = {1: "Police-Logs-11-30-2026", 2: "FY27-Select-Board-Goalspdf", 4: "Open-Space-and-Recreation-Plan-2019pdf",
          5: "Dominos-Pizza", 7: "Bluebirdjpg", 8: "Water-Master-Plan-1996pdf"}


def test_catalog_lists_triages_and_hands_off(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    src = next(s for s in town.sources if s.id == "documents")
    src.__pydantic_extra__.update({"highest_known_id": 6, "new_gap": 3, "backfill_per_run": 4, "min_id": 1})
    site = FakeSite(dict(TITLES))
    r = run_town(settings, town, http=site, today=date(2026, 12, 8), sources=["documents"])
    assert r["errors"] == [], r["errors"]
    # new scan: 7, 8, then 9-11 missing -> stop; backfill: 6, 5, 4, 3 (4 per run)
    assert site.peeks[:5] == [7, 8, 9, 10, 11] and site.peeks[5:9] == [6, 5, 4, 3]

    with db.connect(settings.database_url) as conn:
        rows = {r["item_id"]: r for r in conn.execute(
            "SELECT item_id, title, doc_type, keep, year, board, triage_by FROM doc_catalog WHERE source='documentcenter'")}
        assert set(rows) == {4, 5, 7, 8}
        assert rows[4]["doc_type"] == "plan" and rows[4]["keep"] and rows[4]["year"] == 2019
        assert conn.execute("SELECT high_value FROM doc_catalog WHERE item_id=4 AND source='documentcenter'").fetchone()["high_value"]
        assert rows[7]["doc_type"] == "image" and rows[7]["keep"] is False
        assert rows[5]["doc_type"] is None and rows[5]["triage_by"] is None   # left for the model
        arch = conn.execute("SELECT count(*) n, min(collection) c FROM doc_catalog WHERE source='archive'").fetchone()
        assert arch == {"n": 10, "c": "Select Board - Annual Town Reports"}

    # Second run: backfill continues at 2, 1; ID 4 was deleted on the site meanwhile (seen by a recheck later).
    site2 = FakeSite({k: v for k, v in TITLES.items()})
    run_town(settings, town, http=site2, today=date(2026, 12, 9), sources=["documents"])
    with db.connect(settings.database_url) as conn:
        ids = {r["item_id"] for r in conn.execute("SELECT item_id FROM doc_catalog WHERE source='documentcenter'")}
        assert ids == {1, 2, 4, 5, 7, 8}
        assert db.get_state(conn, town.slug, "documents", "backfill_next") == 0

        # Model hand-off: export the untriaged titles, import a triage file back.
        paths = export_untriaged(conn, town.slug, tmp_path)
        batch = json.loads(paths[0].read_text())
        keys = [r["key"] for r in batch["rows"]]
        assert keys == ["documentcenter:2", "documentcenter:5"]
        assert "instructions" in batch and batch["output_file"] == "triage-out-001.json"
        out = tmp_path / "triage-out-001.json"
        out.write_text(json.dumps({"rows": [
            {"key": "documentcenter:2", "doc_type": "plan", "keep": True, "high_value": True, "board": "select-board", "year": 2027, "note": None},
            {"key": "documentcenter:5", "doc_type": "flyer", "keep": False, "board": None, "year": None, "note": "a pizza ad"},
            {"key": "documentcenter:99", "doc_type": "plan", "keep": True, "board": None, "year": None, "note": None},
        ]}))
        res = import_triage(conn, town.slug, out, by="model:claude-haiku")
        conn.commit()
        assert res["imported"] == 2 and len(res["errors"]) == 1
        row = conn.execute("SELECT doc_type, keep, high_value, triage_by FROM doc_catalog WHERE item_id=2 AND source='documentcenter'").fetchone()
        assert row == {"doc_type": "plan", "keep": True, "high_value": True, "triage_by": "model:claude-haiku"}
        assert conn.execute("SELECT high_value FROM doc_catalog WHERE item_id=5 AND source='documentcenter'").fetchone()["high_value"] is False
        assert export_untriaged(conn, town.slug, tmp_path / "again") == []


def test_backfill_stops_at_min_id(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    src = next(s for s in town.sources if s.id == "documents")
    src.__pydantic_extra__.update({"highest_known_id": 6, "new_gap": 3, "backfill_per_run": 10, "min_id": 4, "archive": False})
    site = FakeSite(dict(TITLES))
    run_town(settings, town, http=site, today=date(2026, 12, 8), sources=["documents"])
    assert site.peeks == [7, 8, 9, 10, 11, 6, 5, 4]
    with db.connect(settings.database_url) as conn:
        act = db.get_state(conn, town.slug, "documents", "activity")
        # newest first, empty IDs included, each tagged with its step
        assert [(c["id"], c["result"], c["step"]) for c in act["checks"]][:4] == [
            (4, "new", "listing"), (5, "new", "listing"), (6, "missing", "listing"), (11, "missing", "new files")]
        assert act["checks"][0]["title"] == "Open Space and Recreation Plan 2019"
        assert act["step"] == "listing" and act["info"]["floor"] == 4


def test_fetch_reads_kept_rows_and_links_duplicates(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    src = next(s for s in town.sources if s.id == "documents")
    src.__pydantic_extra__.update({"highest_known_id": 8, "new_gap": 2, "backfill_per_run": 10, "min_id": 1,
                                   "archive": False, "fetch_per_run": 0})
    site = FakeSite(dict(TITLES))
    run_town(settings, town, http=site, today=date(2026, 12, 8), sources=["documents"])
    budget = (FX / "southborough_fy24_budget.pdf").read_bytes()
    with db.connect(settings.database_url) as conn:
        # 4: plan (must-read by rule), 8: plan, 2: marked keep by hand, 1: kept but now deleted on the site
        conn.execute("UPDATE doc_catalog SET keep=true WHERE item_id IN (1, 2) AND source='documentcenter'")
        # 2 is the same file another source already stored
        db.upsert_document(conn, town.slug, source_id="annual-reports", kind="town_doc", external_key="towndoc:x",
                           url="https://example.org/other.pdf", content_hash=__import__("hashlib").sha256(budget).hexdigest(),
                           body="budget", title="Budget")
        conn.commit()

    src.__pydantic_extra__.update({"fetch_per_run": 10})
    site2 = FakeSite(dict(TITLES))
    site2.routes.update({
        f"{BASE}/DocumentCenter/View/4/{TITLES[4]}": ("application/pdf", (FX / "southborough_tax_rate_history.pdf").read_bytes()),
        f"{BASE}/DocumentCenter/View/8/{TITLES[8]}": ("text/html", b"<html>not a pdf</html>"),
        f"{BASE}/DocumentCenter/View/2/{TITLES[2]}": ("application/pdf", budget),
    })
    r = run_town(settings, town, http=site2, today=date(2026, 12, 9), sources=["documents"])
    assert r["errors"] == [], r["errors"]
    with db.connect(settings.database_url) as conn:
        rows = {x["item_id"]: x for x in conn.execute(
            "SELECT item_id, status, document_id, fetch_status, fetch_note FROM doc_catalog WHERE source='documentcenter'")}
        assert rows[4]["fetch_status"] == "read" and rows[4]["document_id"]
        doc = conn.execute("SELECT kind, source_id, meta, chars FROM documents WHERE id=%s", (rows[4]["document_id"],)).fetchone()
        assert doc["kind"] == "catalog_doc" and doc["chars"] > 100
        assert doc["meta"]["high_value"] is True and doc["meta"]["catalog"]["doc_type"] == "plan"
        assert (settings.data_dir / doc["meta"]["original_pdf"]).exists()      # must-read keeps the original
        assert rows[8]["fetch_status"] == "skipped" and "not a PDF" in rows[8]["fetch_note"]
        assert rows[2]["fetch_status"] == "linked"
        assert rows[1]["status"] == "gone" and rows[1]["fetch_status"] is None
        # Nothing left to fetch: a third run downloads nothing.
    site3 = FakeSite(dict(TITLES))
    run_town(settings, town, http=site3, today=date(2026, 12, 10), sources=["documents"])
    assert not [c for c in site3.calls if "/View/" in c]


def test_close_interrupted_runs(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town, settings.towns_dir)
        conn.execute("INSERT INTO runs (town_slug, trigger, sources) VALUES (%s, 'cli', '{documents}')", (town.slug,))
        assert db.close_interrupted_runs(conn) == 1
        row = conn.execute("SELECT status, errors FROM runs ORDER BY id DESC LIMIT 1").fetchone()
        assert row["status"] == "failed" and "interrupted" in row["errors"][0]["error"]


def _documents(town, **opts):
    src = next(s for s in town.sources if s.id == "documents")
    src.__pydantic_extra__.update({"highest_known_id": 8, "new_gap": 2, "backfill_per_run": 10, "min_id": 1,
                                   "archive": False, "fetch_per_run": 0, **opts})
    return src


def test_stop_ends_a_catalog_run_and_keeps_its_place(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    _documents(town)

    class StopAfter(FakeSite):
        def peek(self, url):
            if len(self.peeks) == 4:   # someone presses Stop on the admin page
                with db.connect(settings.database_url) as c:
                    db.set_state(c, town.slug, "documents", "stop_requested", True)
                    c.commit()
            return super().peek(url)

    site = StopAfter(dict(TITLES))
    r = run_town(settings, town, http=site, today=date(2026, 12, 8), sources=["documents"])
    assert r["errors"] == [] and r["counts"]["documents:stopped"] == 1
    assert site.peeks == [9, 10, 8, 7, 6]       # new scan, then backfill 8, 7, 6; Stop pressed during the 5th request
    with db.connect(settings.database_url) as conn:
        assert db.get_state(conn, town.slug, "documents", "stage") == "stopped"
        assert db.get_state(conn, town.slug, "documents", "stop_requested") is False
        assert db.get_state(conn, town.slug, "documents", "backfill_next") == 5   # resumes at 5

    site2 = FakeSite(dict(TITLES))
    run_town(settings, town, http=site2, today=date(2026, 12, 9), sources=["documents"])
    assert site2.peeks[2:] == [5, 4, 3, 2, 1]


def test_second_catalog_run_leaves_it_alone(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    _documents(town)
    with db.connect(settings.database_url) as other:   # another process holds the catalog
        db.sync_town(other, town, settings.towns_dir)
        other.execute("SELECT pg_advisory_lock(hashtext(%s))", (f"catalog:{town.slug}:documents",))
        site = FakeSite(dict(TITLES))
        r = run_town(settings, town, http=site, today=date(2026, 12, 8), sources=["documents"])
        assert site.peeks == [] and r["counts"]["documents:busy"] == 1 and r["errors"] == []
