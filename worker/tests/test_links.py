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


def test_board_mentions_kinds():
    from towndigest import board_mentions as bm
    names = sorted(NAMES + [("conservation commission", "conservation-commission")], key=lambda x: -len(x[0]))
    it = {"title": "Atwood tower cleanup still waiting on the Select Board",
          "summary": "Cleanup is estimated at $823,000. The Planning Board asked whether the site plan is complete. "
                     "A Select Board member said the board needs a clear proposal. Members met at the Town Hall.",
          "decision": {"outcome": "Sent to Town Meeting", "next_step": "Staff will refer the plan to the Conservation Commission.",
                       "decided_by_body": None}}
    got = bm.item_mentions(it, "cipc", names)
    assert got["select-board"][0] == "waiting" and got["select-board"][1] == ["A Select Board member said the board needs a clear proposal."]
    assert got["planning-board"][0] == "question"
    assert got["conservation-commission"][0] == "handed"
    assert "town-meeting" not in got
    assert bm.item_mentions(it, "select-board", names).get("select-board") is None     # naming itself is no mention
    assert bm.kind_of("A Select Board member said so.", "member said so", False) == "member"
    assert bm.kind_of("The School Committee reported enrollment.", "reported enrollment", False) == "info"


def test_build_board_mentions(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        mid = _seed(conn, town.slug)
        s = copy.deepcopy(meeting_summary())
        s["items"][0]["summary"] += " The project is waiting on the Planning Board's review."
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(s), source="test", provider="fake", model=None, input_hash="h")
        conn.commit()
        res = links.build(conn, town.slug, ROOT / "towns")
        assert res["board mention"] >= 1
        rows = conn.execute("SELECT board_slug, kind, source, by FROM board_mentions WHERE meeting_id=%s", (mid,)).fetchall()
        assert {"board_slug": "planning-board", "kind": "waiting", "source": "summary", "by": "rule"} in [dict(r) for r in rows]
