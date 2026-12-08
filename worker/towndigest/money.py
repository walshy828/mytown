"""Pull the money story out of the town's own budget documents, for the web app's Money page.

Three tables, each parsed from the text of a document we already store (no AI, no hand typing):

* **Revenue & spending outlook** ("REVCAP"): the Select Board's sheet that sets revenue against spending for
  four years and ends in the *levy balance*, the room left under the Proposition 2½ limit. Page 2 of the
  FY27 proposed budget detail.
* **Debt by project**: the Treasurer/Collector debt page of the same document lists principal and interest for
  each borrowing, five years running, plus which ones are *excluded* debt (voted outside the levy limit).
* **Future debt payments**: the long-term debt note in the audited financial statements, principal and
  interest due by year until the last bond is paid.

Payoff years are not printed per project, so they are *estimated* from the payment pattern: on a bond repaid in
equal principal installments, interest falls each year by (principal paid × rate). That gives the rate, then the
balance (interest ÷ rate, plus half a year's principal for semiannual interest), then the years left. Every
estimate is labelled as one on the site.

Run:  python -m towndigest.money --out ../web/content/money        (needs DATABASE_URL)
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
from pathlib import Path

NUM = r"-?[\d,]+(?:\.\d+)?"


def _num(s: str) -> float:
    s = s.strip().rstrip("$")
    return 0.0 if s in ("-", "") else float(s.replace(",", ""))


def page(text: str, n: int) -> str:
    """The text of one page, by the extractor's '--- page N ---' markers."""
    m = re.search(rf"--- page {n} ---\n(.*?)(?=\n--- page \d+ ---|\Z)", text, re.S)
    return m.group(1) if m else ""


# ---------------- revenue & spending outlook ----------------

def parse_revcap(pg: str) -> dict:
    """Rows of the four-year REVCAP sheet: {"years": [...], "rows": [{section, label, values}]}."""
    years = None
    rows = []
    section = "revenue"
    for line in pg.splitlines():
        s = line.strip()
        if years is None:
            ys = re.findall(r"FY(20\d\d)", s)
            if len(ys) >= 4:
                years = [int(y) for y in ys[:4]]
            continue
        if s in ("TOWN", "SCHOOL"):
            section = s.lower()
            continue
        if re.match(r"20\d\d RECAP", s):
            section = "charges"
            continue
        m = re.match(rf"^([A-Z][A-Z0-9 &.\-/½]+?)\s{{2,}}({NUM})\s+({NUM})\s+({NUM})\s+({NUM})(?:\s|$)", s)
        if not m:
            continue
        label = re.sub(r"\s+", " ", m.group(1)).strip()
        if label.startswith("TOTAL") or label in ("LEVY BALANCE",):
            sec = {"TOTAL TOWN": "town", "TOTAL SCHOOL": "school", "TOTAL CHARGES": "charges"}.get(label, "total")
        else:
            sec = section
        if label == "TOTAL EXPENDITURES" or label == "LEVY BALANCE":
            sec = "total"
        rows.append({"section": sec, "label": label, "values": [_num(m.group(i)) for i in range(2, 6)]})
    return {"years": years or [], "rows": rows}


# ---------------- debt by project ----------------

_ROW = re.compile(r"^\s*(\d{3})\s+(.+?)\s{2,}(.*)$")


def _right_aligned(cells: str, n: int = 5) -> list[float]:
    toks = [t for t in cells.split() if not t.endswith("%")]
    toks = [t for t in toks if re.fullmatch(rf"{NUM}|-", t)]
    vals = [_num(t) for t in toks][-n:]
    return [0.0] * (n - len(vals)) + vals


def parse_debt_projects(pg: str) -> dict:
    """Principal and interest by project for five fiscal years, from the Treasurer/Collector debt page."""
    years = [int("20" + y) for y in re.findall(r"FY(?:20)?(\d\d)\b", pg.split("59100")[0])][-5:]
    block = None
    seen: dict[tuple[str, str], int] = {}
    out: dict[str, dict] = {}
    for line in pg.splitlines():
        if re.search(r"59100\s+Long Term Debt Principal", line):
            block = "principal"; continue
        if re.search(r"59150\s+Long Term Debt Interest", line):
            block = "interest"; continue
        if re.search(r"^\s*5(7880|9250)", line):
            block = None; continue
        if not block:
            continue
        m = _ROW.match(line)
        if not m:
            continue
        code, name = m.group(1), re.sub(r"\s+", " ", m.group(2)).strip()
        # Two issues can share a code and a name (two Breakneck Hill bonds): number them in order.
        k = (block, f"{code}|{name}")
        seen[k] = seen.get(k, 0) + 1
        key = f"{code}|{name}|{seen[k]}"
        p = out.setdefault(key, {"code": code, "name": name, "issue": seen[k], "principal": [0.0] * 5, "interest": [0.0] * 5})
        p[block] = _right_aligned(m.group(3))
    return {"years": years, "projects": list(out.values())}


