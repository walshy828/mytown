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
Summary: Raises the personal property tax exemption from $1,500 to $2,500.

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


# Shapes copied from the Town Clerk's minutes (April 2026 ATM, October 2026 STM): consent list, declared votes,
# clicker counts, amendments, a heading lost on a page with no text.
MINUTES = """--- page 1 ---
Report of the Southborough Town Clerk
Minutes of the Annual Town Meeting
Town Moderator Paul M. Cimino called the meeting to order at
10:    18 a.m. and announced that a quorum of more than 100 voters was present; 207  voters attended the meeting.
Motion: To move   and pass Articles 1 and 4 as printed in the Warrant as a consent list passed.
ARTICLE 1:  To see if the Town will vote, pursuant to G.L. c. 41, §1B to change the position of the Town Clerk.
Proposed by:  SELECT BOARD
Summary:  This article is the first of two steps in making the Town Clerk an appointed position.
This Article was moved as printed in the Warrant and passed as part of the consent list.
ARTICLE 2: To see if the Town will vote to amend the Zoning Code relative to two-family dwellings.
Proposed by:   SELECT BOARD
Summary:       This article updates the Zoning Bylaw relative to Two-   Family Dwellings.
Motion: T  o move the Article as printed in the Warrant.
Amendment #1: To amend the motion by:
(1) strike "and data centers"
Motion t  o move the question passed by Moderator declared 2/3 majority.
Amendment # 1 failed by clicker vote: Yes   50, No 73.
A motion was made to amend the main motion as follows: add a definition
Motion to amend the main motion passed by Moderator declared majority.
Motion to move Article 2 as amended failed by clicker vote: Favor 85 / Opposed 80 (This
article did not receive the required two-thirds vote.)
ATM 2026.04.11 Minutes -FINAL.docx                            2
--- page 3 ---
Report of the Southborough Town Clerk
ARTICLE 3:  To see if the Town will vote to transfer from Free Cash a sum not to exceed $175,000.
--- page 4 ---
--- page 5 ---
; or do or act anything in relation thereto.
Proposed by:  BOARD OF ASSESSORS
Summary: Raises the personal property tax exemption from $1,500 to $2,500.
Motion: To move the Article as printed in the Warrant.
Motion passed by Moderator declared 2/3 majority.
Approved by the Attorney General on August 28, 2026.
Motion to dissolve the 2026 Annual Town Meeting passed at 2: 36     p.m.
"""


def test_parse_minutes_results():
    sums = {1: "This article is the first of two steps in making the Town Clerk an appointed position.",
            2: "This article updates the Zoning Bylaw relative to Two-Family Dwellings.",
            3: "This article funds a study of the Neary School and what it would cost to fix it.",
            4: "Raises the personal property tax exemption from $1,500 to $2,500."}
    out, facts, warns = tm.parse_minutes(MINUTES, sums)
    assert facts == {"attendance": 207, "moderator": "Paul M. Cimino"}
    assert out[1]["action"] == "consent" and not out[1]["motion_differs"]
    a2 = out[2]
    assert (a2["action"], a2["method"], a2["yes"], a2["no"], a2["threshold"]) == ("failed", "clicker", 85, 80, "two_thirds")
    assert [(x["result"], x["yes"], x["no"]) for x in a2["amendments"]] == [("failed", 50, 73), ("passed", None, None)]
    assert "short of the two thirds needed" in a2["note"]
    # Article 3's heading sits over Article 4's result (Article 3's page has no text): matched by the summary
    assert 3 not in out and out[4]["action"] == "passed" and out[4]["threshold"] == "two_thirds"
    assert out[4]["page"] == 5 and "Attorney General on August 28, 2026" in out[4]["note"]
    assert any("belongs to Article 4" in w for w in warns)


