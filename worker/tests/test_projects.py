from __future__ import annotations

from datetime import date

from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db, projects, topics
from towndigest.config import load_town

AGENDA = """--- page 1 ---
Southborough Planning Board
17 Common Street — Southborough, Massachusetts
AGENDA
6:30 PM PUBLIC HEARINGS: 21 Coslin Dr. (Costco) Landscaping/Lighting & start of
Stormwater/Sanitary Sewer/Water/Utilities (Cont. from 9/28/26)
e Major Site Plan Approval
6:50 PM PUBLIC HEARING: 0 Southville Rd (Apartments at Southville Road) - MBTA Communities
Development)-Major Site Plan Approval- to be continued without
testimony to 12/14/26
7:10 PM PUBLIC HEARING: 12 Elm Street - Lerner - Variance (deck setback)
Decision Due Dates:
0 Southville Rd (MBTA Comm Dev)-MCOD/MSPA (60 Days) — December 27, 2026
250 Turnpike Rd-ANR (21 Days) – December 28, 2026
"""


def test_scan_text_finds_projects_and_keeps_items_apart():
    hits = projects.scan_text(AGENDA)
    by = {}
    for h in hits:
        by.setdefault(h["address"], []).append(h)
    assert "17 Common Street" not in by                     # a letterhead, no permit
    sv = by["0 Southville Road"]
    assert sv[0]["name"] == "Apartments at Southville Road"
    assert {"MBTA Communities", "Major site plan"} <= {x for h in sv for x in h["permits"]}
    assert "ANR plan" not in {x for h in sv for x in h["permits"]}   # the next line's item stays with 250 Turnpike
    assert any(h["due"] == "2026-12-27" for h in sv)
    assert by["250 Turnpike Road"][0]["permits"] == ["ANR plan"]
    assert by["12 Elm Street"][0]["major"] is False
    assert projects.scan_text("Notice of Intent – 250 Turnpike Road – construction of 32 rental units")[0]["units"] == 32


def test_address_variants_and_title():
    assert projects.address_variants("0 Southville Road") == ["0 Southville Road", "0 Southville Rd"]
    p = {"address": "0 Southville Road", "units": 60, "sqft": None, "name": None,
         "permits": ["MBTA Communities", "Major site plan"]}
    assert projects.title_for(p) == "0 Southville Road (60 units, MBTA Communities)"


def test_propose_skips_covered_and_small_then_create(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        board = conn.execute("SELECT id FROM boards WHERE town_slug=%s AND slug='planning-board'",
                             (town.slug,)).fetchone()["id"]
        mid = db.upsert_meeting(conn, town.slug, board, date(2026, 11, 16), title=None, status="held", flags=[],
                                video_urls=[], source_refs={})
        db.upsert_document(conn, town.slug, source_id="agendacenter", kind="agenda", external_key="ag:pb",
                           url="https://a/pb", content_hash="pb1", body=AGENDA, meeting_id=mid)
        conn.execute("INSERT INTO topics (town_slug, topic_id, title) VALUES (%s,'costco-dell-site','Costco Project (21 Coslin Drive)')",
                     (town.slug,))
        conn.execute("INSERT INTO topics (town_slug, topic_id, title) VALUES (%s,'mbta-communities-housing','MBTA Communities')",
                     (town.slug,))
        conn.commit()
        out = projects.propose(conn, town.slug)
        assert out["covered"] == {"21 Coslin Drive": "costco-dell-site"}
        assert [p["topic_id"] for p in out["proposed"]] == ["0-southville-road"]   # Elm St variance and ANR: small
        prop = conn.execute("SELECT id, payload FROM topic_proposals WHERE topic_id='0-southville-road'").fetchone()
        assert prop["payload"]["project"]["parent_topic_id"] == "mbta-communities-housing"
        assert projects.propose(conn, town.slug)["proposed"][0]["topic_id"] == "0-southville-road"   # updates, no dup
        assert conn.execute("SELECT count(*) AS n FROM topic_proposals").fetchone()["n"] == 1

        res = topics.decide_proposal(conn, town.slug, prop["id"], "create")
        assert res["created"] == "0-southville-road"
        t = conn.execute("SELECT title, parent_topic_id, search_terms, status FROM topics WHERE topic_id='0-southville-road'").fetchone()
        assert t["parent_topic_id"] == "mbta-communities-housing" and t["status"] == "open"
        assert "0 Southville Rd" in t["search_terms"]
        assert t["title"].startswith("0 Southville Road (")
        # now covered: not proposed again
        assert projects.propose(conn, town.slug)["covered"]["0 Southville Road"] == "0-southville-road"
