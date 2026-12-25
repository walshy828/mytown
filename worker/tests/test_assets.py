from pathlib import Path

import yaml

from towndigest.assets import build, parcel_rows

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


def _building(**kw):
    return {"kind": "building", "name": "B", "year": 1990, "what": "Hall", "address": "1 Main St", "sqft": 100, "cite": {"meeting": 1}, **kw}


def test_building_needs_address_and_size_unless_marked_not_applicable():
    rows = [_building(), _building(name="C", address=None, sqft=None), _building(name="Tank", sqft=None, na=["sqft"])]
    out, errors = build(_dept(expects=["building"], assets=rows))
    assert errors == []
    assert [a["missing"] for a in out["departments"][0]["assets"]] == [[], ["address", "sqft"], []]


def test_assessed_value_must_be_printed_in_a_fact():
    fact = {"group": "Size", "text": "Assessed at $1,200,000 (fiscal 2027).", "cite": {"doc": 5, "page": 2}}
    assert build(_dept(assets=[_building(assessed=1200000, facts=[fact])]))[1] == []
    assert any("not printed" in e for e in build(_dept(assets=[_building(assessed=1300000, facts=[fact])]))[1])


def test_cost_owner_and_page_are_checked():
    bad = _building(cost="58,099", owner="state", page={"href": "https://example.com", "label": "x"})
    _, errors = build(_dept(assets=[bad]))
    assert all(any(w in e for e in errors) for w in ("cost", "owner", "page"))


def test_parcels_come_from_the_field_or_the_cited_link():
    url = "https://x/query?where=MAP_PAR_ID%3D%27277%2F029.0-0000-0028.A%27&f=html"
    rows = [_building(cite={"url": url}), _building(name="C", cite={"url": url}, parcel=["277/1"]), _building(name="D")]
    out, errors = build(_dept(assets=rows))
    assert errors == []
    assert [a.get("parcels") for a in out["departments"][0]["assets"]] == [["277/029.0-0000-0028.A"], ["277/1"], None]


def test_parcel_map_keeps_only_the_towns_own_land():
    def f(pid, owner):
        return {"attributes": {"MAP_PAR_ID": pid, "OWNER1": owner, "SITE_ADDR": "MAIN STREET", "LOT_SIZE": 1.234}, "geometry": {"rings": [[[0, 0], [1, 0], [1, 1]]]}}
    rows = parcel_rows([f("277/1", "SOUTHBOROUGH TOWN  INHABITANTS"), f("277/2", "SOUTHBOROUGH OPEN LAND FOUNDATION"), f("277/3", "TOWN OF SOUTHBOROUGH"),
                        f("277/4", "SOUTHBOROUGH HOUSING AUTHORITY"), f("139/5", "SOUTHBOROUGH TOWN OF"), f("277/6", "SOUTHBOROUGH, TOWN OF"),
                        f("277/7", "THE INHABITANTS OF THE TOWN OF"), f("277/8", "INHABITANTS OF THE TOWN OF HOPKINTON")], "277")
    assert [p["id"] for p in rows] == ["277/1", "277/3", "277/6", "277/7"]
    assert rows[0]["acres"] == 1.23 and rows[0]["address"] == "Main Street"


def test_offers_must_be_said_on_the_row():
    park = {"kind": "land", "name": "P", "section": "parks", "acres": 1, "what": "Park with a tot lot", "offers": ["playground"], "cite": {"meeting": 1}}
    out, errors = build(_dept(assets=[park]))
    assert not errors and out["departments"][0]["assets"][0]["offers"] == ["playground"]
    _, errors = build(_dept(assets=[{**park, "offers": ["tennis", "zoo"], "access": "closed"}]))
    assert any("offers tennis" in e for e in errors) and any("'zoo'" in e for e in errors) and any("access" in e for e in errors)