def test_hand_notes_attach_to_minutes_results(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        ids = []
        for key, body in (("w:2", WARRANT), ("m:2", MINUTES)):
            db.upsert_document(conn, town.slug, source_id="catalog", kind="town_doc", external_key=key,
                               url=f"https://t/{key}.pdf", content_hash=key, body=body)
            ids.append(conn.execute("SELECT id FROM documents WHERE external_key=%s", (key,)).fetchone()["id"])
        conn.commit()
        d: Path = tmp_path / town.slug
        d.mkdir(parents=True)
        (d / "town_meetings.yaml").write_text(yaml.safe_dump({"town_meetings": [{
            "id": "atm-2026-04-11", "kind": "annual", "date": "2026-04-11", "warrant_doc": ids[0], "minutes_doc": ids[1],
            "articles": [{"num": 1, "result_note": "Also needs a ballot vote.",
                          "next_steps": [{"what": "Ballot question", "date": "2027-05-11"}]},
                         {"num": 2, "result": "passed"}],
        }]}))
        rep = tm.load(conn, town.slug, tmp_path)
        m = rep["meetings"][0]
        assert rep["errors"] == [] and m["minutes_results"] == 3
        assert any("yaml says passed, the clerk's minutes say failed" in w for w in m["warnings"])
        o = conn.execute("SELECT note, next_steps, certified FROM tm_outcomes WHERE tm_key='atm-2026-04-11' AND num=1").fetchone()
        assert o["note"] == "Also needs a ballot vote." and o["next_steps"][0]["what"] == "Ballot question" and o["certified"]
        res = {r["num"]: r["result"] for r in conn.execute("SELECT num, result FROM warrant_articles WHERE meeting_key='atm-2026-04-11'")}
        assert res == {1: "passed", 2: "failed", 3: "unknown", 4: "passed"}   # certified minutes beat the hand row
        t = conn.execute("SELECT attendance, attendance_source FROM town_meetings WHERE tm_key='atm-2026-04-11'").fetchone()
        assert (t["attendance"], t["attendance_source"]) == (207, "minutes")


# Shapes copied from the Town Clerk's section of the annual reports (2013-2025).
def _report(*blocks: str) -> str:
    head = ("Proposed by:  BOARD OF SELECTMEN\nBoard of Selectmen Recommenda tion:  Support\n"
            "Advisory Commi ttee Recommendati      on:  Not Support\nSummary:  A summary of the article.\n")
    return "--- page 80 ---\n" + "".join(f"ARTICLE {i}:  To see if the Town will vote to do thing {i}.\n{head}{b}\n"
                                        for i, b in enumerate(blocks, 1))


def _actions(body: str) -> dict[int, str]:
    return {n: o["action"] for n, o in tm.parse_minutes(body)[0].items()}


def test_report_tidy_and_pages():
    body = "--- page 1 ---\nfront\n--- page 2 ---\nTown MeeƟng, Troƫer\xa0School\n--- page 3 ---\nelections\n"
    got = tm.tidy_report(tm.page_range(body, 2, 2))
    assert "Town Meeting, Trotter School" in got and "front" not in got and "elections" not in got
    assert got.startswith("--- page 2 ---")


def test_report_articles_keep_recommendations_and_stop_the_summary_at_the_motion():
    a = tm.parse_warrant(_report("MOTION MADE: That the Town vote yes.\nMOTION PASSED."))[0]
    assert {r["body"]: r["position"] for r in a["recs"]} == {"select-board": "support", "advisory": "not_support"}
    assert a["summary"] == "A summary of the article."


def test_report_rulings():
    got = _actions(_report(
        "MOTION MADE: That this article be indefinitely postponed.\n\nMOTION PASSED UNANIMOUSLY.",
        "MOTION TO INDEFINITELY POSTPONE THE ARTICLE PASSED BY MODERATOR DECLARED 2/3RD MAJORITY.",
        "MOTION MADE: To indefinitely postpone the Article.\nMOTION FAILED.\nMOTION PASSED BY MODERATOR DECLARED 2/3 MAJORITY.",
        "MOTION MADE: That the Town vote yes.\nMOTION FAILED.\nMOTION TO ADJOURN THE ANNUAL TOWN MEETING PASSED.",
        "MAIN MOTION PASSED: 80 in favor, 54 opposed\nMOTION TO ADVANCE ARTICLE 9 FAILED.",
        "MOTION MADE: That the Town vote yes.\nMOTION FAILED. 134 votes in favor, 69 opposed.\n"
        "MOTION MADE TO MOVE ARTICLES 37, 38 AND 39 FORWARD.\nMOTION PASSED.",
        "PASSED – CONSENT LIST.",
        "THE ARTICLE WAS NOT MOVED – NO ACTION TAKEN.\nAt 12:27 AM, A MOTION TO DISSOLVE THE ANNUAL TOWN MEETING PASSED.",
        "MOTION PASSED BY COUNTED VOTE: YEA – 182, NAY – 65\nAt 11:44 PM, it was voted unanimously to dissolve the meeting.",
    ))
    assert got == {1: "postponed_indefinitely", 2: "postponed_indefinitely", 3: "passed", 4: "failed", 5: "passed",
                   6: "failed", 7: "consent", 8: "passed_over", 9: "passed"}


def test_report_one_motion_for_several_articles():
    body = ("--- page 5 ---\nMOTION MADE: That the matters contained in Articles 1 and 2 be postponed indefinitely.\n"
            "MOTION PASSED.\nARTICLE 1:  To see if the Town will vote a.\nProposed by: X\nSummary: a.\n"
            "ARTICLE 2:  To see if the Town will vote b.\nProposed by: X\nSummary: b.\n")
    assert _actions(body) == {1: "postponed_indefinitely", 2: "postponed_indefinitely"}


def test_counts_in_either_order():
    assert tm.vote_count("YEA – 89 NAY – 61") == (89, 61)
    assert tm.vote_count("80 in favor, 54 opposed") == (80, 54)
    assert tm.vote_count("Yes 135 NO 153") == (135, 153)
    assert tm.vote_count("50 AYE, 76 NAY.") == (50, 76)


def test_report_recommendations_run_together():
    body = ("--- page 1 ---\nARTICLE 1:  To see if the Town will vote a.\nProposed by:  BOARD OF SELECTMEN   "
            "Board of Selectmen Recommenda. on:\nSupport   Advisory Committee Recommendation:  Sup-\n port\nSummary: a.\n")
    got = {r["body"]: r["position"] for r in tm.parse_warrant(body)[0]["recs"]}
    assert got == {"select-board": "support", "advisory": "support"}


def test_a_defeated_motion_to_reconsider_does_not_change_the_article_before_it():
    body = """ARTICLE 18: To see if the Town will appropriate a sum.
Proposed by: COMMUNITY PRESERVATION COMMITTEE

MOTION MADE:  That the Town vote to appropriate the sum.

MOTION PASSED UNANIMOUSLY.

MOTION MADE:  That the Town reconsider Article 34.
Requires a 2/3 vote.
MOTION DEFEATED.
"""
    out, _, _ = tm.parse_minutes(body)
    assert out[18]["action"] == "passed"


def test_misspelled_postponements_and_numbered_amendments():
    """The Clerk's spellings (2017-2024) used to read as "passed"."""
    got = _actions(_report(
        "MOTION TO INDEFINTELY POSPONE THE ARTICLE PASSED.",
        "MOTION TO IDEFINITELY POSTPONE THE ARTICLE PASSED.",
        "MOTION MADETO INDEFINTELY POSTPONE ARTICLE 3.\nMOTION PASSED.",
        "MOTION MADE: To pass it.\nMOTION TO INDEFINTIELY POSTPONE THE ARTICLE FAILED.\nMOTION PASSED.",
        "MOTION MADE: To pass it.\nFIRST AMENDMENT MADE: To strike a word.\nFIRST AMENDMENT PASSED.\nMOTION AS AMENDED PASSED.",
        "MOTION MADE: To pass it.\nAMENDMENT MADE: To strike $40.\nAMENDMENT FAILED.\nMOTION PASSED."))
    assert got == {1: "postponed_indefinitely", 2: "postponed_indefinitely", 3: "postponed_indefinitely", 4: "passed",
                   5: "passed_amended", 6: "passed"}


def test_a_recommendation_run_into_the_proposed_by_line():
    a = tm.parse_warrant("ARTICLE 2: To see if the Town will vote to do a thing.\nProposed by: BOARD OF SELECTMEN "
                         "Board of Selectmen Recommendation: Support\nSummary: A thing.\n")[0]
    assert a["proposed_by"] == "Select Board" and a["recs"][0]["position"] == "support"
