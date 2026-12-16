from datetime import date
from pathlib import Path

from towndigest.adapters.civicplus_agendacenter import parse_agenda_wrapper, parse_index
from towndigest.adapters.ma_databank_import import parse_databank, read_table
from towndigest.adapters.pdf_watch import parse_vacancies, summarize_by_committee
from towndigest.boards import clean_board_name, resolve_board, slugify
from towndigest.textutil import pdf_to_text

FX = Path(__file__).parent / "fixtures"
BASE = "https://southboroughma.gov"


def test_agenda_index_rows():
    rows = {r.agenda_id: r for r in parse_index((FX / "agendacenter_index.html").read_text(), BASE)}
    assert len(rows) == 6
    sb = rows["12022026-2088"]
    assert sb.meeting_date == date(2026, 12, 2)
    assert sb.category == "Select Board"
    assert sb.flags == ["revised"]
    assert sb.media_urls == ["https://youtu.be/RGynYhVqyEE"]
    assert sb.agenda_url == f"{BASE}/AgendaCenter/ViewFile/Agenda/_12022026-2088"
    assert rows["11182026-2070"].minutes_url == f"{BASE}/AgendaCenter/ViewFile/Minutes/_11182026-2070"
    assert rows["11162026-2066"].category == "Capital Improvement and Planning Committee"
    assert rows["12032026-2092"].canceled is True
    assert rows["12152026-2101"].canceled is False


def test_agenda_wrapper_prefers_revised():
    docs = parse_agenda_wrapper((FX / "agenda_wrapper.html").read_text(), BASE)
    assert [(d.kind, d.url, d.revised) for d in docs] == [
        ("agenda", f"{BASE}/DocumentCenter/View/9010", True),
        ("packet", f"{BASE}/DocumentCenter/View/9011", True),
    ]
    all_docs = parse_agenda_wrapper((FX / "agenda_wrapper.html").read_text(), BASE, prefer_revised=False)
    assert len(all_docs) == 4  # the duplicate absolute link and the map are dropped


def test_board_names():
    assert slugify("Capital Improvement & Planning Committee") == "capital-improvement-and-planning-committee"
    assert clean_board_name("Select Board Meeting - CANCELED") == "Select Board"
    idx = {slugify("Select Board"): 1, slugify("CIPC"): 2}
    assert resolve_board(idx, "Select Board Meeting - REVISED") == 1
    assert resolve_board(idx, "CIPC") == 2
    assert resolve_board(idx, "Trails Committee") is None


def test_vacancy_pdf():
    text = pdf_to_text((FX / "southborough_vacancies_2026-08-06.pdf").read_bytes())
    as_of, lines = parse_vacancies(text)
    assert as_of == date(2026, 8, 6)
    agg = summarize_by_committee(lines)
    assert agg["Advisory Committee"]["open_seats"] == 1
    assert "appointed by Moderator" in agg["Advisory Committee"]["details"][0]
    assert agg["Emergency Planning Committee - Sara Title III"]["open_seats"] == 11
    assert agg["PILOT Committee"]["open_seats"] == 3
    assert agg["Zoning Board Of Appeals"]["details"] == ["1 seat, Alternate, appointed by Select Board"]
    assert sum(a["open_seats"] for a in agg.values()) == 48  # matches the handoff's "48 listed seats"


def test_databank_long_format():
    rows = read_table(FX / "databank_tax_rates_by_class.csv")
    m = parse_databank(rows, "tax-rates-by-class", "Southborough", 276)
    res = {(x["fiscal_year"], x["metric"]): x for x in m}
    assert res[(2026, "tax-rates-by-class:residential")]["value"] == 15.92
    assert res[(2026, "tax-rates-by-class:residential")]["unit"] == "usd_per_1000"
    assert res[(2025, "tax-rates-by-class:commercial")]["value"] == 15.40
    assert (2026, "tax-rates-by-class:open-space") not in res      # blank cell skipped
    assert all(fy in (2025, 2026) for fy, _ in res)                # neighbours excluded


def test_databank_wide_format():
    rows = read_table(FX / "databank_free_cash_wide.csv")
    m = parse_databank(rows, "free-cash", "Southborough", None)
    assert [(x["fiscal_year"], x["value"]) for x in m] == [(2023, 4120000), (2024, 3880500), (2025, -12)]
    assert m[0]["unit"] == "usd"


