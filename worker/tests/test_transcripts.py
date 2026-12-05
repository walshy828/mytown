import json
from datetime import date
from pathlib import Path

from towndigest.transcripts import json3_to_transcript, parse_title

FX = Path(__file__).parent / "fixtures"


def test_parse_titles():
    t = parse_title("Select Board Meeting 12/2/26", "Southborough")
    assert (t.board_raw, t.meeting_date) == ("Select Board Meeting", date(2026, 12, 2))
    t = parse_title("Southborough Special Town Meeting 10/17/2026", "Southborough")
    assert (t.board_raw, t.meeting_date) == ("Special Town Meeting", date(2026, 10, 17))
    t = parse_title("Governance Study", "Southborough")
    assert (t.board_raw, t.meeting_date) == ("Governance Study", None)
    t = parse_title("Capital Improvement & Planning Committee 11/16/26", "Southborough")
    assert t.board_raw == "Capital Improvement & Planning Committee"
    assert parse_title("Planning Board 13/45/26", "Southborough").meeting_date is None


def test_json3_transcript():
    data = json.loads((FX / "select_board_2026-12-02_excerpt.json3").read_text())
    text = json3_to_transcript(data)
    lines = text.splitlines()
    assert lines[0] == "[0:03:28] Are you ready?"
    assert lines[1].startswith("[0:03:34] So, I'll call this like board meeting to order at 6:30 p.m. on December 2nd, 2026.")
    assert ">>" not in text
    assert " um " not in f" {text.lower()} "
    for ln in lines:
        assert ln.startswith("[0:0")
    # lines stay reasonably short (≈ every 30–60 s or at speaker changes)
    assert max(len(ln) for ln in lines) < 1400
