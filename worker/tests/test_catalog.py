from datetime import date
from pathlib import Path

import pytest

from towndigest import catalog
from towndigest.catalog import clean_title, guess_year, parse_archive_index, parse_archive_list, parse_view_location

FX = Path(__file__).parent / "fixtures"
TODAY = date(2026, 12, 22)      # some rules keep only current files


def triage_title(title, ext=None, collection=None, **kw):
    return catalog.triage_title(title, ext, collection, **{"today": TODAY, **kw})


@pytest.mark.parametrize("slug,title,ext", [
    ("FY27-Select-Board-Goalspdf", "FY27 Select Board Goals", "pdf"),
    ("20261209-SB-School-Committee-Agenda", "20261209 SB School Committee Agenda", None),
    ("Police-Chief-Fiscal-Year-2023-to-Fiscal-Year-2025-PDF", "Police Chief Fiscal Year 2023 to Fiscal Year 2025", "pdf"),
    ("Bluebird-Photojpg", "Bluebird Photo", "jpg"),
    ("pdf", "pdf", None),
])
def test_clean_title(slug, title, ext):
    assert clean_title(slug) == (title, ext)


def test_parse_view_location():
    assert parse_view_location("https://southboroughma.gov/DocumentCenter/View/6039/FY27-Select-Board-Goalspdf?bidId=") == (6039, "FY27-Select-Board-Goalspdf")
    assert parse_view_location(None) is None
    assert parse_view_location("/Home") is None


def test_parse_archive_pages():
    lists = parse_archive_index((FX / "archive_index.html").read_text())
    assert (42, "Select Board - Annual Town Reports") in lists
    assert all(amid > 0 for amid, _ in lists)
    items = dict(parse_archive_list((FX / "archive_amid42.html").read_text()))
    assert len(items) == 10
    assert items[102] == "Annual Report - 2022 (PDF)"


@pytest.mark.parametrize("title,year", [
    ("FY27 Select Board Goals", 2027), ("20261209 SB School Committee Agenda", 2026),
    ("Open Space and Recreation Plan 2019", 2019), ("Hearing 12-9-2026", 2026), ("Bluebird", None),
])
def test_guess_year(title, year):
    assert guess_year(title) == year


@pytest.mark.parametrize("title,ext,collection,doc_type,keep,board", [
    ("Police Logs 11 30 2026", None, None, "log", False, "police"),
    ("FY27 Select Board Goals", "pdf", None, None, None, "select-board"),
    ("Fiscal Year 2026 Real Estate Commitment", None, None, "tax_record", False, None),
    ("Annual Report 2022", "pdf", "Select Board - Annual Town Reports", "report", True, "select-board"),
    ("20261209 SB School Committee Agenda", None, None, "agenda", False, "school-committee"),
    ("Open Space and Recreation Plan Chapter 5", None, None, "plan", True, "open-space"),
    ("Definitive Subdivision Plan Lot 4", None, None, "map", False, None),
    ("ZBA Decision 12 Main St Variance", None, None, "decision", True, "zoning-board-of-appeals"),
    ("Invitation to Bid Paving 2026", None, None, "bid", False, None),
    ("Bluebird", "jpg", None, "image", False, None),
    ("Domino's Pizza", None, None, None, None, None),
])
def test_rule_triage(title, ext, collection, doc_type, keep, board):
    t = triage_title(title, ext, collection)
    if doc_type is None:
        assert t is None
        return
    assert (t.doc_type, t.keep) == (doc_type, keep)
    assert t.board == board


@pytest.mark.parametrize("title,ext,folder,source,expect_image", [
    ("Trail Committee Seal", None, None, "documentcenter", False),          # "committee" -> model
    ("Turtle on a Rock", None, None, "documentcenter", True),
    ("Sky Blue Separate Garbage Campaign Post", None, None, "documentcenter", True),   # "Separate" is not "rate"
    ("Southborough Police Shield", None, None, "documentcenter", True),
    ("20231002 3 Lyman Street Stonewall Removal Stamped Legal Ad", None, None, "documentcenter", False),
    ("2025 New Water Rates", None, None, "documentcenter", False),
    ("Turtle on a Rock", "pdf", None, "documentcenter", False),             # has an extension
    ("Turtle on a Rock", None, "Departments / DPW", "documentcenter", False),   # listed in a folder
    ("Turtle on a Rock", None, None, "archive", False),
])
def test_unlisted_image_rule(title, ext, folder, source, expect_image):
    t, v = catalog.rule_triage(title, ext, None, folder, source)
    is_image = bool(t and t.rule == "unlisted-image")
    assert is_image == expect_image
    if is_image:
        assert (v["doc_type"], v["keep"], v["by"]) == ("image", False, "rule:unlisted-image")


