import json
import re
from datetime import date
from pathlib import Path

from towndigest.config import load_town
from towndigest.transcripts import find_date, json3_to_transcript, parse_title

FX = Path(__file__).parent / "fixtures"
ROOT = Path(__file__).resolve().parents[2]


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


def test_dates_in_drive_file_names():
    for name, want in [("CSC Meeting Minutes 2026_03_11_Approved.pdf", date(2026, 3, 11)),
                       ("Policy Subcommittee Meeting Minutes_2026_04_07 Approved.pdf", date(2026, 4, 7)),
                       ("RSC Open Meeting 2026_9_16 Approved .pdf", date(2026, 9, 16))]:
        assert find_date(name)[0] == want
    assert find_date("Parcel 12026_03_11")[0] is None


def test_school_video_titles_with_short_committee():
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    sources = {s.id: s for s in town.sources}
    sam = sources["sam-youtube"].options
    title = "Northborough Southborough Regional School Comm. Operational Budget and Capital Planning 12-7-2026"
    assert re.search(sam["include_title_regex"], title, re.I)
    assert find_date(title, sam["title_date_regex"])[0] == date(2026, 12, 7)
    assert find_date("Southborough K-8 School Committee May 13, 2026", sam["title_date_regex"])[0] == date(2026, 5, 13)
    nmc = sources["nmc-youtube"].options["include_title_regex"]
    assert re.search(nmc, "Regional School Com. Operational Budget Subcom. Meeting / October 7, 2026", re.I)
    assert not re.search(nmc, "Northborough School Committee Meeting / May 6, 2026", re.I)
