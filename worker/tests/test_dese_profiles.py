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
