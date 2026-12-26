"""Topic pictures: found ones wait for an editor, captions are checked, one lead per topic (docs/topic-pictures-design.md)."""
from __future__ import annotations

import base64
import shutil

import pytest
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_curation import TID, _topic_with_summary
from test_uploads import png

from towndigest import db, page_images, topic_pictures as tp, topics

BODY = "--- page 1 ---\nAERIAL PERSPECTIVE\n--- page 2 ---\nParking: 1,894 spaces\n"
WORDS = {"topic_id": TID, "kind": "rendering", "caption": "The store and its parking lot from above", "credit": "Drawing by the applicant",
         "alt": "A large flat-roofed store beside a full parking lot, with woods around it."}


def _doc(conn, town):
    doc, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="plans", url="https://x/plans",
                                content_hash="p1", body=BODY, title="Plans")
    conn.commit()
    return doc


def _cutter(w=1600, h=900):
    return lambda pdf, page, box: png(w, h + page)


@pytest.fixture
def town_doc(settings, monkeypatch, tmp_path):  # noqa: F811
    monkeypatch.setattr(page_images, "find_pdf", lambda *a, **k: tmp_path / "x.pdf")
    with db.connect(settings.database_url) as conn:
        town, _ = _topic_with_summary(conn)
        yield conn, town, _doc(conn, town), tmp_path


def test_box():
    assert tp.parse_box(None) == [0, 0, 1, 1]
    for bad in ([0, 0, 1], [0.5, 0, 0.2, 1], [0, 0, 1, 1.2], [0, 0, 0.05, 1], ["a", 0, 1, 1]):
        with pytest.raises(ValueError, match="crop"):
            tp.parse_box(bad)


def test_picture_pages_picks_wide_pictures_and_named_ones_first():
    row = "{:4d} 0 image {:5d} {:5d} rgb 3 8 jpeg no 10 0 150 150 1M 10%".format
    listing = "\n".join(["page num type width height", "---", row(1, 2000, 1100), row(2, 300, 200), row(3, 1200, 1500), row(4, 1000, 600), row(5, 2000, 1100)])
    pages = {1: "slide", 4: "Fuel entry perspective", 5: "word " * 200}
    assert [r["page"] for r in tp.picture_pages(listing, pages)] == [4, 1]    # 2 is small, 3 is upright, 5 is a page of text


def test_checks_words_source_and_figures(town_doc):
    conn, town, doc, _ = town_doc
    ok = {**WORDS, "doc": doc, "page": 1}
    assert tp.check(conn, town.slug, ok) == []
    assert tp.check(conn, town.slug, {**ok, "caption": "A lot with 1,894 spaces, seen from above"}) == []
    assert tp.check(conn, town.slug, {**ok, "caption": "A lot with 1,900 spaces, seen from above"}) == [f"not printed in document {doc}: 1900"]
    assert "no page 9" in tp.check(conn, town.slug, {**ok, "page": 9})[0]
    assert "alt text" in tp.check(conn, town.slug, {**ok, "alt": "store"})[0]
    assert "kind must be" in tp.check(conn, town.slug, {**ok, "kind": "stock"})[0]
    assert "no topic" in tp.check(conn, town.slug, {**ok, "topic_id": "nope"})[0]


def test_found_pictures_wait_and_declined_ones_stay_away(town_doc):
    conn, town, doc, data = town_doc
    item = {**WORDS, "doc": doc, "page": 1, "lead": True}
    got = tp.add(conn, town.slug, data, item, author="agent", approved=False, cutter=_cutter())
    status = lambda: conn.execute("SELECT status, is_lead, caption, reviewed_by FROM topic_pictures WHERE id=%s", (got["id"],)).fetchone()  # noqa: E731
    assert status()["status"] == "proposed" and status()["reviewed_by"] is None
    with pytest.raises(ValueError, match="caption"):
        tp.decide(conn, town.slug, {"id": got["id"], "status": "approved", "caption": "x"}, by="ed@x.org")
    tp.decide(conn, town.slug, {"id": got["id"], "status": "declined"}, by="ed@x.org")
    assert tp.add(conn, town.slug, data, item, author="agent", approved=False, cutter=_cutter())["kept"]
    assert status()["status"] == "declined"
    tp.decide(conn, town.slug, {"id": got["id"], "status": "approved", "caption": "The proposed store from above", "lead": True}, by="ed@x.org")
    assert (status()["status"], status()["is_lead"], status()["caption"]) == ("approved", True, "The proposed store from above")


def test_one_lead_and_merge_keeps_the_lead(town_doc):
    conn, town, doc, data = town_doc
    a = tp.add(conn, town.slug, data, {**WORDS, "doc": doc, "page": 1, "lead": True}, author="ed@x.org", approved=True, cutter=_cutter())
    up = {"name": "a.png", "b64": base64.b64encode(png(800, 500)).decode()}
    b = tp.add(conn, town.slug, data, {**WORDS, "upload": up, "lead": True}, author="ed@x.org", approved=True)
    lead = lambda t: [r["id"] for r in conn.execute("SELECT id FROM topic_pictures WHERE is_lead AND topic_id=%s", (t,)).fetchall()]  # noqa: E731
    assert lead(TID) == [b["id"]]
    with pytest.raises(ValueError, match="already has that picture"):
        tp.add(conn, town.slug, data, {**WORDS, "upload": up}, author="ed@x.org", approved=True)
    topics.create_topic(conn, town.slug, {"title": "Other store", "topic_id": "other-store"})
    c = tp.add(conn, town.slug, data, {**WORDS, "topic_id": "other-store", "doc": doc, "page": 2, "lead": True}, author="ed@x.org", approved=True, cutter=_cutter())
    topics.merge_topics(conn, town.slug, TID, "other-store")
    assert lead("other-store") == [c["id"]]
    assert {r["id"] for r in conn.execute("SELECT id FROM topic_pictures WHERE topic_id='other-store'").fetchall()} == {a["id"], b["id"], c["id"]}


def _pdf(rotate: int) -> bytes:
    """A 200 x 400 page, its top left quarter black, stored turned by `rotate`."""
    ink = b"0 g 0 200 100 200 re f"
    objs = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 400]/Rotate %d/Contents 4 0 R>>" % rotate,
            b"<</Length %d>>stream\n%s\nendstream" % (len(ink), ink)]
    return b"%PDF-1.4\n" + b"".join(b"%d 0 obj%s endobj\n" % (i, o) for i, o in enumerate(objs, 1)) + b"trailer<</Root 1 0 R/Size 5>>"


@pytest.mark.skipif(not shutil.which("pdftoppm"), reason="needs poppler")
@pytest.mark.parametrize("rotate, shape", [(0, 0.5), (270, 2.0), (90, 2.0)])
def test_cut_keeps_the_shape_of_a_turned_page(tmp_path, rotate, shape):
    pdf = tmp_path / "p.pdf"
    pdf.write_bytes(_pdf(rotate))
    w, h = page_images.jpeg_size(tp.cut(pdf, 1, [0, 0, 1, 1]))
    assert w / h == pytest.approx(shape, rel=0.01)
    half_w, half_h = page_images.jpeg_size(tp.cut(pdf, 1, [0.5, 0, 1, 1]))
    assert half_w / half_h == pytest.approx(shape / 2, rel=0.01)
