from towndigest import capital

PAGES = {31: "F. DPW - 35,000 GVW Cab & Chassis $262,425 $262,425 (FC) G. Fire - Brush Truck(S-24) $ 75,000 "
             "K. replacement of the existing 2014 Rotary mobile column vehicle lift system"}


def row(**kw):
    r = {"page": 31, "fiscal_year": 2027, "department": "DPW", "item": "Cab and chassis", "amount": 262425,
         "stage": "warrant", "quote": "F. DPW - 35,000 GVW Cab & Chassis $262,425"}
    r.update(kw)
    return r


def test_good_rows_pass():
    data = {"rows": [row(), row(item="Brush truck", department="Fire", amount=75000, quote="Brush Truck(S-24) $ 75,000"),
                     row(item="Lift", amount=None, asset_year=2014, quote="the existing 2014 Rotary mobile column vehicle lift")]}
    assert capital.check_rows(data, PAGES, "") == []


def test_bad_rows_named():
    errs = capital.check_rows({"rows": [
        row(amount=262426),
        row(stage="bought"),
        row(quote="not printed here"),
        row(page=99),
        row(fiscal_year=27),
        row(asset_year=2003),
    ]}, PAGES, "")
    text = "\n".join(errs)
    assert "amount 262,426 is not printed" in text
    assert "stage must be one of" in text
    assert "quote is not on page 31" in text
    assert "page 99 is not in the document" in text
    assert "fiscal_year must be a year" in text
    assert "asset_year 2003 is not printed" in text


def test_capital_pages_takes_next_page():
    pages = {1: "intro", 2: "Capital budget article: truck $95,000", 3: "continued", 4: "nothing"}
    assert capital.capital_pages(pages) == [2, 3]


def test_payments_and_totals_rejected():
    errs = capital.check_rows({"rows": [row(item="Front-end loader (lease payment)"),
                                        row(item="Library renovation: bond payment"),
                                        row(item="Capital equipment (article total)")]}, PAGES, "")
    assert sum("not a capital item" in e for e in errs) == 3
