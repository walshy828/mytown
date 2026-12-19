from __future__ import annotations

from pathlib import Path

import yaml
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db, town_meeting as tm
from towndigest.config import load_town

# Shapes copied from real warrants (broken spacing inside words included).
WARRANT = """--- page 7 ---
ARTICLE 1:  To see if the Town will vote, pursuant to G.L. c. 41, §1B to change the position of the Town Clerk from
elected to appointed; or do or act anything in relation thereto.

Proposed by:  SELECT BOAR  D
Select Board Recommendation:   Support (5-0-0)
Advisory Committee Recommendation:   Support (6-0-0)
Summary:  This article is the first of two steps in making the Town Clerk an appointed position.

ARTICLE 2: To see if the Town will vote to amend and add language within the Zoning Code of the Town of Southborough
relative to two-family dwellings as follows: a single family dwelling with an accessory dwelling unit shall not count.
                                                                                                    7
--- page 8 ---
Proposed by:   SELECT BOARD  /ZONING BOARD OF APPEALS
Select Board Recommendation:   Support (4-    1-0)
Advisory Committee Recommendation:      Not Support (3-  4-0)
Summary:       This article updates the Zoning Bylaw relative to Two-   Family Dwellings.

ARTICLE 3:  To see if the Town will vote to transfer from Free Cash a sum not to exceed $175,000 for the purpose of
funding a Feasibility Study for the Neary School; or do or act anything in relation thereto.
Proposed by:  S  OUTHBOROUGH SCHOOL COMMITTEE
Board of Selectmen Recommendation:  Support; reserve pending review of motion
School Committee Recommendation:  Support (5-0-0)
Advisory Board Recommendation:   At Town Meeting
Summary:    This article funds a study.

ARTICLE 4:  To see if the Town will vote to increase the personal property tax exemption amount from $1,500 to $2,500.
Proposed by:  BOARD OF ASSESSORS
Select Board Recommendation: Support
Advisory Committee Recommendation: Support
Summary: Raises the exemption.

And you are hereby directed to serve this Warrant by posting attested copies thereof.
"""

ADVISORY_A = """--- page 1 ---
Advisory Recommendation for Article 1
Voted 7 -0-0 (Yes-No-Abstain) to support.

Summary: This article proposes to fund a feasibility study.
    •     Article 1 was unanimously supported by all Advisory members.
    •     Lowest cost study option not to exceed $175K.

Advisory Recommendation for Article 2 (Two Schools Study):
The Advisory Committee voted 1-6-0 (Yes-   No-Abstain) to not support article 2.
    •     Highest cost option at $500K.
"""

ADVISORY_BC = """--- page 3 ---
Article 29 –  Amend Zoning Bylaw –  ADUs
Recommendation: NOT SUPPORT (2  -5-0)
    •    Too large a change at once for the neighborhoods.
Article 33 –    Citizen Petition –    Creation of Separate Finance Committee
Recommendation: At Town Meeting (ATM)
--- page 7 ---
Art.                         Subject                          Recommendation to Town Meeting
1     Acceptance of Monies                                    Approve
29    Amend Zoning – Accessory Dwelling Units                 Not Approve
33    Citizen Petition – Finance Committee                    ATM
"""


def test_parse_warrant_reads_articles_recs_and_pages():
    arts = {a["num"]: a for a in tm.parse_warrant(WARRANT)}
    assert sorted(arts) == [1, 2, 3, 4]
    assert arts[1]["proposed_by"] == "Select Board"
    assert arts[2]["proposed_by"] == "Select Board / Zoning Board of Appeals"
    assert arts[3]["proposed_by"] == "School Committee"
    assert arts[2]["page"] == 7 and "--- page" not in arts[2]["text"]
    r2 = {r["body"]: r for r in arts[2]["recs"]}
    assert (r2["select-board"]["yes"], r2["select-board"]["no"], r2["select-board"]["abstain"]) == (4, 1, 0)
    assert r2["advisory"]["position"] == "not_support" and r2["advisory"]["no"] == 4
    r3 = {r["body"]: r for r in arts[3]["recs"]}
    assert r3["select-board"]["position"] == "support" and "reserve" in r3["select-board"]["position_text"]
    assert r3["school-committee"]["yes"] == 5
    assert r3["advisory"]["position"] == "at_town_meeting"
    assert {r["body"]: r["yes"] for r in arts[4]["recs"]} == {"select-board": None, "advisory": None}
    assert "directed to serve" not in (arts[4]["summary"] or "")


