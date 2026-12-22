"""Document catalog against a real Postgres with a fake site. Skipped when Postgres isn't reachable."""
from __future__ import annotations

import json
from datetime import date

from towndigest import catalog, db, ocrqueue
from towndigest.catalog import export_untriaged, import_triage
from towndigest.config import load_town
from towndigest.http import FetchError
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
        self.folders: dict[int, list[tuple[int, str, bool]]] = {}   # folder id -> subfolders
        self.folder_docs: dict[int, list[dict]] = {}                # folder id -> Document Center JSON rows
        self.posts: list[tuple[str, dict]] = []

    def post_json(self, url, payload):
        self.posts.append((url, payload))
        if url == BASE + catalog.FOLDER_TREE_PATH:
            kids = self.folders.get(int(payload["value"]), [])
            return {"Data": [{"Text": t, "Value": str(i), "LoadOnDemand": sub, "ParentID": payload["value"], "Children": None}
                             for i, t, sub in kids], "expKeys": ["1"]}
        if url == BASE + catalog.FOLDER_DOCS_PATH:
            docs = self.folder_docs.get(payload["folderId"], [])
            size, page = payload["rowsPerPage"], payload["pageNumber"]
            return {"Documents": docs[(page - 1) * size: page * size], "TotalCount": len(docs), "TotalPublishedCount": len(docs)}
        raise FetchError(f"HTTP 404 for {url}")

    def peek(self, url):
        i = int(url.rsplit("/", 1)[1])
        self.peeks.append(i)
        if i in self.titles:
            return 301, f"{BASE}/DocumentCenter/View/{i}/{self.titles[i]}?bidId="
        return 404, None


TITLES = {1: "Police-Logs-11-30-2026", 2: "FY27-Select-Board-Goalspdf", 4: "Open-Space-and-Recreation-Plan-2019pdf",
          5: "Dominos-Pizza-Presentation", 7: "Bluebirdjpg", 8: "Water-Master-Plan-1996pdf"}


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
        assert rows[5]["doc_type"] is None and rows[5]["triage_by"] is None   # no extension, but the title looks like a document: left for the model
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
    src.__pydantic_extra__.update({"highest_known_id": 6, "new_gap": 3, "backfill_per_run": 10, "min_id": 4, "archive": False,
                                   "fetch_per_run": 0})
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
        # Downloaded into the read queue; nothing read yet.
        assert conn.execute("SELECT fetch_status FROM doc_catalog WHERE item_id=4 AND source='documentcenter'"
                            ).fetchone()["fetch_status"] == "queued"
        job = conn.execute("SELECT status, priority, pdf_path FROM ocr_jobs WHERE ref_item_id=4").fetchone()
        assert job["status"] == "queued" and job["priority"] == ocrqueue.HIGH_VALUE_PRIORITY
        assert (settings.data_dir / job["pdf_path"]).exists()
    assert ocrqueue.run_worker(settings, jobs=2, page_threads=2, once=True) == {"read": 1}
    with db.connect(settings.database_url) as conn:
        assert not (settings.data_dir / job["pdf_path"]).exists()              # the queued copy is gone once read
        assert conn.execute("SELECT status FROM ocr_jobs WHERE ref_item_id=4").fetchone()["status"] == "done"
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


def _jdoc(i: int, name: str, slug: str, desc: str | None = None, ftype: str = "pdf") -> dict:
    return {"ID": i, "DisplayName": name, "Description": desc, "FileType": ftype, "FileSize": 120,
            "LastModifiedDateString": "Dec 17, 2025", "URL": f"/DocumentCenter/View/{i}/{slug}"}


def _folder_site() -> FakeSite:
    site = FakeSite(dict(TITLES))
    site.folders = {1: [(118, "Boards & Committees", True), (432, "Benefits", False)],
                    118: [(190, "Planning Board", True)], 190: [(191, "Minutes", False)]}
    site.folder_docs = {
        432: [_jdoc(2, "FY27 Select Board Goals", "FY27-Select-Board-Goals", "Goals the Select Board adopted for FY27")],
        190: [_jdoc(4, "Open Space & Recreation Plan (2019)", "Open-Space-and-Recreation-Plan-2019",
                    "The 2019 update of the town's open space plan")],
        # 9 and 10 are filed but above anything the ID probe has reached; two pages at a page size of 1
        191: [_jdoc(9, "November 4, 2026", "November-4-2026"), _jdoc(10, "Site Walk Notes", "Site-Walk-Notes")],
    }
    return site


