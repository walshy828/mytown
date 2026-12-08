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
