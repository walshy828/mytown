"""Building Permits Survey parsing (no network)."""
from pathlib import Path

from towndigest.adapters.census_permits import parse_bps

FX = Path(__file__).parent / "fixtures"


def test_parse_bps_reads_units_by_building_size_and_months_reported():
    got = parse_bps((FX / "bps_place_2023_excerpt.txt").read_text(), "Southborough town")
    assert got == {"building-permits:units-1": 4.0, "building-permits:units-2": 0.0, "building-permits:units-3-4": 0.0,
                   "building-permits:units-5-plus": 0.0, "building-permits:months-reported": 2.0}


def test_parse_bps_handles_other_towns_and_misses():
    text = (FX / "bps_place_2023_excerpt.txt").read_text()
    assert parse_bps(text, "Andover town")["building-permits:units-1"] == 3.0
    assert parse_bps(text, "Nowhere town") is None


def test_parse_bps_multi_unit_columns():
    line = "2020,25,1,027,    ,00000 ,1,100, , , , , ,1,1,12,Testville town,2,2,500,3,6,900,1,3,300,2,40,8000,0,0,0,0,0,0,0,0,0,0,0,0"
    got = parse_bps(line, "Testville town")
    assert [got[f"building-permits:units-{s}"] for s in ("1", "2", "3-4", "5-plus")] == [2, 6, 3, 40]


def test_peer_rows_come_from_the_same_file():
    text = (FX / "bps_place_2023_excerpt.txt").read_text()
    from towndigest.adapters.census_permits import _short
    assert _short("Andover town") == "Andover"
    row = parse_bps(text, "Andover town")
    assert sum(v for k, v in row.items() if k != "building-permits:months-reported") == 3.0


def test_state_code_picks_the_right_towns_of_the_same_name():
    cols = ",1,1,12,Ashland town,{u},{u},100,0,0,0,0,0,0,0,0,0"
    text = "2022,23,019000,003" + cols.format(u=2) + "\n2022,25,027000,017" + cols.format(u=40)
    assert parse_bps(text, "Ashland town")["building-permits:units-1"] == 2.0           # first match, whichever state
    assert parse_bps(text, "Ashland town", "25")["building-permits:units-1"] == 40.0
    assert parse_bps(text, "Ashland town", "33") is None