@pytest.mark.parametrize("title,folder,rule,doc_type,keep,high", [
    # "plan" in a folder name or a non-plan title is not a must-read plan
    ("Environmental Monitor Notice", "Departments / Public Works / Highway / Vegetation Management Plan Information",
     "vegetation-plan", "plan", False, False),
    ("Southborough State ARPA Funds (PDF)", "Boards & Committees / American Rescue Plan Act (ARPA) Committee",
     "arpa", "budget", True, False),
    ("2023.05.26 130 Main St-ANR Plan-submitted", "Boards & Committees / Planning Board", "anr-plan", "map", False, False),
    ("O & M Plan", "Departments / Public Works / Storm Water", "om-plan", "plan", False, False),
    ("Participant Enrollment Governmental 457(b) Plan", "Departments / Senior Center", "hr-benefits", "other", False, False),
    ("2021 MP QR Code (PDF)", "Boards & Committees / Master Plan Committee", "image-title", "image", False, False),
    ("Cordaville Road Project 25% Design Plan", "Departments / Public Works / DPW Projects", "map", "map", False, False),
    ("1.08 Search Warrant Affidavits", "Departments / Police Department / SPD Policies & Procedures",
     "police-manual", "policy", True, False),
    # real plans still are
    ("Chapter 3: Housing (PDF)", "Boards & Committees / Economic Development Committee / 2008 Master Plan",
     "plan", "plan", True, True),
    ("2022 Water System Master Plan", "Departments / Public Works / Water", "plan", "plan", True, True),
    # files in a 40B application folder are sorted by their own titles
    ("2024.09.20 Notice of Decision - Park Central Comprehensive Permit",
     "Boards & Committees / Zoning Board of Appeals / Park Central 2023 Comprehensive Permit Application",
     "project-decision-old", "decision", True, False),
    ("2024.11.13 Lighting Plan of Land at 120 Turnpike Road Southborough rev 11-12-24",
     "Boards & Committees / Zoning Board of Appeals / 120 Turnpike 2023 Comprehensive Permit Application",
     "engineering-plan", "map", False, False),
    ("Planning Board Comment Letter to ZBA 12.4.2023",
     "Boards & Committees / Zoning Board of Appeals / 120 Turnpike 2023 Comprehensive Permit Application",
     "project-paperwork", "other", False, False),
    ("Application to Modify 2019 Special Permit Decision (Land Donation)",
     "Boards & Committees / Zoning Board of Appeals / 120 Turnpike 2023 Comprehensive Permit Application",
     "project-decision-old", "decision", True, False),
    ("Flagg School CPC Application 2024", "Boards & Committees / Community Preservation Committee",
     "funding-application-old", "other", False, False),
])
def test_rules_that_look_past_the_word_plan(title, folder, rule, doc_type, keep, high):
    t = triage_title(title, "pdf", folder)
    assert (t.rule, t.doc_type, t.keep, t.high_value) == (rule, doc_type, keep, high)


def test_select_board_goals_falls_to_model():
    # "Goals" has no rule on purpose: the model should decide (it's a plan-like policy document).
    assert triage_title("FY27 Select Board Goals") is None
    assert "plan" in catalog.DOC_TYPES


@pytest.mark.parametrize("title,doc_type,board", [
    ("20261202 Select Board Packet", "packet", "select-board"),
    ("Gov Study Flyer", "flyer", None),
    ("20261207 NS Regional School Committee Joint Meeting Agenda", "agenda", "regional-school-committee"),
    ("20261202 LBOT Agenda", "agenda", "library"),
    ("20261216 ROV Agenda", "agenda", "town-clerk"),
    ("Thanksgiving holiday hours flyer", "flyer", None),
])
def test_rules_from_first_sample(title, doc_type, board):
    t = triage_title(title)
    assert (t.doc_type, t.board) == (doc_type, board)


