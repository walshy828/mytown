"""Board roster from the Select Board page: parsing, and the chair staying current in Postgres."""
from __future__ import annotations

from datetime import date
from pathlib import Path

from test_collect_db import ROOT, BASE, FakeHttp, settings  # noqa: F401  (pytest fixture)

from towndigest import db
from towndigest.adapters.board_roster import parse_page
from towndigest.config import load_town
from towndigest.runner import run_town

FX = Path(__file__).parent / "fixtures"
URL = "https://www.southboroughma.gov/571/Select-Board"


def test_parse_page_members_chair_and_emails():
    people = parse_page((FX / "select_board.html").read_text(), "Select Board")
    members = [p for p in people if p.kind == "member"]
    assert [p.name for p in members] == ["Kathryn M. Cook", "Andrew Pfaff", "Andrew R. Dennington, II", "Sam Stivers", "Tim Fling"]
    assert [p.name for p in members if p.is_chair] == ["Kathryn M. Cook"]          # Vice Chair is not the chair
    assert members[0].email == "kcook@southboroughma.gov"
    assert {p.kind: p.email for p in people if p.kind != "member"} == {
        "office": "selectmenoffice@southboroughma.com", "group": "selectboard@southboroughma.com"}


def test_collect_stores_roster_and_follows_chair_change(settings):
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    html = (FX / "select_board.html").read_bytes()
    run_town(settings, town, sources=["select-board-roster"], http=FakeHttp({URL: ("text/html", html)}), today=date(2026, 12, 9))
    q = ("SELECT m.name, m.is_chair, m.email, m.current FROM board_members m JOIN boards b ON b.id=m.board_id "
         "WHERE b.slug='select-board' AND m.kind='member' ORDER BY m.position")
    with db.connect(settings.database_url) as conn:
        rows = conn.execute(q).fetchall()
        assert len(rows) == 5 and rows[0]["is_chair"] and rows[0]["email"] == "kcook@southboroughma.gov"
    # The board reorganizes: Pfaff becomes chair, Cook leaves the page.
    new = (html.decode().replace(">Chair<", ">TMP<").replace(">Vice Chair<", ">Chair<").replace(">TMP<", ">Member<")
           .replace("Kathryn M. Cook", "Someone Else"))
    run_town(settings, town, sources=["select-board-roster"], http=FakeHttp({URL: ("text/html", new.encode())}), today=date(2026, 12, 10))
    with db.connect(settings.database_url) as conn:
        chair = conn.execute("SELECT name FROM board_members WHERE is_chair AND current").fetchall()
        assert [c["name"] for c in chair] == ["Andrew Pfaff"]
        old = conn.execute("SELECT current, is_chair FROM board_members WHERE name='Kathryn M. Cook'").fetchone()
        assert (old["current"], old["is_chair"]) == (False, False)
