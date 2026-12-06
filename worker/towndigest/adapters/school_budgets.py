"""School district budget books -> budget_lines.

The Northborough-Southborough district publishes, for each fiscal year, a "Budget Booklet" PDF per district
(Southborough PreK-8, Northborough PreK-8, Regional 9-12). Each holds a general-ledger line-item report:

    301.5.2305.11.108.120.0100.5.301.000.51100.0 SALARIES TEACHERS - WOODWARD  $1,793,381.81 $2,124,964.39 $2,244,169.00 $2,244,169.00 $0.00 0.00
    Func:  TEACHERS SALARIES - 2305  $9,188,592.94 ...

Columns are: two years of actual spending, the prior year's approved budget, and this book's budget
(FY24 Actual, FY25 Actual, FY26 Approved, FY27 for the FY27 book), then the dollar and percent change.
Account segments: district . ? . DESE function . location (school/office) . account . ... . program (0 regular, 9 special ed).
The sum of the lines must equal the report's "Grand Total"; a mismatch is reported as an error.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .. import db
from ..config import Source
from ..runctx import RunContext
from ..textutil import is_pdf, pdf_to_text, sha256

PARSER_VERSION = 5

_AMT = r"\(?-?\$[\d,]+\.\d{2}\)?"
_PCT = r"\(?-?[\d,]+\.\d+\)?"
_ENTRY = re.compile(
    r"(?P<code>\d{3}\.\d\.\d{4}\.\d{2}\.\d{3}(?:\.\d+)+)\s*(?P<desc>(?:(?!\d{3}\.\d\.\d{4}\.).)*?)\s*"
    rf"(?P<a1>{_AMT})\s+(?P<a2>{_AMT})\s+(?P<a3>{_AMT})\s+(?P<a4>{_AMT})\s+(?P<d>{_AMT})\s+{_PCT}", re.S)
_FUNC = re.compile(r"Func:\s+(?P<name>[^$]+?)\s*-\s*(?P<code>\d{4})\s+" + _AMT)
_GRAND = re.compile(rf"Grand Total:\s+(?P<a1>{_AMT})\s+(?P<a2>{_AMT})\s+(?P<a3>{_AMT})\s+(?P<a4>{_AMT})\s+{_AMT}\s+{_PCT}")
_BASIS = ("actual", "actual", "approved", "budget")     # columns 1-4; years are doc_year-3 .. doc_year


def _money(s: str) -> float:
    neg = s.startswith("(") or "-" in s
    v = float(re.sub(r"[^\d.]", "", s))
    return -v if neg else v


@dataclass
class Line:
    account: str
    description: str
    function_code: str
    function_name: str
    location_code: str
    program_code: str
    values: list[float]          # four columns


def parse_line_items(text: str) -> tuple[list[Line], list[float] | None]:
    """(lines, grand-total columns or None) from one budget book's text."""
    funcs = {m["code"]: re.sub(r"\s+", " ", m["name"]).strip(" -") for m in _FUNC.finditer(text)}
    lines = []
    for m in _ENTRY.finditer(text):
        parts = m["code"].split(".")
        desc = re.sub(r"\s+", " ", m["desc"]).strip()
        lines.append(Line(m["code"], desc, parts[2], funcs.get(parts[2], parts[2]), parts[3], parts[-1] if len(parts) in (7, 12) else "",
                          [_money(m[k]) for k in ("a1", "a2", "a3", "a4")]))
    g = _GRAND.search(text)
    return lines, ([_money(g[k]) for k in ("a1", "a2", "a3", "a4")] if g else None)


_SCHOOLS = ("Finn", "Woodward", "Neary", "Trottier")
_CLASSES = ("K-5 teachers", "Grades 6-8 academic teachers", "Specialists", "Special education staff", "Administration", "Support staff")


def plain_pages(data: bytes) -> list[str]:
    """Plain (reading-order) text per page. Wide tables come out as one row per line here, unlike layout mode."""
    import io

    from pypdf import PdfReader
    return [(p.extract_text() or "") for p in PdfReader(io.BytesIO(data)).pages]


