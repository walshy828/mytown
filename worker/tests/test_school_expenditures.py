"""Monthly expenditure reports read from stored School Committee packets."""
from __future__ import annotations

from datetime import date
from pathlib import Path

from test_collect_db import ROOT, FakeHttp, settings  # noqa: F401  (pytest fixture)

from towndigest import db
from towndigest.adapters.school_expenditures import parse_reports
from towndigest.ai.cards import split_pages
from towndigest.config import load_town
from towndigest.runner import run_town

FX = Path(__file__).parent / "fixtures"
TEXT = (FX / "school_expenditure_report.txt").read_text()


def test_parse_report_lines_pages_and_totals():
    [r] = parse_reports(split_pages(TEXT))
    assert (r.prefix, r.fiscal_year, r.period_start, r.as_of) == ("301", 2027, date(2026, 11, 1), date(2026, 11, 30))
    assert (r.first_page, r.last_page) == (22, 23)
    by = {ln.account: ln for ln in r.lines}
    assert len(r.lines) == 4                      # the Woodward line printed twice is kept once
    audit = by["301.5.1100.19.401.246.0100.5.301.000.53800.0"]
    assert audit.values == [5000.0, 0.0, 0.0, 5000.0, 6000.0, -1000.0] and audit.page == 22
    finn = by["301.5.2420.12.830.270.0100.5.301.000.58500.0"]
    assert finn.description == "NEW EQ UNDER $5000 - FINN" and finn.location_code == "12" and finn.object_code == "58500"
    roof = by["301.5.4220.21.400.000.0100.5.301.000.53800.0"]
    assert roof.page == 23 and roof.function_code == "4220" and roof.program_code == "0"
    assert r.functions["2305"] == "TEACHERS SALARIES"
    assert r.problems() == []


def test_report_with_a_missing_line_is_flagged():
    text = TEXT.replace("301.5.4220.21.400.000.0100.5.301.000.53800.0", "garbled account")
    [r] = parse_reports(split_pages(text))
    assert any(p.startswith("gl_budget lines add to") for p in r.problems())
    assert parse_reports(split_pages(text.replace("Grand Total:", "Total:")))[0].problems() == ["no Grand Total row was read"]


def _add_doc(conn, doc_id: int, body: str) -> None:
    conn.execute("""INSERT INTO documents (id, town_slug, source_id, kind, external_key, title, url, content_hash, body)
                    VALUES (%s,'southborough-ma','ssc-drive','packet',%s,'SSC packet',%s,'h',%s)""",
                 (doc_id, f"k{doc_id}", f"https://example.org/{doc_id}.pdf", body))


def test_collect_stores_reconciled_reports_once(settings):
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        _add_doc(conn, 1, TEXT)
        _add_doc(conn, 2, TEXT)                   # the same month reprinted in a later packet
        _add_doc(conn, 3, TEXT.replace("11/30/2026", "12/31/2026").replace("$5,000.00                 $0.00", "$5,500.00                 $0.00", 1))
        conn.commit()
    for day in (11, 12):
        run_town(settings, town, sources=["school-expenditures"], http=FakeHttp({}), today=date(2026, 12, day))
    with db.connect(settings.database_url) as conn:
        reps = conn.execute("SELECT entity, as_of, document_id, lines, budget_balance FROM expenditure_reports ORDER BY as_of").fetchall()
        assert [(r["entity"], r["as_of"], r["document_id"], r["lines"]) for r in reps] == [("southborough-k8", date(2026, 11, 30), 1, 4)]
        assert float(reps[0]["budget_balance"]) == 49919.0
        loc = conn.execute("""SELECT location, sum(gl_budget) AS b FROM expenditure_lines GROUP BY 1 ORDER BY 1""").fetchall()
        assert {r["location"]: float(r["b"]) for r in loc} == {
            "District-wide (PreK-8)": 5000.0, "Finn School": 2250.0, "Trottier Middle School": 10000.0, "Woodward School": 2244169.0}
        st = db.get_state(conn, "southborough-ma", "school-expenditures", "doc:3")
        assert st["stored"] == [] and "gl_budget lines add to" in st["problems"][0]
        run = conn.execute("SELECT errors FROM runs ORDER BY id").fetchall()
        assert len(run[0]["errors"]) == 1 and run[1]["errors"] == []   # the bad report is reported once