def test_parse_position_variants():
    assert tm.parse_position("Not Support (1-3-1)")["position"] == "not_support"
    assert tm.parse_position("ATM")["position"] == "at_town_meeting"
    assert tm.parse_position("Approve")["position"] == "support"
    assert tm.parse_position("No recommendation")["position"] == "no_position"
    assert tm.parse_position("Support (25-0-0)")["yes"] is None          # not a board vote count


def test_classify_and_title():
    arts = {a["num"]: a for a in tm.parse_warrant(WARRANT)}
    two_family = tm.classify(arts[2]["text"], arts[2]["proposed_by"])
    assert two_family["kind"] == "zoning_bylaw" and two_family["vote_required"] == "two_thirds"
    study = tm.classify(arts[3]["text"], arts[3]["proposed_by"])
    assert (study["funding"], study["amount_usd"], study["vote_required"]) == ("free_cash", 175000.0, "majority")
    assert tm.classify(arts[4]["text"], None)["amount_usd"] is None    # "$1,500 to $2,500" is not money spent
    adu = tm.classify("To see if the Town will vote to amend the Zoning Bylaw to allow accessory dwelling units", None)
    assert adu["vote_required"] == "majority"
    bond = tm.classify("To see if the Town will vote to borrow and appropriate the sum of $6,850,000 for the roof", None)
    assert (bond["kind"], bond["funding"], bond["vote_required"]) == ("borrowing", "borrowing", "two_thirds")
    assert tm.rule_title(arts[1]["text"]) == "Change the position of the Town Clerk from elected to appointed"


def test_parse_advisory_report_shapes():
    a = tm.parse_advisory_report(ADVISORY_A)
    assert (a[1]["position"], a[1]["yes"], a[1]["no"], a[1]["abstain"]) == ("support", 7, 0, 0)
    assert len(a[1]["reasons"]) == 2 and a[1]["reasons"][0].startswith("Article 1 was unanimously")
    assert (a[2]["position"], a[2]["yes"], a[2]["no"], a[2]["title"]) == ("not_support", 1, 6, "Two Schools Study")
    bc = tm.parse_advisory_report(ADVISORY_BC)
    assert (bc[29]["position"], bc[29]["yes"], bc[29]["no"]) == ("not_support", 2, 5)       # counted line beats the table
    assert bc[29]["reasons"] == ["Too large a change at once for the neighborhoods."]
    assert bc[33]["position"] == "at_town_meeting"
    assert (bc[1]["position"], bc[1]["yes"], bc[1]["title"]) == ("support", None, "Acceptance of Monies")


def test_check_yaml_catches_mistakes():
    errs = tm.check_yaml([{"id": "tm-2026", "kind": "fall", "articles": [{"num": 1, "result": "won", "goal_ids": ["x"]}]}],
                         goal_ids={"y"})
    assert any("id must look like" in e for e in errs)
    assert any("kind must be" in e for e in errs)
    assert any("result must be" in e for e in errs)
    assert any("unknown goal ids" in e for e in errs)


def test_town_file_is_valid():
    meetings = tm.read_yaml(ROOT / "towns", "southborough-ma")
    assert tm.check_yaml(meetings) == []
    assert any(m["id"] == "stm-2026-10-17" for m in meetings)