def parse_stats(pages: list[str]) -> list[dict]:
    """Enrollment and staffing from a Southborough PreK-8 book: [{fiscal_year, kind, school, category, value}].

    Only layouts that reconcile are kept: the four school enrollments must add up to the printed total, and the
    four schools' FTE must add up to the printed total for every staff class. Anything else is skipped."""
    out: list[dict] = []
    for t in pages:
        m = re.search(r"October 1, ?(\d{4}) Enrollments\*?\s*\n\s*Finn Woodward Neary Trottier\s*\n\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+Total\s+([\d,]+)", t)
        if m:
            counts = [int(m[i]) for i in range(2, 6)]
            if sum(counts) == int(m[6].replace(",", "")):
                fy = int(m[1]) + 1
                out += [{"fiscal_year": fy, "kind": "enrollment", "school": s, "category": "", "value": c} for s, c in zip(_SCHOOLS, counts)]
                out.append({"fiscal_year": fy, "kind": "enrollment", "school": "All K-8", "category": "", "value": sum(counts)})
        m = re.search(r"ENROLLMENTS, OCTOBER 1, (\d{4})", t)
        if m:
            a = re.search(r"ALGONQUIN\s*\nNORTHBORO\s+[()\d,\s]*?\(([\d,]+)\)\s*\nSOUTHBORO\s+[()\d,\s]*?\(([\d,]+)\)\s*\n(?:OTHER[^\n]*\n)?TOTAL\s*\nALGONQUIN\s+[()\d,\s]*?\(([\d,]+)\)[ \t]*\n", t)
            if a:
                n, so, tot = (int(a[i].replace(",", "")) for i in (1, 2, 3))
                fy = int(m[1]) + 1
                if so <= tot and n <= tot:
                    out += [{"fiscal_year": fy, "kind": "enrollment", "school": "Algonquin (Southborough students)", "category": "", "value": so},
                            {"fiscal_year": fy, "kind": "enrollment", "school": "Algonquin (all students)", "category": "", "value": tot}]
        m = re.search(r"STAFF BY SUBJECT AREA,? (\d{4})-(\d{4})", t)
        if m and "TOTALS" in t:
            rows = [[float(x) for x in ln.split()] for ln in t.splitlines() if re.fullmatch(r"(?:\d+\.\d\d\s+){13}\d+\.\d\d", ln.strip())][:6]
            if len(rows) == 6:
                # pairs of (persons, FTE): Finn, Woodward, Woodward alternate-funded, Neary, Trottier, specialized, totals
                fte = [[r[1], r[3], r[7], r[9]] for r in rows]
                if all(abs(sum(f) - r[13]) < 0.06 for f, r in zip(fte, rows) if r[13]):
                    fy = int(m[2])
                    for cls, f, r in zip(_CLASSES, fte, rows):
                        out += [{"fiscal_year": fy, "kind": "fte", "school": s, "category": cls, "value": v} for s, v in zip(_SCHOOLS, f)]
                        # headcount (people on the payroll, part-timers count as one) sits just left of each FTE column
                        out += [{"fiscal_year": fy, "kind": "persons", "school": s, "category": cls, "value": v}
                                for s, v in zip(_SCHOOLS, [r[0], r[2], r[6], r[8]])]
    return out


def find_books(html: str, base_url: str, entities: dict[str, dict]) -> list[dict]:
    """[{entity, year, label, url}] for the budget-booklet links the page offers."""
    soup = BeautifulSoup(html, "lxml")
    out, seen = [], set()
    for a in soup.find_all("a", href=True):
        label = re.sub(r"\s+", " ", a.get_text(" ", strip=True))
        url = urljoin(base_url, a["href"])
        if url in seen:
            continue
        for entity, o in entities.items():
            if re.search(o["link"], label, re.I):
                y = re.search(r"FY\s?(\d{4})", label, re.I)
                if y:
                    seen.add(url)
                    out.append({"entity": entity, "year": int(y.group(1)), "label": label, "url": url})
    return out