def test_databank_parse_all_keeps_other_municipalities_and_the_town_filter_still_works():
    from towndigest.adapters.ma_databank_import import is_town, parse_all
    rows = parse_all(read_table(FX / "databank_free_cash_wide.csv"), "free-cash")
    assert {r["municipality"] for r in rows} == {"Southborough", "Sudbury"}
    sud = [r for r in rows if r["municipality"] == "Sudbury" and r["fiscal_year"] == 2025]
    assert sud and sud[0]["value"] == 5_200_000
    assert not any(is_town(r, "Southborough", None) for r in sud)


def test_databank_votes_parse_strings_dates_and_kinds():
    from towndigest.adapters.ma_databank_import import is_vote_report, parse_votes
    rows = [
        ["DOR Code", "Municipality", "Fiscal Year", "Vote Date", "Win / Loss", "Yes Votes", "No Votes", "Vote Type", "Department", "Description", "Amount"],
        ["277", "Southborough", "1991", "1990-05-01 00:00:00", "WIN", "1,426", "632", "Override", "SCHOOL", "School  operating", "11000"],
        ["277", "Southborough", "1992", "1991-05-01 00:00:00", "LOSS", "500", "700", "Underride", "GENERAL", "Cut", ""],
        ["999", "Elsewhere", "1992", "1991-05-01 00:00:00", "WIN", "1", "2", "Override", "X", "Y", "5"],
        ["277", "Southborough", "1993", "", "WIN", "1", "2", "Override", "X", "no date", "5"],
    ]
    assert is_vote_report(rows, "whatever")
    v = parse_votes(rows, "prop25-override", "Southborough", 277)
    assert [(x["kind"], x["won"], x["yes"], x["no"], x["amount"]) for x in v] == [
        ("override", True, 1426, 632, 11000.0), ("underride", False, 500, 700, None)]
    assert str(v[0]["vote_date"]) == "1990-05-01" and v[0]["description"] == "School operating"

    debt = [["DOR Code", "Municipality", "Fiscal Year", "Vote Date", "Description", "Department", "Win / Loss", "Number Yes", "Number No"],
            ["277", "Southborough", "2027", "2026-05-12", "Neary Roof Replacement", "School", "WIN", "762", "217"]]
    d = parse_votes(debt, "prop25-debt", "Southborough", 277)
    assert d[0]["kind"] == "debt_exclusion" and d[0]["amount"] is None and d[0]["yes"] == 762
    assert parse_votes([[*debt[0]], ["277", "Southborough", "2000", "2000-05-01", "x", "y", "WIN", "1", "2"]], "prop25-capital", "Southborough", 277)[0]["kind"] == "capital_exclusion"


def test_databank_cherry_sheets_read_every_sheet_with_per_section_years():
    from towndigest.adapters.ma_databank_import import is_cherry_sheet, parse_cherry
    yrs = ["2020", "2021", "2022", "2023", "2024"]
    receipts = [
        ["Education", "", "", "", "", ""],
        ["Education", *yrs],
        ["Chapter 70", "1", "2", "3", "4", "5"],
        ["Education Offset Items", "-", "-", "-", "-", "-"],
        ["Public Libraries", "7", "7", "7", "7", "7"],
        ["", "", "", "", "", ""],
        ["General Government", "", "", "", "", ""],
        ["General Government", *reversed(yrs)],                     # this section lists its years the other way round
        ["Public Libraries", "10", "20", "30", "40", "50"],
        ["Offset", "-", "-", "-", "-", "-"],
        ["Total Estimated Receipts", "100", "-", "300", "400", "500"],
    ]
    charges = [
        ["County Assessments", "", "", "", "", ""],
        ["Programs:", *yrs],
        ["County Tax", "5", "5", "5", "5", "5"],
        ["Total Estimated Charges", "9", "9", "9", "9", "9"],
    ]
    sheets = [("Receipts", receipts), ("Assessments & Charges", charges)]
    assert is_cherry_sheet(sheets)
    out = {(m["metric"], m["fiscal_year"]): m["value"] for m in parse_cherry(sheets, "cherry-sheets")}
    assert out[("cherry-sheets:receipts:chapter-70", 2024)] == 5
    assert out[("cherry-sheets:charges:county-tax", 2020)] == 5
    assert out[("cherry-sheets:charges:total-estimated-charges", 2022)] == 9
    # a line name used in two sections keeps its section; each section's own year order is respected
    assert out[("cherry-sheets:receipts:general-government-public-libraries", 2024)] == 10
    assert out[("cherry-sheets:receipts:general-government-public-libraries", 2020)] == 50
    assert out[("cherry-sheets:receipts:education-public-libraries", 2020)] == 7
    assert ("cherry-sheets:receipts:total-estimated-receipts", 2021) not in out    # "-" cell skipped
    assert out[("cherry-sheets:receipts:total-estimated-receipts", 2024)] == 500