def test_folder_walk_names_files_and_their_boards(settings, monkeypatch):  # noqa: F811
    monkeypatch.setattr(catalog, "FOLDER_PAGE_SIZE", 1)
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    src = next(s for s in town.sources if s.id == "documents")
    src.__pydantic_extra__.update({"highest_known_id": 6, "new_gap": 2, "backfill_per_run": 10, "min_id": 1,
                                   "archive": False, "folders_per_run": 50})
    site = _folder_site()
    r = run_town(settings, town, http=site, today=date(2026, 12, 8), sources=["documents"])
    assert r["errors"] == [], r["errors"]
    # Breadth first: root, Boards & Committees, Benefits (no subfolders: no tree request), Planning Board, Minutes x2 pages
    assert [(u.rsplit("/", 1)[1].split("?")[0], p.get("value") or p.get("folderId")) for u, p in site.posts] == [
        ("_AjaxLoadingReact", "1"), ("Document_AjaxBinding", 1), ("_AjaxLoadingReact", "118"), ("Document_AjaxBinding", 118),
        ("Document_AjaxBinding", 432), ("_AjaxLoadingReact", "190"), ("Document_AjaxBinding", 190),
        ("Document_AjaxBinding", 191), ("Document_AjaxBinding", 191)]
    # The probe starts above the highest listed ID
    assert site.peeks[:2] == [11, 12]

    with db.connect(settings.database_url) as conn:
        rows = {x["item_id"]: x for x in conn.execute(
            """SELECT item_id, title, description, folder_path, board, doc_type, file_kb, modified_on, listed_at, url
                 FROM doc_catalog WHERE source='documentcenter'""")}
        assert rows[9]["folder_path"] == "Boards & Committees / Planning Board / Minutes"
        assert rows[9]["board"] == "planning-board" and rows[9]["doc_type"] == "minutes"   # rule on the folder name
        assert rows[9]["modified_on"] == date(2025, 12, 17) and rows[9]["file_kb"] == 120
        assert rows[10]["board"] == "planning-board" and rows[10]["url"] == f"{BASE}/DocumentCenter/View/10/Site-Walk-Notes"
        # The probe saw 4 too (slug Open-Space-and-Recreation-Plan-2019pdf): it keeps the listing's display name
        assert rows[4]["title"] == "Open Space & Recreation Plan (2019)" and rows[4]["doc_type"] == "plan"
        assert rows[4]["description"] == "The 2019 update of the town's open space plan"
        assert rows[2]["folder_path"] == "Benefits" and rows[2]["board"] == "select-board"   # folder names no board: title does
        assert rows[1]["listed_at"] is None   # only the probe knows 1 (not filed in a public folder)
        assert db.get_state(conn, town.slug, "documents", "folder_walk") is None
        assert db.get_state(conn, town.slug, "documents", "folder_walk_last") == {"folders": 5, "files": 4}

        paths = export_untriaged(conn, town.slug, settings.data_dir / "triage")
        batch = {r["key"]: r for r in json.loads(paths[0].read_text())["rows"]}
        assert batch["documentcenter:2"]["description"] == "Goals the Select Board adopted for FY27"
        assert batch["documentcenter:2"]["collection"] == "Benefits"
        assert "documentcenter:10" not in batch   # sorted by the minutes rule from its folder name

    # Within folder_walk_days the next run does not walk again
    site2 = _folder_site()
    run_town(settings, town, http=site2, today=date(2026, 12, 9), sources=["documents"])
    assert site2.posts == []


