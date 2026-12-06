"""Town budget PDFs: parsing (no network) and an end-to-end import into fiscal_metrics."""
from __future__ import annotations

from datetime import date
from pathlib import Path

from towndigest import db
from towndigest.adapters.budget_documents import (
    DEFAULT_BUDGET_LINK, DEFAULT_SKIP_LINK, DEFAULT_TAX_HISTORY_LINK, find_links, merge, parse_budget_text,
    parse_tax_history,
)
from towndigest.config import load_town
from towndigest.runner import run_town
from towndigest.textutil import pdf_to_text

from test_collect_db import ROOT, FakeHttp, settings  # noqa: F401  (pytest fixture)

FX = Path(__file__).parent / "fixtures"
PAGE = "https://southboroughma.gov/588/Annual-Budgets"


def _figs(figures):
    return {(f["fiscal_year"], f["metric"]): f for f in figures}


def test_find_links_on_annual_budgets_page():
    links = find_links((FX / "annual_budgets_page.html").read_text(), PAGE,
                       DEFAULT_BUDGET_LINK, DEFAULT_SKIP_LINK, DEFAULT_TAX_HISTORY_LINK)
    labels = [l["label"] for l in links]
    assert labels[:6] == ["FY20 Budget (PDF)", "FY21 Budget (PDF)", "FY22 Budget (PDF)", "FY23 Budget",
                          "FY 24 Budget (PDF)", "FY25 Budget (PDF)"]
    assert not any("Detail" in l for l in labels)   # 350-page detail books are skipped
    assert links[-1]["kind"] == "tax_history"
    assert links[0]["url"] == "https://southboroughma.gov/Archive.aspx?ADID=91"


def test_parse_fy24_budget():
    f = _figs(parse_budget_text(pdf_to_text((FX / "southborough_fy24_budget.pdf").read_bytes()), 2024))
    assert f[(2024, "budget-recap:tax-rate")]["value"] == 13.91
    assert f[(2024, "budget-recap:tax-rate")]["unit"] == "usd_per_1000"
    assert f[(2022, "budget-recap:total-levy-limit")]["value"] == 50_687_812
    assert f[(2024, "budget-recap:prior-levy-limit")]["value"] == 50_172_301
    assert f[(2024, "budget-recap:levy-limit-before-exclusions")]["value"] == 52_147_244
    assert f[(2023, "budget-recap:revenue-certified-free-cash")]["value"] == 1_681_761
    assert f[(2024, "budget-recap:sbab-payments")]["value"] == 0
    assert f[(2022, "budget-recap:sbab-payments")]["value"] == -920_943          # (920,943)
    assert f[(2024, "budget-recap:town-employee-benefits")]["value"] == 4_275_591
    assert f[(2024, "budget-recap:school-employee-benefits")]["value"] == 5_158_458
    assert f[(2024, "budget-recap:assessed-value")]["value"] == 3_566_871_000    # reported in thousands
    # department table
    assert f[(2024, "department:police-department")]["value"] == 2_818_137
    assert f[(2022, "department:dpw")]["value"] == 2_492_467                      # "420,430,490 DPW"
    assert f[(2023, "department:town-counsel-153-sp-legal")]["value"] == 140_000
    assert f[(2024, "budget-by-function:public-safety")]["value"] == 5_580_869
    assert f[(2024, "budget-by-function:grand-total")]["value"] == 58_259_942
    # each department is also filed under the function subtotal that closes its block
    assert f[(2024, "budget-line:public-safety:police-department")]["value"] == 2_818_137
    assert f[(2022, "budget-line:public-works:dpw")]["value"] == 2_492_467
    lines = {m: x for (y, m), x in f.items() if y == 2024 and m.startswith("budget-line:public-safety:")}
    assert sum(x["value"] for x in lines.values()) == f[(2024, "budget-by-function:public-safety")]["value"]
    assert not any(m.startswith(("budget-line:town:", "budget-line:grand-total:")) for _, m in f)
    assert not any(x["proposed"] for x in f.values())                              # "ATM PASSED": all voted


def test_requested_columns_and_forecasts():
    text = """--- page 1 ---
Section 8: Requested List of Operating Budgets FY24 vs FY25

                                                                     FY 24                  FY 25
                         FY2025 REQUESTED                         APPROVED              REQUESTED              % Chg
             114 MODERATOR                                                    100                     100      0.00%
             121 ELECTED SELECTBOARD                                        4,000                   4,000      0.00%
             210 POLICE DEPARTMENT                                      2,818,137               2,921,046      3.65%
             TOTAL PUBLIC SAFETY                                        5,580,869               5,796,553      3.86%
--- page 2 ---
Section 4: 3 Year Estimate.
                                                FY2024         FY2025            FY2026
 TOTAL LEVY LIMIT                             54,079,766      55,868,744      57,806,649
 TAX RATE                                     13.91           13.93           14.58
"""
    f = _figs(parse_budget_text(text, 2025))
    assert f[(2024, "department:police-department")]["proposed"] is False
    assert f[(2025, "department:police-department")]["proposed"] is True
    assert f[(2025, "budget-by-function:public-safety")]["value"] == 5_796_553
    assert f[(2025, "budget-recap:tax-rate")]["proposed"] is True       # estimate table
    assert (2026, "budget-recap:tax-rate") not in f                      # forecast dropped


