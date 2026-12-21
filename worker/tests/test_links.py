"""Rule links: referrals between boards, addresses, warrant articles, case numbers (towndigest/links.py)."""
from __future__ import annotations

import copy
from pathlib import Path

from test_ai import _seed, meeting_summary
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db, links
from towndigest.ai.schemas import MeetingSummary
from towndigest.ai.summarize import store_summary
from towndigest.config import load_town

NAMES = [("regional school committee", "regional-school-committee"), ("planning board", "planning-board"),
         ("school committee", "school-committee"), ("town meeting", "town-meeting"), ("select board", "select-board")]


def test_resolve_bodies_longest_name_first():
    assert links.resolve_bodies("Regional School Committee", sorted(NAMES, key=lambda x: -len(x[0]))) == ["regional-school-committee"]
    assert links.resolve_bodies("Planning Board (public hearing), then Annual Town Meeting",
                                sorted(NAMES, key=lambda x: -len(x[0]))) == ["planning-board", "town-meeting"]


def test_identifiers():
    assert links.addresses("Notice of Intent – 0 Southville Rd. (turf)") == [("0 Southville Road", "0 Southville Rd.")]
    assert [k for k, _ in links.case_keys("ZBA Case #2025-04 and DEP File No. 303-1234")] == ["ZBA 2025-04", "DEP 303-1234"]


def test_build_from_summaries(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        mid = _seed(conn, town.slug)
        s = copy.deepcopy(meeting_summary())
        s["items"][0]["summary"] += " Voted to refer the Article 12 zoning change at 0 Southville Road to the Planning Board."
        s["items"][0]["decision"]["decided_by_body"] = "Select Board"       # its own name is not a referral
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(s), source="test", provider="fake", model=None, input_hash="h")
        conn.execute("""INSERT INTO town_meetings (town_slug, tm_key, kind, title, meeting_date)
                        VALUES (%s, 'atm-2027-04-10', 'annual', 'Annual Town Meeting', '2027-04-10') ON CONFLICT DO NOTHING""", (town.slug,))
        conn.commit()
        res = links.build(conn, town.slug, ROOT / "towns")
        rows = {(r["kind"], r["key"]) for r in conn.execute("SELECT kind, key FROM entity_links WHERE meeting_id=%s", (mid,))}
        assert ("referral", "planning-board") in rows and ("referral", "select-board") not in rows
        assert ("address", "0 Southville Road") in rows and ("article", "atm-2027-04-10:12") in rows
        assert res["referral"] >= 1
        via = {r["via"] for r in conn.execute("SELECT via FROM links WHERE meeting_id=%s", (mid,))}
        assert {"schedule", "referral", "address", "article"} <= via
        assert Path  # keep import for type checkers