def excluded_names(pg: str) -> dict[str, str]:
    """Project name → 'town' or 'school' for lines marked EXCLUDED DEBT on the project-totals page."""
    out = {}
    for line in pg.splitlines():
        m = re.search(r"^\s*(.+?)\s{2,}[\d,]+\s+(TOWN|SCHOOL) EXCLUDED DEBT", line)
        if m:
            out[re.sub(r"\s+", " ", m.group(1)).strip()] = m.group(2).lower()
    return out


def estimate_payoff(p: dict, years: list[int]) -> dict | None:
    """Rate, balance and last payment year from the last two years of principal and interest (see module doc)."""
    pr, it = p["principal"], p["interest"]
    if pr[-1] <= 0:
        return None
    if not any(it):
        return None   # an interest-free state loan (e.g. MWRA Title V): the pattern says nothing about its term
    if it[-1] <= 0:
        return {"rate": None, "balance": pr[-1], "payoff_fy": years[-1], "years_left": 1}
    if pr[-2] <= 0 or it[-2] <= it[-1]:
        return None
    rate = (it[-2] - it[-1]) / pr[-2]
    if not 0.005 <= rate <= 0.08:
        return None
    balance = it[-1] / rate + pr[-1] / 2
    left = max(1, math.ceil(balance / pr[-1] - 0.15))
    return {"rate": round(rate, 4), "balance": round(balance, -3), "payoff_fy": years[-1] + left - 1, "years_left": left}


# ---------------- future payments (audited statements) ----------------

def parse_future_payments(pg: str) -> list[dict]:
    """Governmental-activities principal and interest due by year (bonds + direct borrowings)."""
    rows = []
    gov = False
    for line in pg.splitlines():
        s = line.strip()
        if s.startswith("Governmental Activities") and not rows:
            gov = True; continue
        if s.startswith("Business-Type") and rows:
            break
        if not gov:
            continue
        m = re.match(rf"^(20\d\d(?:-20\d\d)?)\s+({NUM})\$?\s+({NUM})\$?\s+({NUM}|-)\$?\s+({NUM}|-)\$?", s)
        if m:
            span = m.group(1)
            a, b = (int(x) for x in (span.split("-") if "-" in span else (span, span)))
            rows.append({"years": span, "from": a, "to": b,
                         "principal": _num(m.group(2)) + _num(m.group(4)), "interest": _num(m.group(3)) + _num(m.group(5))})
    return rows


# ---------------- run ----------------

def _doc(conn, doc_id: int) -> dict:
    with conn.cursor() as cur:
        cur.execute("SELECT id, title, url, body FROM documents WHERE id = %s", (doc_id,))
        r = cur.fetchone()
    return {"id": r["id"], "title": r["title"], "url": r["url"], "body": r["body"] or ""}


def build(budget_doc: dict, audit_doc: dict | None) -> dict:
    text = budget_doc["body"]
    rev_page = next(n for n in range(1, 6) if "REVCAP" in page(text, n) and re.search(r"FY20\d\d\s+FY20\d\d\s+FY20\d\d\s+FY20\d\d", page(text, n)))
    debt_page = next(n for n in range(50, 400) if re.search(r"Treasurer/Collector \(Debt\)", page(text, n)))
    totals_page = next(n for n in range(1, 20) if "PROJECT TOTALS DEBT" in page(text, n) and "EXCLUDED DEBT" in page(text, n))
    revcap = parse_revcap(page(text, rev_page))
    debt = parse_debt_projects(page(text, debt_page))
    excl = excluded_names(page(text, totals_page))
    for p in debt["projects"]:
        p["excluded"] = excl.get(p["name"])
        p["estimate"] = estimate_payoff(p, debt["years"])
    src = {"document_id": budget_doc["id"], "title": budget_doc["title"], "url": budget_doc["url"]}
    out = {
        "revcap": {**revcap, "source": {**src, "page": rev_page}},
        "debt": {**debt, "source": {**src, "page": debt_page, "excluded_page": totals_page}},
    }
    if audit_doc:
        a = audit_doc["body"]
        pno = next(n for n in range(20, 80) if "Payments on long-term debt due in future years" in page(a, n))
        out["future_payments"] = {"rows": parse_future_payments(page(a, pno)),
                                  "source": {"document_id": audit_doc["id"], "title": audit_doc["title"], "url": audit_doc["url"], "page": pno}}
    return out


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--budget-doc", type=int, default=172, help="documents.id of the proposed budget detail")
    ap.add_argument("--audit-doc", type=int, default=203, help="documents.id of the latest audited financial statements")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)
    from .db import connect
    with connect(os.environ["DATABASE_URL"]) as conn:
        data = build(_doc(conn, args.budget_doc), _doc(conn, args.audit_doc) if args.audit_doc else None)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "money.json").write_text(json.dumps(data, indent=1) + "\n")
    print(f"wrote {args.out / 'money.json'}: {len(data['revcap']['rows'])} outlook rows, "
          f"{len(data['debt']['projects'])} debt projects, {len(data.get('future_payments', {}).get('rows', []))} payment rows")


if __name__ == "__main__":
    main()
