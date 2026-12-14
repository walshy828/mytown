from __future__ import annotations

import pytest
import yaml
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db, gaps
from towndigest.config import load_town

PLAN = "--- page 1 ---\nCapital Planning Policy\nTo develop and maintain a 10-year capital plan.\n" \
       "--- page 2 ---\nUtility Dump (Highway) (40) (2012) 95,000$   95,000$\nMINI EXCAVATOR 115,000$\n"


def _setup(conn, tmp_path, gap_list):
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    db.sync_town(conn, town)
    doc = db.upsert_document(conn, town.slug, source_id="catalog", kind="town_doc", external_key="cap:1",
                             url="https://t/cap.pdf", content_hash="c1", body=PLAN)
    doc_id = doc if isinstance(doc, int) else conn.execute("SELECT id FROM documents WHERE external_key='cap:1'").fetchone()["id"]
    conn.execute("INSERT INTO topics (town_slug, topic_id, title) VALUES (%s,'capital-plan','Capital plan')", (town.slug,))
    conn.commit()
    d = tmp_path / town.slug
    d.mkdir(parents=True, exist_ok=True)
    for g in gap_list:
        for k in g.get("known", []):
            k["cite"] = {"doc": doc_id, "page": k["cite"]["page"]}
    (d / "gaps.yaml").write_text(yaml.safe_dump({"gaps": gap_list}))
    return town, doc_id


def _gap(**kw):
    return {"key": "capital:ten-year-plan", "what": "What is in the 10-year capital plan?", "who": "cipc",
            "ask": "Could the Committee post it?", "topic_id": "capital-plan", "page": "capital",
            "known": [{"text": "The policy calls for a 10-year capital plan.", "cite": {"page": 1}}], **kw}


def test_from_assets_and_schools():
    a = gaps.from_assets({"departments": [{"id": "facilities", "slug": "facilities", "name": "Facilities",
                                          "gaps": [{"kind": "building", "what": "Town buildings", "fill": ["ask_department"]}]}]})
    assert a[0]["who"] == "facilities-management" and a[0]["page"] == "assets"
    assert a[0]["gap_key"].startswith("assets:facilities:building-")
    assert a[0]["ask"] == "Could the Facilities share a list of its town buildings, with the year and condition of each?"
    s = gaps.from_schools({"algonquin": {"gaps": ["Each town's FY28 assessment: not issued."]}})
    assert s[0]["gap_key"].startswith("algonquin:each-town-s-fy28") and s[0]["who"] == "regional-school-committee"


def test_printed_dollars_reads_trailing_sign():
    assert gaps.printed_dollars("Dump 95,000$ and $1,200 and 19,386,500$") == {95000.0, 1200.0, 19386500.0}


def test_load_check_answer_and_reload(settings, tmp_path):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        bad = _gap(key="capital:bad", known=[{"text": "A truck for $96,000.", "cite": {"page": 2}}])
        town, doc_id = _setup(conn, tmp_path, [_gap(), bad])
        out = gaps.load(conn, town.slug, tmp_path)
        assert out["errors"] == ["capital:bad known[0]: $96,000 is not printed on the cited page"]
        assert not gaps.listing(conn, town.slug)            # nothing loaded while anything fails

        (tmp_path / town.slug / "gaps.yaml").write_text(yaml.safe_dump({"gaps": [
            _gap(known=[{"text": "Policy.", "cite": {"doc": doc_id, "page": 1}}]),
            _gap(key="capital:trucks", what="Truck schedule?",
                 known=[{"text": "A 2012 dump truck was replaced for $95,000.", "cite": {"doc": doc_id, "page": 2}}])]}))
        assert gaps.load(conn, town.slug, tmp_path)["added"] == 2
        assert [g["gap_key"] for g in gaps.listing(conn, town.slug, topic_id="capital-plan")] == \
            ["capital:ten-year-plan", "capital:trucks"]

        with pytest.raises(gaps.GapError):     # an answer needs a cite that exists
            gaps.answer(conn, town.slug, "capital:trucks", text="Posted.", cite={"doc": doc_id, "page": 9}, by="ed")
        gaps.answer(conn, town.slug, "capital:trucks", text="DPW posted it.", cite={"doc": doc_id, "page": 2}, by="ed")
        gaps.add(conn, town.slug, {"what": "Who maintains the fields?", "who": "recreation-commission"}, by="ed")

        # the yaml loses the ten-year gap; the answered one keeps its answer; the editor's gap is left alone
        (tmp_path / town.slug / "gaps.yaml").write_text(yaml.safe_dump({"gaps": [
            _gap(key="capital:trucks", what="Truck schedule?", known=[])]}))
        out = gaps.load(conn, town.slug, tmp_path)
        assert out["dropped"] == 1
        st = {g["gap_key"]: g["status"] for g in gaps.listing(conn, town.slug, status=None)}
        assert st == {"capital:ten-year-plan": "dropped", "capital:trucks": "answered",
                      "recreation-commission:who-maintains-the-fields": "open"}
        assert gaps.get(conn, town.slug, "capital:trucks")["answer"]["text"] == "DPW posted it."
