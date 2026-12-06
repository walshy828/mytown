"""Import the town's own budget PDFs (e.g. Southborough's "Annual Budgets" page) into fiscal_metrics.

The page lists one budget document per fiscal year ("FY24 Budget (PDF)") plus a tax-rate history.
Each budget document holds, in layout text:
  * a revenue/expenditure recap: label + one column per fiscal year (levy, tax rate, free cash, totals)
  * the operating budget by department: "210 POLICE DEPARTMENT  2,486,596  2,551,068  2,818,137  10.47%"
    with "TOTAL PUBLIC SAFETY" style subtotals per function
  * sometimes a tax-rate history: "2023  14.76  -9.3%  11,860  5.6%  ..."

Metrics written (source `town_budget`, or `town_budget_proposed` for requested figures not yet voted):
  department:<slug>              one department's appropriation
  budget-by-function:<slug>      function subtotals (general-government, public-safety, education, ...)
  budget-line:<function>:<slug>  the same department appropriations, filed under the function subtotal they roll
                                 up into (the "TOTAL EDUCATION" row closes the departments listed above it)
  budget-recap:[<section>-]<slug> recap lines (section = revenue | charges | town | school)
  tax-history:tax-rate / tax-history:average-single-family-bill

Several documents cover the same year (a five-year history in one, the voted figure in another). Each
document is parsed on its own and kept in source_state; the merged series is rebuilt from all of them:
a voted figure beats a requested one; then the document for the following year (its recap of the year just
closed) beats multi-year history tables, which sometimes carry copy errors. Projections (years after the
document's own budget year) are dropped.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .. import db
from ..boards import slugify
from ..config import Source
from ..runctx import RunContext
from ..textutil import is_pdf, pdf_to_text, sha256

SOURCE = "town_budget"
PARSER_VERSION = 3          # bump when parsing changes: stored documents are re-read even if the PDF is unchanged
SOURCE_PROPOSED = "town_budget_proposed"

DEFAULT_BUDGET_LINK = r"^\s*FY\s*'?\d{2,4}\s+Budget\b"
DEFAULT_SKIP_LINK = r"detail"
DEFAULT_TAX_HISTORY_LINK = r"tax\s*rate.*history"

_FY_TOKEN = re.compile(r"\bFY\s?'?(\d{4}|\d{2})\b", re.I)
_YEAR_STATUS = re.compile(r"\b(20\d{2})\s+(RECAP|APPROVED|REQUESTED|PROPOSED|RECOMMENDED|ACTUAL|BUDGET)\b", re.I)
_BARE_YEARS = re.compile(r"^\s*(?:20\d{2}\s+){1,}20\d{2}\s*$")
_STATUS_WORD = re.compile(r"\b(RECAP|APPROVED|REQUESTED?|PROPOSED|RECOMMENDED|ACTUAL|ESTIMATED?|PROJECTED)\b", re.I)
_NUM = re.compile(r"^\(?-?\$?\d[\d,]*(?:\.\d+)?\)?$")
_PCT = re.compile(r"^-?\d[\d,]*(?:\.\d+)?%$")
_DEPT_CODE = re.compile(r"^\d{3}(?:[,/]\d{3})*\s+\S")
_PROPOSED = {"REQUEST", "REQUESTED", "PROPOSED", "RECOMMENDED", "ESTIMATE", "ESTIMATED", "PROJECTED"}

# Recap labels that start a new section (they carry no numbers themselves, or end the previous one).
_SECTION_AFTER = {"total-levy-limit": "revenue", "total-revenue": "charges", "total-town": "", "total-school": ""}
_NO_SECTION = {"tax-rate", "assessed-value", "levy-balance", "avg-res-tax-bill"}
# The same recap line is spelled differently from year to year.
_ALIASES = {"gen-liability-ins": "gen-liability-insurance", "settmnt-nboro": "settlement-nboro",
            "school-settlement-nboro": "settlement-nboro", "school-settmnt-nboro": "settlement-nboro",
            "lease-debt-g-fund": "lease-debt", "total-other": "total-other-revenues",
            "debt-and-capital-exemption-voted": "debt-cap-exempt", "state-and-county-charges": "state-county-charges",
            # function subtotals in the department table
            "total-debt-service-general-fund": "total-debt-service-gen-fund",
            "total-unclassified-insurance": "total-liability-insurance"}
_SECTION_LABEL = {"TOWN": "town", "SCHOOL": "school"}
_RECAP_MARKERS = {"total-levy-limit", "tax-rate", "total-revenue", "total-expenditures"}


def _year(tok: str) -> int:
    y = int(tok)
    return 2000 + y if y < 100 else y


def _num(s: str) -> float | None:
    s = s.strip()
    if not _NUM.match(s):
        return None
    neg = s.startswith("(") and s.endswith(")")
    v = float(s.strip("()").replace(",", "").replace("$", ""))
    return -v if neg else v


@dataclass
class Header:
    years: list[int]
    status: list[str | None]


@dataclass
class Table:
    header: Header
    rows: list[tuple[str, list[float]]] = field(default_factory=list)


def _header(line: str, nxt: list[str]) -> Header | None:
    """A column header: two or more fiscal years (FY2022 / FY 22 / "2022 RECAP" / bare "2023 2024 2025")."""
    spans: list[tuple[int, int, int, str | None]] = []   # (start, end, year, status)
    ys = [(m.start(), m.end(), int(m.group(1)), m.group(2).upper()) for m in _YEAR_STATUS.finditer(line)]
    if len(ys) >= 2:
        spans = ys
    else:
        fy = list(_FY_TOKEN.finditer(line))
        if len(fy) >= 2:
            spans = [(m.start(), m.end(), _year(m.group(1)), None) for m in fy]
        elif _BARE_YEARS.match(line):
            spans = [(m.start(), m.end(), int(m.group()), None) for m in re.finditer(r"20\d{2}", line)]
    if len(spans) < 2:
        return None
    # A title token may lead the columns ("FY2024   FY 22   FY 23   FY 24"): keep the rising run at the end.
    while len(spans) >= 2 and any(spans[i][2] >= spans[i + 1][2] for i in range(len(spans) - 1)):
        spans = spans[1:]
    if len(spans) < 2:
        return None
    years = [s[2] for s in spans]
    status = [s[3] for s in spans]
    # Status words often sit on the next line under each year ("APPROVED  APPROVED  REQUESTED").
    for ln in nxt[:2]:
        words = [(m.start() + m.end()) / 2 for m in _STATUS_WORD.finditer(ln)]
        if not words:
            continue
        names = [m.group().upper() for m in _STATUS_WORD.finditer(ln)]
        for i, (a, b, _, s) in enumerate(spans):
            if s:
                continue
            centre = (a + b) / 2
            best = min(range(len(words)), key=lambda k: abs(words[k] - centre))
            if abs(words[best] - centre) <= 14:
                status[i] = names[best]
        break
    return Header(years, status)


def _row(line: str, n: int) -> tuple[str, list[float]] | None:
    """Label + at least n numbers, cells separated by 2+ spaces (layout text)."""
    cells = [c for c in re.split(r"\s{2,}", line.strip()) if c]
    if len(cells) < n + 1 or not re.search(r"[A-Za-z]", cells[0]):
        return None
    vals: list[float] = []
    for c in cells[1:]:
        if _PCT.match(c):
            break
        v = _num(c)
        if v is None:
            break
        vals.append(v)
    return (cells[0].strip(), vals[:n]) if len(vals) >= n else None


def split_tables(text: str) -> list[Table]:
    lines = text.splitlines()
    tables: list[Table] = []
    cur: Table | None = None
    for i, line in enumerate(lines):
        if line.startswith("--- page "):
            cur = None   # tables never continue across pages in these documents
            continue
        h = _header(line, lines[i + 1:i + 3])
        if h:
            if cur is not None and cur.header.years == h.years:
                # The same columns again: a second "2022 RECAP" line mid-table, or the real header under a
                # title like "Operating Budgets FY24 vs FY25". Keep any status words it adds.
                cur.header.status = [a or b for a, b in zip(cur.header.status, h.status)]
                continue
            cur = Table(h)
            tables.append(cur)
            continue
        if cur is None:
            continue
        r = _row(line, len(cur.header.years))
        if r:
            cur.rows.append(r)
        elif line.strip() in _SECTION_LABEL:
            cur.rows.append((line.strip(), []))
    return tables


def _kind(t: Table) -> str | None:
    labels = [l for l, v in t.rows if v]
    # Recap first: some years prefix recap lines with account codes too ("910 EMPLOYEE BENEFITS").
    if len({slugify(_strip_code(l)) for l in labels} & _RECAP_MARKERS) >= 2:
        return "recap"
    if sum(1 for l in labels if _DEPT_CODE.match(l)) >= 3:
        return "departments"
    return None


def _strip_code(label: str) -> str:
    """'100-299,400-699 TOWN BUDGET' / '420,430,490 DPW' -> 'TOWN BUDGET' / 'DPW'."""
    return re.sub(r"^[\d][\d,/\-]*\s+", "", label)


def parse_budget_text(text: str, doc_year: int) -> list[dict]:
    """[{fiscal_year, metric, value, unit, proposed}] from one budget document's text."""
    out: list[dict] = []
    for t in split_tables(text):
        kind = _kind(t)
        if not kind:
            continue
        years, status = t.header.years, t.header.status
        projection = max(years) > doc_year
        section = ""
        seen: dict[str, int] = {}
        pending: list[tuple[str, list[dict]]] = []   # departments waiting for their function subtotal row
        for label, vals in t.rows:
            if not vals:
                section = _SECTION_LABEL.get(label, section)
                continue
            slug = slugify(_strip_code(label))
            slug = _ALIASES.get(slug, slug)
            if kind == "departments":
                if slug == "grand-total":
                    metric = "budget-by-function:grand-total"
                elif slug.startswith("total-"):
                    metric = f"budget-by-function:{slug[len('total-'):]}"
                else:
                    metric = f"department:{slug}"
            else:
                if slug in ("town-budget", "schools-budget"):
                    section = "town" if slug == "town-budget" else "school"
                plain = not section or slug.startswith("total-") or slug in _NO_SECTION or section in slug
                base = slug if plain else f"{section}-{slug}"
                # The levy block repeats "LEVY": first the prior limit, then the limit before exclusions.
                if slug == "levy" and not section:
                    base = "prior-levy-limit" if not seen.get("levy") else "levy-limit-before-exclusions"
                    seen["levy"] = 1
                metric = f"budget-recap:{base}"
                section = _SECTION_AFTER.get(slug, section)
            unit = "usd_per_1000" if metric.endswith(":tax-rate") else "usd"
            figs: list[dict] = []
            for y, st, v in zip(years, status, vals):
                if y > doc_year:
                    continue   # forecast
                proposed = y == doc_year and ((st or "").upper() in _PROPOSED or projection)
                if metric == "budget-recap:assessed-value":
                    v, unit_ = v * 1000, "usd"   # reported in thousands
                else:
                    unit_ = unit
                figs.append({"fiscal_year": y, "metric": metric, "value": v, "unit": unit_, "proposed": proposed})
            out.extend(figs)
            if kind == "departments":
                if metric.startswith("department:") and slug != "sub-total":
                    pending.append((slug, figs))
                elif metric.startswith("budget-by-function:"):
                    fn = metric.split(":", 1)[1]
                    if fn not in ("grand-total", "town"):
                        out.extend({**f, "metric": f"budget-line:{fn}:{d}"} for d, fs in pending for f in fs)
                    pending = []
    return out


