"""News Flash posts and the files they link to; Word and PowerPoint files in the read queue."""
from __future__ import annotations

import io
import zipfile
from datetime import date

import pytest

from towndigest import catalog, db, ocrqueue, office, sweep
from towndigest.adapters.civicplus_newsflash import (ARCHIVE_PATH, classify_link, parse_archive, parse_list, parse_post,
                                                     post_url, unwrap)
from towndigest.config import load_town
from towndigest.runner import run_town
from test_catalog_db import FakeSite
from test_collect_db import FX, ROOT, settings  # noqa: F401 - pytest fixture

WWW = "https://www.southboroughma.gov"
BASE = "https://southboroughma.gov"
REPORT = "Town-of-Southborough---Governance-Study---Final-Report-1218docx"


def fx(name: str) -> str:
    return (FX / name).read_text()


def docx(text: str) -> bytes:
    """A Word file LibreOffice can open."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/'
                   'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.'
                   'wordprocessingml.document.main+xml"/></Types>')
        z.writestr("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/'
                   'relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
                   'relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr("word/document.xml", '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/'
                   f'wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>')
    return buf.getvalue()


DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


# ---------------- parsing ----------------

def test_list_and_archive():
    assert sorted(parse_list(fx("newsflash_list.html"))) == [538, 563, 573, 579, 580]
    rows = parse_archive(fx("newsflash_archive.html"))
    assert rows[0] == (575, date(2026, 12, 22)) and (578, date(2026, 12, 19)) in rows   # the category row is left out
    assert len(rows) == 6


def test_post_with_a_viewer_link():
    p = parse_post(fx("newsflash_post.html"), WWW)
    assert p["title"] == "Town of Southborough Governance Study – Final Report Now Available"
    assert p["category"] == "Home Page News and Notifications" and p["posted"] == date(2026, 12, 21)
    assert p["text"].endswith("Town of Southborough - Governance Study") and "Related News" not in p["text"]
    assert "December 15, 2026" in p["text"] and not p["archived"]
    [link] = p["links"]
    assert link["kind"] == "document" and link["item_id"] == 6647
    assert link["url"] == f"{WWW}/DocumentCenter/View/6647/{REPORT}"


def test_archived_and_summary_only_posts():
    p = parse_post(fx("newsflash_post_archived.html"), WWW)
    assert p["archived"] and p["title"] == "Road Closures - Oak Hill & Richards" and p["posted"] == date(2026, 12, 10)
    assert "original article was published" not in p["text"]
    assert [x["item_id"] for x in p["links"]] == [6635, 6634]          # one href carries a stray quote mark
    assert p["taken_down"] == date(2026, 12, 22)
    # The "Additional Info" link sits outside the article's text; links to other posts are navigation.
    more = fx("newsflash_post_archived.html").replace("</main>", '<div><a href="/DocumentCenter/View/7/Guide">Additional Info</a>'
                                                      '<a href="/m/newsflash/Archive">View Archived News</a></div></main>')
    assert [x["item_id"] for x in parse_post(more, WWW)["links"]] == [6635, 6634, 7]
    s = parse_post(fx("newsflash_post_summary_only.html"), WWW)
    assert s["category"] == "Youth and Family Services" and s["text"].startswith("We offer a variety of services")
    assert parse_post("<html><body>Page not found</body></html>", WWW) is None


def test_links():
    assert classify_link("/645/ZBA-Decisions", WWW)["kind"] == "town_page"
    assert classify_link("https://southboroughma.gov/AgendaCenter/ViewFile/Agenda/_12", WWW)["kind"] == "agenda"
    assert classify_link("https://southborough300.org/events/", WWW)["kind"] == "outside"
    assert classify_link("https://evil.example/DocumentCenter/View/12/x", WWW)["kind"] == "outside"
    for no in ("mailto:a@b.gov", "tel:508", "#top", "", "javascript:alert(1)"):
        assert classify_link(no, WWW) is None
    assert unwrap("https://docs.google.com/viewer?url=https%3A%2F%2Fa.gov%2Fx.pdf") == "https://a.gov/x.pdf"
    assert unwrap("https://view.officeapps.live.com/op/view.aspx?src=javascript:1").startswith("https://view.")


def test_office_kind():
    assert office.office_kind(DOCX, docx("x")) == "docx"
    assert office.office_kind("application/msword", office._OLE + b"x") == "doc"
    assert office.office_kind("application/vnd.ms-excel", office._OLE + b"x") is None
    assert office.office_kind("application/zip", b"PK\x03\x04broken") is None
    assert not office.is_readable("image/png", b"\x89PNG") and office.is_readable("", b"%PDF-1.4")
    with pytest.raises(office.OfficeError, match="not a PDF"):
        office.as_pdf("image/png", b"\x89PNG")


@pytest.mark.skipif(office.soffice() is None, reason="LibreOffice not installed")
def test_word_file_becomes_a_pdf():
    from towndigest.textutil import extract_pdf

    pdf, kind = office.as_pdf(DOCX, docx("The study recommends 24 boards."))
    assert kind == "docx" and "The study recommends 24 boards." in extract_pdf(pdf).text


# ---------------- collecting ----------------

def _town(**news):
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    src = {s.id: s for s in town.sources}
    src["news-flash"].__pydantic_extra__.update({"archive_since": None, **news})
    src["documents"].__pydantic_extra__.update({"highest_known_id": 6640, "new_gap": 5, "backfill_per_run": 0, "archive": False,
                                                "recheck_per_run": 0, "folder_walk": False, "fetch_per_run": 0})
    return town


def _site(titles: dict[int, str], body: bytes, *, listed=(579,)) -> FakeSite:
    site = FakeSite(titles)
    site.routes.update({
        f"{WWW}/m/newsflash": ("text/html", "".join(f'<a href="/m/newsflash/Home/Detail/{i}">x</a>' for i in listed).encode()),
        post_url(WWW, 579): ("text/html", fx("newsflash_post.html").encode()),
        post_url(WWW, 575): ("text/html", fx("newsflash_post_archived.html").encode()),
        **{f"{BASE}/DocumentCenter/View/{i}/{t}": (DOCX, body + bytes([i % 256])) for i, t in titles.items()},
    })
    return site


def _catalog(conn) -> dict[int, dict]:
    return {r["item_id"]: r for r in conn.execute("SELECT * FROM doc_catalog WHERE source='documentcenter'")}


@pytest.fixture
def no_libreoffice(monkeypatch):
    """Convert by handing back a real PDF, whatever is installed."""
    monkeypatch.setattr(office, "to_pdf", lambda data, kind: (FX / "southborough_vacancies_2026-08-06.pdf").read_bytes())


def test_linked_report_is_read_first_and_older_uploads_set_aside(settings, no_libreoffice):  # noqa: F811
    town = _town()
    site = _site({6644: REPORT, 6646: REPORT, 6647: REPORT}, docx("final"))
    r = run_town(settings, town, http=site, today=date(2026, 12, 22), sources=["documents", "news-flash"])
    assert r["errors"] == []
    with db.connect(settings.database_url) as conn:
        post = conn.execute("SELECT * FROM documents WHERE kind='town_post'").fetchone()
        assert post["published_at"].astimezone().date() in (date(2026, 12, 20), date(2026, 12, 21))
        assert post["meta"]["category"] == "Home Page News and Notifications" and post["meta"]["links"][0]["item_id"] == 6647
        rows = _catalog(conn)
        assert rows[6647]["linked_by"] == post["id"] and rows[6647]["fetch_status"] == "queued"
        assert rows[6644]["superseded_by"] == rows[6646]["superseded_by"] == 6647
        assert conn.execute("SELECT priority FROM ocr_jobs").fetchall() == [{"priority": ocrqueue.FIRST_PRIORITY}]
    assert ocrqueue.run_worker(settings, jobs=1, page_threads=1, once=True) == {"read": 1}
    with db.connect(settings.database_url) as conn:
        doc = conn.execute("SELECT * FROM documents WHERE kind='catalog_doc'").fetchone()
        assert doc["published_at"] == post["published_at"]
        assert doc["meta"]["converted_from"] == "docx" and doc["body"].startswith("--- page 1 ---")
        assert (settings.data_dir / doc["meta"]["original_pdf"]).read_bytes().startswith(b"%PDF")

    # The next night: nothing new, and the older uploads stay out even with nightly reading on.
    next(s for s in town.sources if s.id == "documents").__pydantic_extra__["fetch_per_run"] = 25
    r = run_town(settings, town, http=site, today=date(2026, 12, 23), sources=["documents", "news-flash"])
    assert r["errors"] == [] and r["new_items"] == 0
    assert len([c for c in site.calls if "/DocumentCenter/View/" in c]) == 1


def test_older_upload_already_read_leaves_search(settings, no_libreoffice):  # noqa: F811
    """The usual order: the drafts are read the night they are uploaded, the post comes days later."""
    town = _town()
    docs = next(s for s in town.sources if s.id == "documents")
    docs.__pydantic_extra__.update({"fetch_per_run": 25, "new_gap": 10})
    site = _site({6646: REPORT}, docx("draft"))
    run_town(settings, town, http=site, today=date(2026, 12, 19), sources=["documents"])
    ocrqueue.run_worker(settings, jobs=1, page_threads=1, once=True)
    with db.connect(settings.database_url) as conn:
        sweep.index_new(conn, town.slug)
        old = _catalog(conn)[6646]["document_id"]
        assert conn.execute("SELECT count(*) n FROM doc_chunks WHERE document_id=%s", (old,)).fetchone()["n"]
    site = _site({6646: REPORT, 6647: REPORT}, docx("final"))
    run_town(settings, town, http=site, today=date(2026, 12, 22), sources=["documents", "news-flash"])
    ocrqueue.run_worker(settings, jobs=1, page_threads=1, once=True)
    with db.connect(settings.database_url) as conn:
        new = _catalog(conn)[6647]["document_id"]
        assert new != old
        assert conn.execute("SELECT meta->>'superseded_by' s FROM documents WHERE id=%s", (old,)).fetchone()["s"] == str(new)
        assert not conn.execute("SELECT count(*) n FROM doc_chunks WHERE document_id=%s", (old,)).fetchone()["n"]


def test_a_different_file_with_the_same_name_is_put_back(settings):  # noqa: F811
    town = _town()
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town, settings.towns_dir)
        for i, body in ((10, "sewer pipes and manholes on Main Street"), (12, "library trustees annual book budget")):
            catalog.upsert_entry(conn, town.slug, source="documentcenter", item_id=i, url=f"{BASE}/{i}", slug="Annual-Studypdf",
                                 title="Annual Study", ext="pdf")
            doc, _ = db.upsert_document(conn, town.slug, source_id="documents", kind="catalog_doc", external_key=f"c:{i}",
                                        url=f"{BASE}/{i}", content_hash=str(i), body=body, title="Annual Study")
            conn.execute("UPDATE doc_catalog SET document_id=%s WHERE item_id=%s", (doc, i))
        assert catalog.link_from_post(conn, town.slug, 12, doc) == [10]
        assert _catalog(conn)[10]["superseded_by"] is None
        assert not conn.execute("SELECT 1 FROM documents WHERE meta ? 'superseded_by'").fetchone()


def test_link_ahead_of_the_catalog_does_not_skip_files(settings, no_libreoffice):  # noqa: F811
    """News Flash run on its own adds 6647; the catalog's next scan must still find 6641."""
    town = _town()
    site = _site({6640: "Old-Reportpdf", 6641: "Water-Studypdf", 6647: REPORT}, docx("x"))
    run_town(settings, town, http=site, today=date(2026, 12, 21), sources=["documents"])    # finds 6641, stops at the gap
    with db.connect(settings.database_url) as conn:
        assert db.get_state(conn, town.slug, "documents", "scan_top") == 6641
        conn.execute("DELETE FROM doc_catalog WHERE item_id=6641")
        db.set_state(conn, town.slug, "documents", "scan_top", 6640)
        conn.commit()
    run_town(settings, town, http=site, today=date(2026, 12, 22), sources=["news-flash"])
    with db.connect(settings.database_url) as conn:
        assert 6647 in _catalog(conn)
    run_town(settings, town, http=site, today=date(2026, 12, 23), sources=["documents"])
    with db.connect(settings.database_url) as conn:
        assert 6641 in _catalog(conn)