def test_folder_walk_resumes_and_survives_a_changed_site(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    src = next(s for s in town.sources if s.id == "documents")
    src.__pydantic_extra__.update({"highest_known_id": 6, "new_gap": 1, "backfill_per_run": 0, "recheck_per_run": 0,
                                   "archive": False, "folders_per_run": 2})
    site = _folder_site()
    run_town(settings, town, http=site, today=date(2026, 12, 8), sources=["documents"])
    with db.connect(settings.database_url) as conn:
        walk = db.get_state(conn, town.slug, "documents", "folder_walk")
        assert walk["folders"] == 2 and [q[0] for q in walk["queue"]] == [432, 190]
    site2 = _folder_site()
    run_town(settings, town, http=site2, today=date(2026, 12, 8), sources=["documents"])
    assert site2.posts[0][1] == catalog.folder_docs_request(432)   # carries on with Benefits

    # The listing endpoints stop answering JSON: the run notes it and the ID probe still runs.
    with db.connect(settings.database_url) as conn:
        db.set_state(conn, town.slug, "documents", "folder_walk", None)
        db.set_state(conn, town.slug, "documents", "folder_walk_done", None)
        conn.commit()
    site3 = _folder_site()

    def broken(url, payload):
        raise FetchError(f"POST {url}: not JSON (text/html)")
    site3.post_json = broken
    r = run_town(settings, town, http=site3, today=date(2026, 12, 9), sources=["documents"])
    assert any("folder listing failed" in str(e) for e in r["errors"]), r["errors"]
    assert site3.peeks


def test_fetch_can_read_inline_without_an_ocr_service(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    _documents(town)
    run_town(settings, town, http=FakeSite(dict(TITLES)), today=date(2026, 12, 8), sources=["documents"])
    _documents(town, fetch_per_run=5, ocr_inline=True)
    site = FakeSite(dict(TITLES))
    site.routes[f"{BASE}/DocumentCenter/View/4/{TITLES[4]}"] = (
        "application/pdf", (FX / "southborough_tax_rate_history.pdf").read_bytes())
    site.routes[f"{BASE}/DocumentCenter/View/8/{TITLES[8]}"] = ("text/html", b"<html></html>")
    run_town(settings, town, http=site, today=date(2026, 12, 9), sources=["documents"])
    with db.connect(settings.database_url) as conn:
        row = conn.execute("SELECT fetch_status, document_id FROM doc_catalog WHERE item_id=4 AND source='documentcenter'").fetchone()
        assert row["fetch_status"] == "read" and row["document_id"]


def _job(conn, settings, item_id, *, high=False, data=b"%PDF-1.4 fake"):
    h = __import__("hashlib").sha256(data + str(item_id).encode()).hexdigest()
    conn.execute("""INSERT INTO doc_catalog (town_slug, source, item_id, url, title, keep, high_value)
                    VALUES ('southborough-ma', 'documentcenter', %s, 'u', 't', true, %s)""", (item_id, high))
    return ocrqueue.enqueue(conn, settings.data_dir, "southborough-ma", source_id="documents", ref_source="documentcenter",
                            ref_item_id=item_id, data=data, content_hash=h, url=f"u/{item_id}", content_type="application/pdf",
                            title=f"file {item_id}", high_value=high, meta={})


def test_queue_claims_by_priority_without_double_taking(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town, settings.towns_dir)
        a, b, c = _job(conn, settings, 1), _job(conn, settings, 2, high=True), _job(conn, settings, 3)
        conn.commit()
    with db.connect(settings.database_url) as c1, db.connect(settings.database_url) as c2:
        first = ocrqueue.claim(c1, "w1")
        second = ocrqueue.claim(c2, "w2")
        third = ocrqueue.claim(c1, "w1")
        assert [first["id"], second["id"], third["id"]] == [b, a, c]   # must-read first, then oldest
        assert ocrqueue.claim(c2, "w2") is None
        # w1 shuts down: its jobs go back, and the attempt does not count.
        assert ocrqueue.release(c1, "w1") == 2
        again = ocrqueue.claim(c2, "w2")
        assert again["id"] == b and again["attempts"] == 1


def test_enqueue_twice_keeps_one_open_job(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town, settings.towns_dir)
        j = _job(conn, settings, 1)
        h = conn.execute("SELECT content_hash FROM ocr_jobs WHERE id=%s", (j,)).fetchone()["content_hash"]
        again = ocrqueue.enqueue(conn, settings.data_dir, "southborough-ma", source_id="documents",
                                 ref_source="documentcenter", ref_item_id=1, data=b"%PDF-1.4 fake", content_hash=h,
                                 url="u/1", content_type=None, title="file 1", high_value=False, meta={})
        assert again == j and conn.execute("SELECT count(*) n FROM ocr_jobs").fetchone()["n"] == 1


def test_expired_lease_is_retaken_then_given_up(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town, settings.towns_dir)
        j = _job(conn, settings, 1)
        conn.commit()
        for k in range(ocrqueue.MAX_ATTEMPTS):
            got = ocrqueue.claim(conn, f"w{k}")
            assert got["id"] == j and got["attempts"] == k + 1
            # the worker dies mid-read: its lease runs out
            conn.execute("UPDATE ocr_jobs SET lease_until=now() - interval '1 second' WHERE id=%s", (j,))
            conn.commit()
        assert ocrqueue.claim(conn, "w9") is None
        assert conn.execute("SELECT status FROM ocr_jobs WHERE id=%s", (j,)).fetchone()["status"] == "error"
        row = conn.execute("SELECT fetch_status, fetch_tries FROM doc_catalog WHERE item_id=1").fetchone()
        assert row["fetch_status"] == "error" and row["fetch_tries"] >= ocrqueue.MAX_ATTEMPTS   # not downloaded again


def test_a_broken_pdf_is_retried_then_marked_failed(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town, settings.towns_dir)
        _job(conn, settings, 1, data=b"%PDF-1.4 not really a pdf")
        conn.commit()
    counts = ocrqueue.run_worker(settings, jobs=1, once=True)
    assert counts == {"requeued": ocrqueue.MAX_ATTEMPTS - 1, "error": 1}
    with db.connect(settings.database_url) as conn:
        assert conn.execute("SELECT fetch_status FROM doc_catalog WHERE item_id=1").fetchone()["fetch_status"] == "error"
        assert conn.execute("SELECT count(*) n FROM ocr_workers").fetchone()["n"] == 0    # workers sign off


def test_retriage_spares_files_already_read(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town, settings.towns_dir)
        for i, title in ((1, "Gift Flyer"), (2, "Noise Flyer"), (3, "Email Flyer"), (4, "Dog Flyer"), (5, "Master Plan")):
            catalog.upsert_entry(conn, town.slug, source="documentcenter", item_id=i, url=f"{BASE}/{i}", slug=None, title=title, ext="pdf")
        # as an earlier version of the rules sorted them; 2 was read, 3 is in the read queue, 4 was decided by a person
        conn.execute("UPDATE doc_catalog SET keep=true WHERE item_id < 5")
        doc, _ = db.upsert_document(conn, town.slug, source_id="documents", kind="catalog_doc", external_key="c:2",
                                    url=f"{BASE}/2", content_hash="2", body="x", title="Noise Flyer")
        conn.execute("UPDATE doc_catalog SET document_id=%s WHERE item_id=2", (doc,))
        conn.execute("UPDATE doc_catalog SET fetch_status='queued' WHERE item_id=3")
        conn.execute("UPDATE doc_catalog SET triage_by='human' WHERE item_id=4")
        keeps = lambda: {r["item_id"]: r["keep"] for r in conn.execute("SELECT item_id, keep FROM doc_catalog")}
        r = catalog.retriage(conn, town.slug, dry_run=True)
        assert [m["title"] for m in r["keep_changes"]] == ["Gift Flyer"] and r["already_read_left_alone"] == 2
        assert keeps()[1] is True
        catalog.retriage(conn, town.slug)
        assert keeps() == {1: False, 2: True, 3: True, 4: True, 5: True}


def test_post_link_brings_back_a_routine_file(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town, settings.towns_dir)
        post, _ = db.upsert_document(conn, town.slug, source_id="news-flash", kind="town_post", external_key="town_post:1",
                                     url=f"{BASE}/p", content_hash="p", body="x", title="Post")
        for i, title in ((1, "Tobacco Regulations"), (2, "Holiday Flyer"), (3, "Noise Policy")):
            catalog.upsert_entry(conn, town.slug, source="documentcenter", item_id=i, url=f"{BASE}/{i}", slug=None, title=title, ext="pdf")
        conn.execute("UPDATE doc_catalog SET triage_by='human', keep=false, search_only=false WHERE item_id=3")
        for i in (1, 2, 3):
            catalog.link_from_post(conn, town.slug, i, post)
        catalog.retriage(conn, town.slug)       # and the rules leave it that way
        assert {r["item_id"]: r["keep"] for r in conn.execute("SELECT item_id, keep FROM doc_catalog")} == {1: True, 2: False, 3: False}
        assert not conn.execute("SELECT search_only FROM doc_catalog WHERE item_id=1").fetchone()["search_only"]


def test_spreadsheets_are_not_downloaded(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    src = next(s for s in town.sources if s.id == "documents")
    src.__pydantic_extra__.update({"highest_known_id": 1, "new_gap": 1, "backfill_per_run": 1, "min_id": 1, "archive": False,
                                   "fetch_per_run": 5})
    site = FakeSite({1: "FY27-Budget-Detailxlsx"})
    r = run_town(settings, town, http=site, today=date(2026, 12, 8), sources=["documents"])
    assert r["errors"] == [] and not [c for c in site.calls if "/View/" in c]
    with db.connect(settings.database_url) as conn:
        row = conn.execute("SELECT keep, fetch_status, fetch_note FROM doc_catalog WHERE item_id=1").fetchone()
        assert row["keep"] and row["fetch_status"] == "skipped" and ".xlsx" in row["fetch_note"]