def test_high_value_rules():
    assert triage_title("Annual Report 2022", "pdf", "Select Board - Annual Town Reports").high_value
    assert triage_title("FY24 Budget Recommend").high_value
    assert triage_title("Open Space and Recreation Plan 2019").high_value
    assert not triage_title("ZBA Decision 12 Main St Variance").high_value
    assert not triage_title("20261202 Select Board Agenda").high_value


@pytest.mark.parametrize("title,doc_type,keep,board", [
    ("Word on Common Pic", "image", False, None),
    ("WoTCS Vol 30 PIC", "image", False, None),
    ("hq720", "image", False, None),
    ("Screenshot 2025 08 04 103827", "image", False, None),
    ("Volume 45 Word on Common Street", "newsletter", False, None),
    ("Volume 31 Word on the Common Street", "newsletter", False, None),
    ("2026 ATE Pulled papers summary 217 1030 am", "other", False, "town-clerk"),
    ("Deputy Town Clerk Job PostingFeb2026 rev 1", "other", False, "town-clerk"),
    ("health agent job description 09 2025", "other", False, None),
    ("2027 Blue MedicareRX PDP Opt26 SOB", "other", False, None),
    ("FY26 Insurance Premium Rate Sheet as of 712025", "other", False, None),
    ("DPW CBA FY26 FY28 fully executed", "contract", True, "public-works"),
    ("FIREFIGHTERS CONTRACT FY26 FY28 Fully executed", "contract", True, "fire"),
    ("Town Administrator Contract FY26 FY28 fully executed", "contract", True, None),
    ("Health Director Contract 2024 2027", "contract", True, None),
    ("RECC District Agreement Amendment 1", "contract", True, "metrowest-recc"),
    ("25 26 Snow Contractor Agreement", "contract", True, None),
    ("Home Improvement Contract", "form", False, None),
    ("Ballantine Contract July 2026 June 2029", "contract", True, None),
    ("Board of Directors November 20 2024", "minutes", True, "metrowest-recc"),
    ("Ops Committee April 1 2025", "minutes", True, "metrowest-recc"),
    ("MetroWest RECC District Operation Committee 03 04 2025", "minutes", True, "metrowest-recc"),
    ("Board of Directors Agenda June 3 2025", "agenda", False, "metrowest-recc"),
])
def test_rules_from_second_sample(title, doc_type, keep, board):
    t = triage_title(title)
    assert (t.doc_type, t.keep, t.board) == (doc_type, keep, board)


