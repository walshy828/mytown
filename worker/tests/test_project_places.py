from pathlib import Path

import yaml

from towndigest.project_places import build, check, corner

SRC = Path(__file__).resolve().parents[2] / "towns" / "southborough-ma" / "project_places.yaml"
STREETS = {"A": {"name": "A Road", "lines": [[[-71.5, 42.3], [-71.51, 42.3]]]}, "B": {"name": "B Road", "lines": [[[-71.51, 42.3001], [-71.51, 42.31]]]},
           "C": {"name": "C Road", "lines": [[[-71.55, 42.27]]]}}
CITE = {"doc": 1, "page": 1, "says": "Map 5, Lot 8"}


def _lot(pid, addr, acres):
    return {"attributes": {"MAP_PAR_ID": pid, "SITE_ADDR": addr, "LOT_SIZE": acres}, "geometry": {"rings": [[[-71.5, 42.3], [-71.5, 42.31], [-71.51, 42.3]]]}}


def test_real_file_is_valid():
    assert check(yaml.safe_load(SRC.read_text())) == []


def test_a_place_needs_a_lot_number_and_its_source():
    errors = check({"places": [{"topic": "a", "parcel": ["Map 5 Lot 8"]}, {"topic": "a", "source": CITE}]})
    assert any("not a MassGIS lot" in e for e in errors) and any("where the lot is printed" in e for e in errors)
    assert any("listed twice" in e for e in errors) and any("parcel or a corner" in e for e in errors)


def test_corner_only_where_the_streets_meet():
    assert corner(STREETS, "A Road", "B Road") == [-71.51, 42.3]
    assert corner(STREETS, "A Road", "C Road") is None and corner(STREETS, "A Road", "No Such Road") is None


def test_two_lots_with_one_number_are_told_apart_by_address():
    pid = "277/037.0-0120-0004.0"
    raw = {"places": [{"topic": "t", "parcel": [pid], "address": "120 TURNPIKE ROAD", "source": CITE}]}
    out, errors = build(raw, [_lot(pid, "118 TURNPIKE ROAD", 3.5), _lot(pid, "120 TURNPIKE ROAD", 17)], STREETS)
    assert errors == [] and out["places"]["t"]["acres"] == 17


def test_a_lot_massgis_does_not_have_is_an_error():
    _, errors = build({"places": [{"topic": "t", "parcel": ["277/001.0-0000-0001.0"], "source": CITE}]}, [], STREETS)
    assert errors and "no lot" in errors[0]