def test_parse_tax_history():
    f = _figs(parse_tax_history(pdf_to_text((FX / "southborough_tax_rate_history.pdf").read_bytes())))
    assert f[(2005, "tax-history:tax-rate")]["value"] == 12.68
    assert f[(2024, "tax-history:average-single-family-bill")]["value"] == 12_427
    assert len([k for k in f if k[1] == "tax-history:tax-rate"]) == 20


def test_merge_prefers_voted_then_following_year_recap():
    m = merge([
        {"doc_year": 2025, "url": "fy25", "figures": [
            {"fiscal_year": 2020, "metric": "x", "value": 1.0, "unit": "usd", "proposed": False},   # 5-yr history typo
            {"fiscal_year": 2025, "metric": "x", "value": 9.0, "unit": "usd", "proposed": True}]},
        {"doc_year": 2021, "url": "fy21", "figures": [
            {"fiscal_year": 2020, "metric": "x", "value": 2.0, "unit": "usd", "proposed": False}]},
        {"doc_year": 2026, "url": "fy26", "figures": [
            {"fiscal_year": 2025, "metric": "x", "value": 8.0, "unit": "usd", "proposed": False}]},
    ])
    assert m[(2020, "x")]["value"] == 2.0 and m[(2020, "x")]["source_url"] == "fy21"
    assert m[(2025, "x")]["value"] == 8.0 and m[(2025, "x")]["proposed"] is False


def test_collect_budget_documents(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    pdf = ("application/pdf", (FX / "southborough_fy24_budget.pdf").read_bytes())
    routes = {
        PAGE: ("text/html", (FX / "annual_budgets_page.html").read_bytes()),
        "https://southboroughma.gov/DocumentCenter/View/2867/FY24-BUDGET": pdf,
        "https://southboroughma.gov/DocumentCenter/View/2866/Tax-Rate--Bill-History":
            ("application/pdf", (FX / "southborough_tax_rate_history.pdf").read_bytes()),
    }
    fake = FakeHttp(routes)
    r = run_town(settings, town, http=fake, today=date(2026, 12, 5), sources=["annual-budgets"])
    # the other PDFs (five on the page, plus the configured FY26 request) aren't in the fake site: reported, the rest still imports
    assert len(r["errors"]) == 6 and all("404" in e["error"] for e in r["errors"])
    with db.connect(settings.database_url) as conn:
        def val(year, metric):
            row = conn.execute("SELECT value, source FROM fiscal_metrics WHERE fiscal_year=%s AND metric=%s",
                               (year, metric)).fetchone()
            return (float(row["value"]), row["source"]) if row else None
        assert val(2024, "department:police-department") == (2_818_137, "town_budget")
        assert val(2024, "budget-recap:tax-rate") == (13.91, "town_budget")
        assert val(2010, "tax-history:tax-rate") == (14.06, "town_budget")
        n1 = conn.execute("SELECT count(*) AS n FROM fiscal_metrics").fetchone()["n"]

    fake.calls.clear()
    r2 = run_town(settings, town, http=fake, today=date(2026, 12, 5), sources=["annual-budgets"])
    assert r2["new_items"] == 0
    with db.connect(settings.database_url) as conn:
        assert conn.execute("SELECT count(*) AS n FROM fiscal_metrics").fetchone()["n"] == n1


def test_upload_endpoint_saves_and_imports(settings):  # noqa: F811
    """POST /upload saves a Databank export under the report name and imports it in the background."""
    import json
    import threading
    import time
    import urllib.request
    from http.server import ThreadingHTTPServer

    from towndigest.api import make_handler

    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    s = settings.model_copy(update={"worker_api_token": "t0ken"})
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(s, {town.slug: town}, None))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{httpd.server_address[1]}"

    def post(query, body, token="t0ken"):
        req = urllib.request.Request(f"{base}/upload?{query}", data=body, method="POST", headers={"x-api-token": token})
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    csv = (FX / "databank_tax_rates_by_class.csv").read_bytes()
    try:
        assert post(f"town={town.slug}&name=tax-rates-by-class&ext=csv", csv, token="nope")[0] == 401
        assert post(f"town={town.slug}&name=../etc&ext=csv", csv)[0] == 400
        assert post(f"town={town.slug}&name=tax-rates-by-class&ext=exe", csv)[0] == 400
        code, body = post(f"town={town.slug}&name=tax-rates-by-class&ext=csv", csv)
        assert code == 202 and body["saved"] is True
        imported = s.data_dir / town.slug / "inbox" / "databank" / "imported" / "tax-rates-by-class.csv"
        for _ in range(100):
            if imported.exists():
                break
            time.sleep(0.1)
        assert imported.exists()
        with db.connect(s.database_url) as conn:
            row = conn.execute("SELECT value FROM fiscal_metrics WHERE fiscal_year=2026 AND metric='tax-rates-by-class:residential'").fetchone()
            assert float(row["value"]) == 15.92
    finally:
        httpd.shutdown()