@pytest.mark.parametrize("title,doc_type,keep,high_value", [
    # Engineering drawings are maps, not must-read plans; real plans still are.
    ("20260309 Postdevelopment Drainage Area Plan 250 Turnpike Rd rev 01282026", "map", False, False),
    ("20240605 Site Layout Plan for Alternative Building Location at 120 Turnpike Road", "map", False, False),
    ("20250320 120 Turnpike Easement Plan", "map", False, False),
    ("COSTCO Locus Plan", "map", False, False),
    ("ADA Self Evaluation and Transition Plan 2024 Southborough VOLUME 1", "plan", True, True),
    ("071924 Pavement Management Plan Report Final by BETA Group", "plan", True, True),
    ("Southborough Whole House Standard Plan Requirements 20240731", "form", False, False),
    ("Zoning Map", "map", False, False),
    # SAP = Salary Administration Plan.
    ("FY26 Salary Administration Plan SAP", "policy", True, False),
    ("SAP FY27 clean version website", "policy", True, False),
    # Warrants: posting certificates and election warrants are routine; a draft is kept in its own year, not must-read.
    ("20260411 Police Chief Certification of Warrant Posting", "other", False, False),
    ("2024 State Primary Warrant", "legal_notice", False, False),
    ("Signed Warrant Annual Town Election 51226", "legal_notice", False, False),
    ("20260205 Draft Warrant Article for the ATM", "warrant", True, False),
    ("20251007 HMR Draft Warrant Article 4396302 v9", "warrant", False, False),
    ("20260411 Official Warrant", "warrant", True, True),
    ("2024 ATM Warrant", "warrant", True, True),
    # Annual reports that are not the Town Report.
    ("2024 Southboro MS4 Yr 6 Annual Report", "report", False, False),
    ("ANNUAL REPORT FOR RAFFLE PERMITS SOUTHBOROUGH", "form", False, False),
    ("2025 Annual Report", "report", True, True),
    # Applications: blank forms are skipped, project and CPA funding requests are kept.
    ("Special Permit Downtown District Application", "form", False, False),
    ("250 Turnpike Road Comprehensive Permit Application filed May 23 2024", "other", False, False),
    ("Town Common CPA Application ATM 2025", "other", True, False),
    ("CPA Application ATM 2026 FILLABLE", "form", False, False),
    ("20240701 Notice of Decision 6 Parker Street SP VAR DTS Copy", "decision", True, False),
    # 40B correspondence.
    ("20241030 Waivers List 120 Turnpike Road 40B 103024 clean", "other", False, False),
    ("20250520 Ltr to ZBA 760 CMR 56053 250 Turnpike 40B DTS", "other", False, False),
    ("20241220 HSH 250 Turnpike Rd Peer Review", "study", False, False),
    # Patterns the model kept sorting the same way.
    ("SPD Logs 412025 462025", "log", False, False),
    ("2024 02 29 Pare SoilGas", "report", False, False),
    ("Building Comm Local Job Ad August 2025", "other", False, False),
    ("EyeMed Enrollment Form FY27", "other", False, False),
    ("Retiree Health Plan Details", "other", False, False),
    ("Libertarian specimen ballot", "other", False, False),
    ("20250513 ATE Official Results", "other", False, False),
    ("Southborough Official Results State Election November 5 2024", "other", False, False),
    ("Campaign Finance Report CPF M102", "other", False, False),
    ("Overdue Meeting Minutes Report 422026", "other", False, False),
    ("MetroWest RECC District 09 25 2024", "minutes", True, False),
    ("MetroWest RECC District Agenda 12 12 2024", "agenda", False, False),
    ("25 26 Winter Parking Ban", "flyer", False, False),
    ("Cordaville Road Closure Notice", "flyer", False, False),
    ("Governance Study Public Listening Session", "flyer", False, False),
    ("Home Improvement Contractor Contract", "form", False, False),
])
def test_rules_from_triage_review(title, doc_type, keep, high_value):
    t = triage_title(title)
    assert (t.doc_type, t.keep, t.high_value) == (doc_type, keep, high_value), t.rule


def test_neary_building_committee_board():
    assert triage_title("NBC Full Presentation") is None   # left to the model, but its board is known
    assert catalog.guess_board("NBC Office Hours 1252025") == "school-committee"


def test_parse_folder_listing():
    kids = catalog.parse_folder_children({"Data": [
        {"Text": "Boards \u0026 Committees", "Value": "118", "LoadOnDemand": True, "ParentID": "1", "Children": None},
        {"Text": "Benefits", "Value": "432", "LoadOnDemand": False, "ParentID": "1", "Children": None},
        {"Text": "broken", "Value": None}]})
    assert kids == [(118, "Boards & Committees", True), (432, "Benefits", False)]
    docs, total = catalog.parse_folder_documents({"TotalCount": 30, "Documents": [
        {"ID": 5347, "DisplayName": " Enrollment  Form ", "Description": "Harvard Pilgrim enrollment form",
         "FileType": "pdf", "FileSize": 71, "LastModifiedDateString": "Dec 17, 2025",
         "URL": "/DocumentCenter/View/5347/Enrollment-Form"},
        {"ID": 1394, "DisplayName": "2021 Master Plan (PDF)", "FileType": "pdf", "URL": "/DocumentCenter/View/1394/x"},
        {"ID": 6000, "DisplayName": "", "Description": "", "FileType": None, "FileSize": 0,
         "LastModifiedDateString": None, "URL": "/DocumentCenter/View/6000/Site-Plan-Rev-2pdf"}]})
    assert total == 30
    assert docs[0] == catalog.ListedDoc(5347, "Enrollment Form", "Enrollment-Form", "pdf",
                                        "Harvard Pilgrim enrollment form", 71, __import__("datetime").date(2025, 12, 17))
    assert docs[1].title == "2021 Master Plan"
    assert (docs[2].title, docs[2].ext, docs[2].description, docs[2].file_kb, docs[2].modified_on) == (
        "Site Plan Rev 2", "pdf", None, None, None)


@pytest.mark.parametrize("path,board", [
    ("Boards & Committees / Planning Board / Minutes", "planning-board"),
    ("Boards & Committees / Capital Improvement & Planning Committee", "capital-improvement-planning-committee"),
    ("Boards & Committees / Master Plan Committee", "master-plan-committee"),
    ("Departments / Public Works / Water", "public-works"),
    ("Boards & Committees", None),
    ("Benefits", None),
    (None, None),
])
def test_board_from_folder(path, board):
    assert catalog.board_from_folder(path) == board


