"""DESE selected-populations table: students with disabilities (no network)."""
from __future__ import annotations

from pathlib import Path

from towndigest.adapters.dese_profiles import parse_swd

FX = Path(__file__).parent / "fixtures"


def test_parse_swd_picks_the_last_column_pair():
    codes = {"02760050": "Woodward", "02760008": "Finn", "02760020": "Neary", "02760305": "Trottier", "07300505": "Algonquin (all students)", "09999999": "Nope"}
    got = parse_swd((FX / "dese_selected_populations_rows.html").read_text(), codes)
    assert got["Woodward"] == (44, 16.0) and got["Finn"] == (72, 20.3)
    assert got["Trottier"] == (72, 16.7) and got["Algonquin (all students)"] == (196, 16.3)
    assert "Nope" not in got


def test_parse_enrollment_reads_every_grade_and_the_total():
    from towndigest.adapters.dese_profiles import parse_enrollment
    codes = {"02760000": "Southborough", "07300000": "Regional", "09999999": "Nope"}
    got = parse_enrollment((FX / "dese_enrollment_rows.html").read_text(), codes)
    assert got["Southborough"]["Total"] == 1323 and got["Southborough"]["PK"] == 110 and got["Southborough"]["8"] == 143
    assert got["Regional"]["9"] == 299 and got["Regional"]["Total"] == 1204
    assert "Nope" not in got and "Northborough" not in got
