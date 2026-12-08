from pathlib import Path

import pytest

from towndigest import catalog
from towndigest.catalog import clean_title, guess_year, parse_archive_index, parse_archive_list, parse_view_location, triage_title

FX = Path(__file__).parent / "fixtures"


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
    ("Board of Directors November 20 2024", "minutes", False, "metrowest-recc"),
    ("Ops Committee April 1 2025", "minutes", False, "metrowest-recc"),
    ("MetroWest RECC District Operation Committee 03 04 2025", "minutes", False, "metrowest-recc"),
    ("Board of Directors Agenda June 3 2025", "agenda", False, "metrowest-recc"),
])
def test_rules_from_second_sample(title, doc_type, keep, board):
    t = triage_title(title)
    assert (t.doc_type, t.keep, t.board) == (doc_type, keep, board)