def test_taken_down_and_archive(settings):  # noqa: F811
    town = _town(archive_since="2026-12-20", archive_per_run=1)
    detours = {6634: "261221-RichardsRoadDetourpdf", 6635: "261221-OakHillRoadDetourpdf"}
    site = _site(detours, b"x")
    site.routes[WWW + ARCHIVE_PATH.format(skip=0)] = ("text/html", fx("newsflash_archive.html").encode())
    r = run_town(settings, town, http=site, today=date(2026, 12, 22), sources=["news-flash"])
    assert [e["error"] for e in r["errors"]] == []
    with db.connect(settings.database_url) as conn:
        posts = {p["meta"]["post_id"]: p for p in conn.execute("SELECT * FROM documents WHERE kind='town_post'")}
        assert set(posts) == {579, 575}                     # 578 came down before the cutoff
        assert posts[575]["meta"]["archived_on"] == "2026-12-22" and "archived_on" not in posts[579]["meta"]
        assert db.get_state(conn, town.slug, "news-flash", "archive")["queue"] == []
        assert not conn.execute("SELECT 1 FROM ocr_jobs WHERE ref_item_id IN (6634, 6635)").fetchone()   # detour maps

    # The governance post comes down: kept, and marked.
    site.routes[f"{WWW}/m/newsflash"] = ("text/html", b'<a href="/m/newsflash/Home/Detail/575">x</a>')
    run_town(settings, town, http=site, today=date(2026, 12, 28), sources=["news-flash"])
    with db.connect(settings.database_url) as conn:
        row = conn.execute("SELECT body, meta FROM documents WHERE external_key='town_post:579'").fetchone()
        assert row["meta"]["archived_on"] == "2026-12-28" and "Governance Study" in row["body"]


def test_empty_list_is_an_error_and_marks_nothing(settings):  # noqa: F811
    town = _town()
    run_town(settings, town, http=_site({6647: REPORT}, b"x"), today=date(2026, 12, 22), sources=["news-flash"])
    site = _site({}, b"x", listed=())
    r = run_town(settings, town, http=site, today=date(2026, 12, 23), sources=["news-flash"])
    assert "no posts listed" in r["errors"][0]["error"]
    with db.connect(settings.database_url) as conn:
        assert not conn.execute("SELECT 1 FROM documents WHERE meta ? 'archived_on'").fetchone()