def test_slug_key_matches_listing_and_probe_slugs():
    assert catalog.slug_key("PPO") == catalog.slug_key("PPOpdf")
    assert catalog.slug_key("FY27-Select-Board-Goals") == catalog.slug_key("FY27-Select-Board-Goalspdf")


PB, ZBA = "Boards & Committees / Planning Board", "Boards & Committees / Zoning Board of Appeals"
TA, TC, DPW = "Departments / Town Administrator", "Departments / Town Clerk", "Departments / Public Works"


@pytest.mark.parametrize("title,folder,rule,keep", [
    # The review of December 2026: kinds that were read and then marked not useful.
    ("Board of Directors - July 9, 2025", f"{TA} / RECC Docs / Meeting Minutes & Agendas / Board of Directors Minutes / 2025", "recc-minutes-old", True),
    ("Hiring Procedure", f"{TA} / Employee Information & Policies", "staff-policy", True),
    ("Fire Chief 2024-2027", f"{TA} / Employee Contracts", "staff-contract", True),
    ("Speed Regulation 7674", f"{DPW} / Highway / Traffic Regulations / Speed Regulations", "traffic-regulation", True),
    ("Fiscal Year 2024 Real Estate Assessments", "Departments / Assessors / Assessment Information", "property-listing", False),
    ("SouthboroughCCR2024", f"{DPW} / Water", "water-quality", False),
    ("Tobacco Sales Southborough Regulations", "Departments / Health Department", "policy", True),
    ("2026.04.22 Notice of Decision 12 Wood Street Special Permit", f"{ZBA} / ZBA Decisions / 2026 Decisions", "zoning-decision", True),
    ("6-8 Turnpike Road - Appeal", f"{ZBA} / ZBA Decisions / 2016", "zoning-decision", True),
    ("MBTA District - 1A", f"{PB} / New MBTA Docs for Website", "mapping-exhibit", False),
    ("CPA Application ATM 2027 FILLABLE", "Boards & Committees / Community Preservation Committee", "blank-form", False),
    # The same kinds, when they matter.
    ("2026.07.22 Notice of Decision 21 Coslin Drive Variance (Costco)", f"{ZBA} / ZBA Decisions / 2026 Decisions", "project-decision", True),
    ("Capital Planning Policy", "Boards & Committees / Select Board / Select Board Policies", "key-policy", True),
    ("2026.12.15 Select Board Public Hearing - Tree Policy", f"{TC} / Rules and Regulations Hearing Notices", "rule-change", True),
    ("2026.07.21 Two Family Dwelling Bylaw Redline", f"{ZBA} / Town Meeting Information", "zoning-change", True),
    ("2026.12.08 Nitsch-Costco-Traffic Peer Review Subm 2", f"{PB} / Website Documents", "project-review", True),
    ("Project Eligibility Letter - 250 Turnpike Road", f"{ZBA} / 250 Turnpike 2024 Comprehensive Permit", "key-letter", True),
    ("FY27_TS_RulesRegs Approved 8-11-26", f"{DPW} / Transfer Station Information", "rates", True),
    ("FY2027 Water Rate Schedule", f"{DPW} / Water", "rates", True),
    ("FY2024 Water Rate Schedule", f"{DPW} / Water", "rates-old", False),
    ("ATM 2026.04.11 Minutes -FINAL", f"{TC} / Town Meetings", "minutes", True),
    ("Article 36 - Amend Town Code", f"{TC} / Town Meetings / 2026.04.11 ATM", "town-meeting-article", True),
    ("Article 36 - Amend Town Code", f"{TC} / Town Meetings / 2024.03.23 ATM", "town-meeting-article-old", False),
    ("Fay Memorial Park rev 2", "Boards & Committees / Community Preservation Committee / CPC Applications STM Fall 2026", None, None),
    ("2026.12.14 Historical Commission", TC, "bare-agenda", False),
])
def test_rules_from_december_review(title, folder, rule, keep):
    t = triage_title(title, "pdf", folder)
    assert (t.rule if t else None, t.keep if t else None) == (rule, keep)


