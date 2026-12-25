import math
from pathlib import Path

import yaml

from towndigest.golf import build, figures

SRC = Path(__file__).resolve().parents[2] / "towns" / "southborough-ma" / "golf.yaml"


def test_real_file_is_valid():
    _, errors = build(yaml.safe_load(SRC.read_text()))
    assert errors == []


def test_parts_add_up_to_their_totals():
    g = yaml.safe_load(SRC.read_text())
    assert sum(f["usd"] for f in g["irrigation"]["funding"]) == g["irrigation"]["total"]
    assert sum(x["usd"] for x in g["fund"]["now"]["set_aside"]) < g["fund"]["now"]["balance"]


def test_number_fields_are_checked_like_printed_dollars():
    e = {"balance": 315000, "set_aside": [{"label": "Fence", "usd": 28000}, {"usd": 5, "cite": {"doc": 1, "page": 1}}], "year": 2026}
    assert figures(e) == {315000, 28000}   # an entry with its own cite is checked against that one


def test_scorecard_adds_up_and_the_drawn_holes_match_its_yardage():
    holes = yaml.safe_load(SRC.read_text())["scorecard"]["holes"]
    total = {k: sum(h["yards"][k] for h in holes) for k in ("blue", "white", "gold")}
    assert total == {"blue": 2653, "white": 2519, "gold": 2179} and sum(h["par"] for h in holes) == 35   # the card's own totals
    assert sorted(h["rank"] for h in holes) == list(range(1, 10))
    for h in holes:
        yards = sum(math.hypot((b[0] - a[0]) * 111_320 * math.cos(math.radians(42.3)), (b[1] - a[1]) * 111_132) for a, b in zip(h["line"], h["line"][1:])) * 1.0936
        assert abs(yards / h["yards"]["blue"] - 1) < 0.08, (h["n"], round(yards))


def test_traced_course_fits_the_photo_and_the_scorecard():
    data = yaml.safe_load(SRC.read_text())
    a, holes = data["aerial"], {h["n"]: h for h in data["scorecard"]["holes"]}
    west, south, east, north = a["bounds"]
    points = [p for k in ("greens", "fairways") for s in a[k] for p in s["shape"]] + [x["at"] for k in ("bunkers", "trees") for x in a[k]]
    assert all(west < lon < east and south < lat < north for lon, lat in points)
    assert {n for k in ("bunkers", "trees") for x in a[k] for n in x["holes"]} <= set(holes)
    for g in a["greens"]:   # each hole's line ends on its own green
        if g["hole"]:
            mid = [sum(p[i] for p in g["shape"]) / len(g["shape"]) for i in (0, 1)]
            end = holes[g["hole"]]["line"][-1]
            assert math.hypot((mid[0] - end[0]) * 82_300, (mid[1] - end[1]) * 111_100) < 12, g["hole"]
