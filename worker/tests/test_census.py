"""Census API parsing (no network)."""
from __future__ import annotations

from towndigest.adapters.census import ACS_VARIABLES, acs_metrics, parse_rows


def _payload():
    head = ["NAME", *ACS_VARIABLES, "state", "county", "county subdivision"]
    vals = {v: "10" for v in ACS_VARIABLES}
    vals.update({"B01003_001E": "10450", "B25024_002E": "2500", "B25024_003E": "100", "B25003_003E": "-666666666",
                 "B15003_001E": "100", "B15003_022E": "20", "B15003_023E": "20", "B15003_024E": "5", "B15003_025E": "5"})
    other = ["Sherborn town, Worcester County, Massachusetts", *["1"] * len(ACS_VARIABLES), "25", "027", "00001"]
    town = ["Southborough town, Worcester County, Massachusetts", *[vals[v] for v in ACS_VARIABLES], "25", "027", "62535"]
    return [head, other, town]


def test_parse_rows_picks_the_town_and_drops_geography_columns():
    raw = parse_rows(_payload(), "Southborough town")
    assert raw["B01003_001E"] == 10450 and "state" not in raw
    assert parse_rows(_payload(), "Nowhere town") is None


def test_negative_sentinels_become_missing():
    assert parse_rows(_payload(), "Southborough town")["B25003_003E"] is None


def test_acs_metrics_groups_housing_and_computes_shares():
    got = {m: (v, u) for m, v, u in acs_metrics(parse_rows(_payload(), "Southborough town"))}
    assert got["population"] == (10450, "count")
    assert got["housing-units:single-family"] == (2600, "count")      # detached + attached
    assert got["housing-units:5-19 units"] == (20, "count")
    assert got["population-65-plus"] == (120, "count")
    assert got["bachelors-degree-or-higher"] == (50.0, "pct")
    assert "renter-occupied-homes" not in got                          # suppressed, so left out


def test_short_name_drops_the_census_suffix():
    from towndigest.adapters.census import PEER_METRICS, _short
    assert _short("Northborough town") == "Northborough" and _short("Framingham city") == "Framingham"
    assert "population" in PEER_METRICS and "housing-units:single-family" not in PEER_METRICS