_TAX_ROW = re.compile(r"^\s*(20\d{2}|19\d{2})\s{2,}(\d+\.\d+)\s{2,}-?[\d.]+%\s{2,}([\d,]+)\s{2,}-?[\d.]+%")


def parse_tax_history(text: str) -> list[dict]:
    """Rows of "year  tax-rate  %inc  avg single-family bill  %inc ..." (Tax Rate and Bill History)."""
    out = []
    for line in text.splitlines():
        m = _TAX_ROW.match(line)
        if m:
            y = int(m.group(1))
            out.append({"fiscal_year": y, "metric": "tax-history:tax-rate", "value": float(m.group(2)),
                        "unit": "usd_per_1000", "proposed": False})
            out.append({"fiscal_year": y, "metric": "tax-history:average-single-family-bill",
                        "value": float(m.group(3).replace(",", "")), "unit": "usd", "proposed": False})
    return out


def doc_year_from(label: str, text: str) -> int | None:
    for s in (label, text[:400]):
        m = _FY_TOKEN.search(s)
        if m:
            return _year(m.group(1))
    return None


def merge(docs: list[dict]) -> dict[tuple[int, str], dict]:
    """docs: [{doc_year, figures}] -> best figure per (year, metric): voted beats requested, then newest doc."""
    best: dict[tuple[int, str], tuple[tuple, dict]] = {}
    for d in docs:
        for f in d["figures"]:
            # A voted figure beats a requested one. Then prefer the document closest to the year after
            # (its recap of the year just closed) over five-year history tables that copy older numbers.
            near = -abs((d["doc_year"] or 0) - (f["fiscal_year"] + 1)) if d["doc_year"] else -9999
            rank = (0 if f["proposed"] else 1, near, d["doc_year"] or 0)
            k = (f["fiscal_year"], f["metric"])
            if k not in best or rank >= best[k][0]:
                best[k] = (rank, {**f, "source_url": d["url"]})
    return {k: v for k, (_, v) in best.items()}