def test_load_writes_tables_and_view(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        ids = []
        for key, body in (("w:1", WARRANT), ("a:1", ADVISORY_A)):
            db.upsert_document(conn, town.slug, source_id="catalog", kind="town_doc", external_key=key,
                               url=f"https://t/{key}.pdf", content_hash=key, body=body)
            ids.append(conn.execute("SELECT id FROM documents WHERE external_key=%s", (key,)).fetchone()["id"])
        conn.commit()
        d: Path = tmp_path / town.slug
        d.mkdir(parents=True)
        (d / "town_meetings.yaml").write_text(yaml.safe_dump({"town_meetings": [{
            "id": "stm-2026-03-02", "kind": "special", "date": "2026-03-02", "warrant_doc": ids[0],
            "advisory_docs": [ids[1]],
            "articles": [{"num": 2, "title": "Two-family homes", "result": "failed", "method": "clicker", "count": "85-80",
                          "threshold": "two_thirds", "certified": True, "result_note": "Needed two thirds."}],
        }]}))
        rep = tm.load(conn, town.slug, tmp_path)
        assert rep["errors"] == [] and rep["meetings"][0]["articles"] == 4
        rows = {r["num"]: r for r in conn.execute("SELECT * FROM warrant_articles WHERE meeting_key='stm-2026-03-02'")}
        assert rows[1]["advisory_rec"] == "Support (7-0-0)"          # the report (7-0-0) beats the warrant (6-0-0)
        assert rows[2]["sb_rec"] == "Support (4-1-0)" and rows[2]["title"] == "Two-family homes"
        assert rows[2]["result"] == "failed" and rows[1]["result"] == "unknown"
        hist = conn.execute("SELECT source_kind, yes FROM tm_recommendations WHERE num=1 AND body='advisory' "
                            "ORDER BY source_kind").fetchall()
        assert [(h["source_kind"], h["yes"]) for h in hist] == [("advisory_report", 7), ("warrant", 6)]
        # reloading replaces rule rows instead of piling them up; agent rows stay
        conn.execute("INSERT INTO tm_recommendations (town_slug, tm_key, num, body, position, source_kind, by) "
                     "VALUES (%s, 'stm-2026-03-02', 2, 'advisory', 'not_support', 'said_at_town_meeting', 'agent')",
                     (town.slug,))
        conn.commit()
        tm.load(conn, town.slug, tmp_path)
        n = conn.execute("SELECT count(*) AS n, count(*) FILTER (WHERE by='agent') AS a FROM tm_recommendations").fetchone()
        assert (n["n"], n["a"]) == (12, 1)          # 9 warrant + 2 report + the agent row


def test_counts_are_for_against_the_article():
    # March 2026 warrant style (count behind the recommendation) and Oct 2026 style (count on the article) agree
    assert [tm.parse_position(t)[k] for t in ("Not Support (4-1-0)", "Not Support (1-4-0)") for k in ("yes", "no")] == [1, 4, 1, 4]
    assert (tm.parse_position("Support (1-4-0)")["yes"], tm.parse_position("Support (1-4-0)")["no"]) == (4, 1)


def test_amount_survives_broken_spacing():
    c = tm.classify("To see if the Town will vote to appropriate from Free Cash the sum of $100 ,000 for the engineering", None)
    assert c["amount_usd"] == 100000.0


def test_closing_notice_is_cut_and_summary_names_adus():
    w = ("ARTICLE 4: To see if the Town will vote to borrow $6,850,000 for the Neary roof.\nProposed by: SELECT BOARD\n"
         "Select Board Recommendation: Support (5-0-0)\nSummary: This article funds the roof. And you are to give notice "
         "hereby by posting true and attested copies of the Warrant.\n")
    assert tm.parse_warrant(w)[0]["summary"] == "This article funds the roof."
    c = tm.classify("To see if the Town will vote to amend the Zoning Code, § 174-2 Definitions, as follows: ...", None,
                    "Warrant Article 9 updates the Accessory Dwelling Unit (ADU) bylaw to comply with state law.")
    assert c["vote_required"] == "majority"
