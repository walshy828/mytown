"""School budget books: line-item parsing (no network)."""
from __future__ import annotations

from pathlib import Path

from towndigest.adapters.school_budgets import find_books, line_rows, parse_line_items

FX = Path(__file__).parent / "fixtures"
ENTITIES = {"southborough-k8": {"link": r"^Southborough FY \d{4} Budget Booklet"},
            "regional": {"link": r"^Regional FY \d{4} Budget Booklet"}}


def test_parse_line_items():
    lines, grand = parse_line_items((FX / "school_budget_book_excerpt.txt").read_text())
    by = {l.account: l for l in lines}
    sup = by["301.5.1210.40.101.120.0100.5.301.000.51100.0"]
    assert sup.description == "SALARY SUPERINTENDENT" and sup.values == [67734.60, 69753.0, 72179.0, 72179.0]
    assert sup.function_code == "1210" and sup.function_name == "SUPERINTENDENT" and sup.location_code == "40"
    wood = by["301.5.2305.11.108.120.0100.5.301.000.51100.0"]
    assert wood.description == "SALARIES TEACHERS - WOODWARD" and wood.location_code == "11" and wood.program_code == "0"
    assert wood.function_name == "TEACHERS SALARIES"
    assert grand is None


def test_description_with_dollar_sign_and_wrapped_lines():
    text = ("301.5.2210.11.830.269.0100.5.301.000.58500.0 NEW EQ <$5000 WOOD $0.00 $847.90 $1,000.00 $1,000.00 $0.00 0.00\n"
            "301.5.2420.12.830.270.0100.5.301.000.58500.0 NEW EQ UNDER $5000 -\nFINN\n$835.37 $1,395.68 $2,250.00 $2,250.00 ($50.00) (2.15)\n"
            "Func:  INSTRUCTIONAL NEW EQUIPMENT - 2420 $6,054.27 $2,998.60 $9,200.00 $8,700.00 ($500.00) (5.43)\n"
            "Grand Total: $1.00 $2.00 $3.00 $4.00 $0.00 0.00\n")
    lines, grand = parse_line_items(text)
    assert [l.description for l in lines] == ["NEW EQ <$5000 WOOD", "NEW EQ UNDER $5000 - FINN"]
    assert lines[1].values[2:] == [2250.0, 2250.0] and lines[1].function_name == "INSTRUCTIONAL NEW EQUIPMENT"
    assert grand == [1.0, 2.0, 3.0, 4.0]


def test_columns_map_to_years_and_basis():
    lines, _ = parse_line_items((FX / "school_budget_book_excerpt.txt").read_text())
    rows = [(fy, basis) for fy, basis, ln, _ in line_rows(lines[:1], 2027, {})]
    assert rows == [(2024, "actual"), (2025, "actual"), (2026, "approved"), (2027, "budget")]


def test_find_books():
    html = ('<a href="/x/a.pdf">Southborough FY 2027 Budget Booklet</a><a href="/x/b.pdf">Regional FY 2026 Budget Booklet</a>'
            '<a href="/x/c.pdf">Northborough FY 2027 Budget Booklet</a><a href="/x/d.pdf">Southborough FY 2026 Public Hearing Documents</a>')
    books = find_books(html, "https://example.org/budget", ENTITIES)
    assert [(b["entity"], b["year"]) for b in books] == [("southborough-k8", 2027), ("regional", 2026)]