def find_links(html: str, base_url: str, budget_re: str, skip_re: str, tax_re: str) -> list[dict]:
    soup = BeautifulSoup(html, "lxml")
    main = next((m for i in ("page", "main", "content", "moduleContent") if (m := soup.find(id=i))), None) or soup.body or soup
    out, seen = [], set()
    for a in main.find_all("a", href=True):
        label = re.sub(r"\s+", " ", a.get_text(" ", strip=True))
        url = urljoin(base_url, a["href"])
        if url in seen or (skip_re and re.search(skip_re, label, re.I)):
            continue
        if re.search(budget_re, label, re.I):
            kind = "budget"
        elif tax_re and re.search(tax_re, label, re.I):
            kind = "tax_history"
        else:
            continue
        seen.add(url)
        out.append({"label": label, "url": url, "kind": kind})
    return out


class BudgetDocumentsAdapter:
    type = "budget_documents"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        page = o["url"]
        f = ctx.http.get(page, max_bytes=10 * 1024 * 1024)
        links = find_links(f.text, page, o.get("budget_link_regex", DEFAULT_BUDGET_LINK),
                           o.get("skip_link_regex", DEFAULT_SKIP_LINK), o.get("tax_history_link_regex", DEFAULT_TAX_HISTORY_LINK))
        # Documents the town posts elsewhere (e.g. the Town Meeting warrant packet) can be listed in the config.
        seen_urls = {l["url"] for l in links}
        links += [{"label": d["label"], "url": d["url"], "kind": "budget", "year": d.get("year"), "proposed": d.get("proposed", False)}
                  for d in o.get("extra_documents", []) if d["url"] not in seen_urls]
        if not links:
            ctx.error(source.id, "no budget documents found on the page (link labels changed?)", page)
            return
        changed = False
        for link in links:
            key = f"doc:{link['url']}"
            prev = db.get_state(ctx.conn, ctx.town.slug, source.id, key) or {}
            try:
                pdf = ctx.http.get(link["url"], max_bytes=int(o.get("max_pdf_mb", 40)) * 1024 * 1024)
            except Exception as e:  # noqa: BLE001
                ctx.error(source.id, f"{link['label']}: {e}", link["url"])
                continue
            if not is_pdf(pdf.content_type, pdf.content):
                ctx.error(source.id, f"{link['label']}: not a PDF", link["url"])
                continue
            h = sha256(pdf.content)
            if prev.get("hash") == h and prev.get("parser") == PARSER_VERSION:
                ctx.item(source_id=source.id, kind="budget_doc", status="unchanged", title=link["label"], url=link["url"])
                continue
            text = pdf_to_text(pdf.content)
            if link["kind"] == "tax_history":
                figures, year = parse_tax_history(text), None
            else:
                year = link.get("year") or doc_year_from(link["label"], text)
                figures = parse_budget_text(text, year) + parse_tax_history(text) if year else []
                if link.get("proposed"):   # the document is a request not yet voted: its own year is "requested"
                    for fig in figures:
                        if fig["fiscal_year"] == year and fig["metric"].startswith(("budget-by-function:", "budget-line:", "department:", "budget-recap:")):
                            fig["proposed"] = True
            if not figures:
                ctx.error(source.id, f"{link['label']}: no budget tables recognized", link["url"])
            db.set_state(ctx.conn, ctx.town.slug, source.id, key,
                         {"hash": h, "parser": PARSER_VERSION, "label": link["label"], "url": link["url"],
                          "doc_year": year, "figures": figures})
            ctx.conn.commit()
            changed = True
            ctx.item(source_id=source.id, kind="budget_doc", status="changed" if prev else "new",
                     title=f"{link['label']}: {len(figures)} figures", url=link["url"])
        if changed or not ctx.conn.execute(
                "SELECT 1 FROM fiscal_metrics WHERE town_slug=%s AND source IN (%s,%s) LIMIT 1",
                (ctx.town.slug, SOURCE, SOURCE_PROPOSED)).fetchone():
            self.rebuild(ctx, source)

    @staticmethod
    def rebuild(ctx: RunContext, source: Source) -> int:
        docs = [r["value"] for r in ctx.conn.execute(
            "SELECT value FROM source_state WHERE town_slug=%s AND source_id=%s AND key LIKE 'doc:%%'",
            (ctx.town.slug, source.id))]
        merged = merge(docs)
        ctx.conn.execute("DELETE FROM fiscal_metrics WHERE town_slug=%s AND source IN (%s,%s)",
                         (ctx.town.slug, SOURCE, SOURCE_PROPOSED))
        for (y, metric), f in merged.items():
            ctx.conn.execute(
                """INSERT INTO fiscal_metrics (town_slug, fiscal_year, metric, value, unit, source, source_url)
                   VALUES (%s,%s,%s,%s,%s,%s,%s)""",
                (ctx.town.slug, y, metric, f["value"], f["unit"], SOURCE_PROPOSED if f["proposed"] else SOURCE,
                 f["source_url"]))
        ctx.conn.commit()
        return len(merged)
