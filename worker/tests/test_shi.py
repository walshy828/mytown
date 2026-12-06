"""SHI summary parsing (no network). The sheet below is hand-written in the shape of the state's summary, not a real export."""
from towndigest.adapters.shi_import import parse_shi

ROWS = [
    ["Chapter 40B Subsidized Housing Inventory", "", "", "", ""],
    ["Municipality", "2020 Census Year-Round Housing Units", "Total Development Units", "Total SHI Units", "Percent Subsidized"],
    ["Southborough", "3,950", "400", "310", "7.85%"],
    ["Northborough", "6,700", "900", "770", "11.49"],
    ["", "", "", "", ""],
]


def test_parse_shi_finds_columns_by_name_and_reads_percent():
    got = parse_shi(ROWS)
    assert got["Southborough"] == {"year-round-units": 3950, "shi-units": 310, "percent": 7.85}
    assert got["Northborough"]["percent"] == 11.49


def test_parse_shi_computes_percent_when_missing_and_fixes_fractions():
    no_pct = [r[:4] for r in ROWS]
    assert parse_shi(no_pct)["Southborough"]["percent"] == 7.85
    frac = [ROWS[1], ["Southborough", "3,950", "400", "310", "0.0785"]]
    assert parse_shi(frac)["Southborough"]["percent"] == 7.85
