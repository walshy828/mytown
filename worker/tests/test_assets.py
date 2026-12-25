from pathlib import Path

import yaml

from towndigest.assets import build

SRC = Path(__file__).resolve().parents[2] / "towns" / "southborough-ma" / "assets.yaml"


def _dept(**kw):
    return {"town": "t", "as_of": "2026-01-01", "departments": [{"id": "d", "name": "D", "slug": "d", **kw}]}


def test_real_file_is_valid():
    out, errors = build(yaml.safe_load(SRC.read_text()))
    assert errors == []
    assert out["totals"]["assets"] > 0


def test_empty_expected_kind_becomes_gap_with_default_fill():
    out, errors = build(_dept(expects=["vehicle"], assets=[]))
    assert errors == []
    g = out["departments"][0]["gaps"][0]
    assert g["kind"] == "vehicle" and g["state"] == "empty" and g["fill"]


def test_missing_year_counts_as_details_needed():
    a = {"kind": "vehicle", "name": "T1", "what": "Truck", "cite": {"meeting": 1}}
    out, errors = build(_dept(expects=["vehicle"], assets=[a]))
    assert errors == [] and out["totals"]["details_needed"] == 1
    assert out["departments"][0]["gaps"] == []


def test_cite_and_kind_are_required():
    out, errors = build(_dept(expects=["vehicle"], assets=[{"kind": "boat", "name": "X"}]))
    assert any("kind" in e for e in errors) and any("cite" in e for e in errors)


def test_partial_gap_beside_listed_rows():
    a = {"kind": "building", "name": "B", "year": 1990, "what": "Hall", "cite": {"doc": 5, "page": 2}}
    out, errors = build(_dept(expects=["building"], assets=[a], gaps=[{"kind": "building", "what": "More", "fill": ["assessor_gis"]}]))
    assert errors == [] and out["departments"][0]["gaps"][0]["state"] == "partial"


def test_building_facts_need_a_cite():
    a = {"kind": "building", "name": "B", "year": 1990, "what": "Hall", "cite": {"meeting": 1},
         "facts": [{"group": "Size", "text": "100 sq ft", "cite": {"doc": 5, "page": 2}}, {"group": "Size", "text": "no source"}]}
    out, errors = build(_dept(expects=["building"], assets=[a]))
    assert any("facts[1]" in e for e in errors)
    assert out["departments"][0]["assets"][0]["facts"][0]["cite"]["href"] == "/documents/5?page=2"


def test_land_in_a_section_needs_acres_not_a_year():
    park = {"kind": "land", "name": "P", "section": "parks", "what": "Park", "cite": {"meeting": 1}}
    trail = {"kind": "land", "name": "T", "section": "trails", "what": "Trail", "cite": {"meeting": 1}}
    out, errors = build(_dept(expects=["land"], assets=[park, trail]))
    assert errors == []
    assert [a["missing"] for a in out["departments"][0]["assets"]] == [["acres"], []]


def test_bad_section_and_acres_and_uncited_department_fact_are_errors():
    a = {"kind": "land", "name": "P", "section": "lawns", "acres": -1, "cite": {"meeting": 1}}
    _, errors = build(_dept(expects=["land"], assets=[a], facts=[{"group": "Money", "text": "no source"}]))
    assert any("section" in e for e in errors) and any("acres" in e for e in errors) and any("d/facts[0]" in e for e in errors)
