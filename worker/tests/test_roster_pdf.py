"""Board and Committee Members list: parsing the layout text and storing a snapshot."""
from __future__ import annotations

from datetime import date
from pathlib import Path

from test_collect_db import ROOT, FakeHttp, settings  # noqa: F401  (pytest fixture)

from towndigest import db
from towndigest.adapters.roster_pdf import parse_roster
from towndigest.config import load_town
from towndigest.runner import run_town

FX = Path(__file__).parent / "fixtures"
URL = "https://www.southboroughma.gov/DocumentCenter/View/2387"


def test_parse_roster_people_terms_roles_and_vacancies():
    as_of, rows = parse_roster((FX / "board_members.txt").read_text())
    assert as_of == date(2026, 8, 6)
    by = {}
    for r in rows:
        by.setdefault(r.board_name, []).append(r)
    assert set(by) >= {"Advisory Committee", "Board of Assessors", "Community Preservation Committee"}
    chair = next(r for r in by["Advisory Committee"] if r.role == "Chair")
    assert (chair.first_name, chair.last_name, chair.term_end, chair.email) == ("Marci", "Jones Salow", date(2027, 6, 30), "msalow@southboroughma.gov")
    assert sum(r.vacant for r in by["Advisory Committee"]) == 1
    assert all(r.elected for r in by["Board of Assessors"]) and not any(r.elected for r in by["Advisory Committee"])
    cpc = {(r.title, r.vacant) for r in by["Community Preservation Committee"]}
    assert ("Planning Board Appt.", False) in cpc and ("Open Space Preservation", True) in cpc
    ex = [r for r in by["Capital Improvement & Planning Committee"] if r.indefinite]
    assert {r.last_name for r in ex} == {"Ballantine", "Purple"} and ex[0].term_end is None
    # A row with no term end in the PDF stays without one.
    assert next(r for r in by["Elementary School Building Committee"] if r.last_name == "Williams").term_end is None


def test_collect_stores_snapshot_once_per_change(settings):
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    pdf = (FX / "board_members.pdf").read_bytes()
    for day in (9, 10):
        run_town(settings, town, sources=["board-members"], http=FakeHttp({URL: ("application/pdf", pdf)}), today=date(2026, 12, day))
    with db.connect(settings.database_url) as conn:
        snaps = conn.execute("SELECT total_seats, total_vacant, as_of FROM roster_snapshots").fetchall()
        assert len(snaps) == 1 and snaps[0]["total_vacant"] == 48 and snaps[0]["as_of"] == date(2026, 8, 6)
        n = conn.execute("SELECT count(*) AS n FROM roster_entries WHERE NOT vacant").fetchone()["n"]
        assert n == snaps[0]["total_seats"] - 48


def test_collect_follows_new_catalog_id_and_skips_older_list(settings):
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    pdf = (FX / "board_members.pdf").read_bytes()
    new_url = "https://www.southboroughma.gov/DocumentCenter/View/9999/Board-and-Committee-Members-as-of-1012026"
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        conn.execute(
            """INSERT INTO doc_catalog (town_slug, source, item_id, url, title, file_ext, status, modified_on)
               VALUES ('southborough-ma','documentcenter',9999,%s,'Board and Committee Members as of 10-1-2026','pdf','live','2026-10-01')""",
            (new_url,))
        conn.commit()
    http = FakeHttp({new_url: ("application/pdf", pdf)})
    run_town(settings, town, sources=["board-members"], http=http, today=date(2026, 12, 9))
    assert http.calls == [new_url]
    with db.connect(settings.database_url) as conn:
        conn.execute("UPDATE roster_snapshots SET as_of = '2026-11-01'")   # a newer list is already stored
        conn.execute("DELETE FROM source_state WHERE source_id='board-members'")
        conn.commit()
    run_town(settings, town, sources=["board-members"], http=http, today=date(2026, 12, 10))
    with db.connect(settings.database_url) as conn:
        assert conn.execute("SELECT count(*) AS n FROM roster_snapshots").fetchone()["n"] == 1