def line_rows(lines: list[Line], doc_year: int, locations: dict[str, str]):
    """One (fiscal_year, basis, Line, value) per account and column."""
    for ln in lines:
        for i, (basis, v) in enumerate(zip(_BASIS, ln.values)):
            yield doc_year - 3 + i, basis, ln, v


class SchoolBudgetBooksAdapter:
    type = "school_budget_books"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        page = o["url"]
        entities = o["entities"]
        f = ctx.http.get(page, max_bytes=10 * 1024 * 1024)
        books = find_books(f.text, page, entities)
        if not books:
            ctx.error(source.id, "no budget booklets found on the page (link labels changed?)", page)
            return
        for b in sorted(books, key=lambda b: (b["entity"], b["year"])):
            if b["year"] < int(entities[b["entity"]].get("min_year", o.get("min_year", 2022))):
                continue
            key = f"book:{b['url']}"
            prev = db.get_state(ctx.conn, ctx.town.slug, source.id, key) or {}
            try:
                pdf = ctx.http.get(b["url"], max_bytes=int(o.get("max_pdf_mb", 40)) * 1024 * 1024)
            except Exception as e:  # noqa: BLE001
                ctx.error(source.id, f"{b['label']}: {e}", b["url"])
                continue
            if not is_pdf(pdf.content_type, pdf.content):
                ctx.error(source.id, f"{b['label']}: not a PDF", b["url"])
                continue
            h = sha256(pdf.content)
            if prev.get("hash") == h and prev.get("parser") == PARSER_VERSION:
                ctx.item(source_id=source.id, kind="school_budget", status="unchanged", title=b["label"], url=b["url"])
                continue
            n = self.load(ctx, b, pdf_to_text(pdf.content), entities[b["entity"]].get("locations", {}), source)
            if entities[b["entity"]].get("stats"):
                self.load_stats(ctx, b, pdf.content)
            db.set_state(ctx.conn, ctx.town.slug, source.id, key, {"hash": h, "parser": PARSER_VERSION, "lines": n})
            ctx.conn.commit()
            ctx.item(source_id=source.id, kind="school_budget", status="changed" if prev else "new",
                     title=f"{b['label']}: {n} line items", url=b["url"])

    @staticmethod
    def load(ctx: RunContext, b: dict, text: str, locations: dict[str, str], source: Source) -> int:
        lines, grand = parse_line_items(text)
        if not lines:
            ctx.error(source.id, f"{b['label']}: no line items recognized", b["url"])
            return 0
        if grand:
            for i in range(4):
                total = sum(ln.values[i] for ln in lines)
                if abs(total - grand[i]) > 1:
                    ctx.error(source.id, f"{b['label']}: column {i + 1} lines sum to {total:,.0f} but the report total is "
                                         f"{grand[i]:,.0f} (some line items were not read)", b["url"])
        ctx.conn.execute("DELETE FROM budget_lines WHERE town_slug=%s AND entity=%s AND doc_url=%s",
                         (ctx.town.slug, b["entity"], b["url"]))
        for fy, basis, ln, v in line_rows(lines, b["year"], locations):
            ctx.conn.execute(
                """INSERT INTO budget_lines (town_slug, entity, fiscal_year, basis, account, doc_url, description,
                       function_code, function_name, location_code, location, program_code, value)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                   ON CONFLICT DO NOTHING""",
                (ctx.town.slug, b["entity"], fy, basis, ln.account, b["url"], ln.description, ln.function_code,
                 ln.function_name, ln.location_code, locations.get(ln.location_code), ln.program_code, v))
        return len(lines)

    @staticmethod
    def load_stats(ctx: RunContext, b: dict, data: bytes) -> int:
        stats = parse_stats(plain_pages(data))
        for st in stats:
            ctx.conn.execute(
                """INSERT INTO school_stats (town_slug, fiscal_year, kind, school, category, value, doc_url)
                   VALUES (%s,%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (town_slug, fiscal_year, kind, school, category)
                   DO UPDATE SET value=EXCLUDED.value, doc_url=EXCLUDED.doc_url, imported_at=now()""",
                (ctx.town.slug, st["fiscal_year"], st["kind"], st["school"], st["category"], st["value"], b["url"]))
        return len(stats)