@pytest.mark.parametrize("title,folder,keep,search_only", [
    ("Board of Directors - July 9, 2025", f"{TA} / RECC Docs / Meeting Minutes & Agendas / Board of Directors Minutes / 2025", True, True),
    ("Ops Committee - April 28, 2026", f"{TA} / RECC Docs / Meeting Minutes & Agendas / Ops Committee Minutes / 2026", True, False),
    ("MetroWest RECC District Agenda 12-12-2024", f"{TA} / RECC Docs / Meeting Minutes & Agendas / Meeting Agendas / 2024", False, False),
    ("Fire CBA FY25-FY28", "Departments / Fire Department", True, True),
    ("IMA - Regional Dispatch", "Boards & Committees / Select Board", True, False),
    ("RECC District Agreement Amendment 1", f"{TA} / RECC Docs", True, False),
    ("Host Community Agreement", None, True, True),
    ("2026.04.22 Notice of Decision 12 Wood Street Special Permit", f"{ZBA} / ZBA Decisions / 2026 Decisions", True, True),
    ("Fire Chief 2024-2027", f"{TA} / Employee Contracts", True, True),
    ("Remote Work Policy", f"{TA} / Employee Information & Policies", True, True),
    ("HMO Handbook", "Departments / Treasurer / Collector / Treasurer Employee Information & Personnel Documents", False, False),
    ("Capital Planning Policy", "Boards & Committees / Select Board / Select Board Policies", True, False),
    ("Blank Contract", None, False, False),
])
def test_search_only_files_are_downloaded_but_not_for_ai(title, folder, keep, search_only):
    t = triage_title(title, "pdf", folder, today=TODAY)
    assert (t.keep, t.search_only, t.high_value and t.search_only) == (keep, search_only, False), t.rule


def test_a_linked_contract_stays_search_only_and_a_linked_policy_does_not():
    v = lambda title: catalog.rule_triage(title, "pdf", None, None, "documentcenter", linked=True, today=TODAY)[1]
    assert (v("Police CBA FY29 FY31")["keep"], v("Police CBA FY29 FY31")["search_only"]) == (True, True)
    assert (v("Tobacco Regulations")["keep"], v("Tobacco Regulations")["search_only"]) == (True, False)


def test_undated_file_goes_by_its_last_change():
    t = lambda d: triage_title("COSTCO-Cover Letter", "pdf", PB, dated=d)
    assert t(date(2026, 9, 28)).keep and t(None).keep
    assert (t(date(2021, 9, 28)).rule, t(date(2021, 9, 28)).keep) == ("project-letter-old", False)


@pytest.mark.parametrize("title,keep", [
    ("20261221 Notice of Decision Variance 25 Walnut Drive", True), ("Police CBA FY29 FY31", True),
    ("Tobacco Regulations", True), ("Holiday Hours Flyer", False), ("Zoning Map", False), ("Dominos Pizza", True),
])
def test_a_news_flash_link_outranks_the_routine_rules(title, keep):
    assert catalog.rule_triage(title, "pdf", None, None, "documentcenter", linked=True, today=TODAY)[1]["keep"] is keep


CPC = "Boards & Committees / Community Preservation Committee"


@pytest.mark.parametrize("title,folder,rule,keep,search_only", [
    ("REVISED CPA Water Tower Application (3) (1)", f"{CPC} / CPC Applications STM Fall 2026", "funding-application", True, True),
    ("Town Common CPA-Application-ATM-2025", f"{CPC} / CPA Applications for Town Meeting 2025", "funding-application", True, True),
    ("Fayville - CPC - Application (1)", f"{CPC} / CPA Applications for Town Meeting 2026", "funding-application", True, True),
    ("Flagg School CPC Application 2024", CPC, "funding-application-old", False, False),
    ("CPA Application ATM 2026 FILLABLE", CPC, "blank-form", False, False),
    ("CPC Application Handbook", CPC, "application", False, False),
    ("CPA Exemption Application", "Departments / Assessors", "application", False, False),     # a tax form
    ("Neary CPA Application 2026", CPC, "project-application", True, False),                    # a large project: AI reads it
    ("120 Turnpike Road Comprehensive Permit Application Submission", None, "project-application", True, False),
])
def test_funding_applications_are_search_only(title, folder, rule, keep, search_only):
    t = triage_title(title, "pdf", folder, today=date(2026, 12, 23))
    assert (t.rule, t.keep, t.search_only) == (rule, keep, search_only)
