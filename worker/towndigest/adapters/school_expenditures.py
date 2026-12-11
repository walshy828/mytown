"""Monthly school expenditure reports, read from School Committee packets already collected -> expenditure_reports.

Most School Committee packets carry the district's "Monthly General Fund Expenditure Report" (a general-ledger
print, report rptGLGenRpt), one line per account:

    301.5.2305.11.108.120.0100.5.301.000.51100.0  SALARIES TEACHERS - WOODWARD  $2,244,169.00  $180,000.00 ...
        GL Budget, Range To Date (spent this month), YTD, Balance, Encumbrance, Budget Balance, % Bud

and ends with a "Grand Total:" row. Account segments are the same as in the budget books (adapters/school_budgets.py):
district prefix . ? . DESE function . location (school/office) . ... . object (51xxx salaries, 54xxx supplies ...).

This source fetches nothing: it reads the text of documents the other sources stored, so it runs after them. A report
is stored only when its lines add up to the Grand Total in every column (else an error names the gap). Each district
prefix maps to an entity (`entities` option, e.g. {"301": southborough-k8}); locations come from the school-budgets
source's config (`locations_from`). One report per entity and month-end: when two packets reprint the same month,
the first one read is kept.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime

from .. import db
from ..ai.cards import split_pages
from ..config import Source
from ..runctx import RunContext

PARSER_VERSION = 2

_AMT = r"\(?-?\$[\d,]+\.\d{2}\)?"
_PCT = r"\(?-?[\d,]+\.\d+\)?\s*%"
_ACCT = r"\d{3}\.\d\.\d{4}\.\d{2}\.\d{3}(?:\.\d+)+"
_ENTRY = re.compile(
    rf"(?P<code>{_ACCT})\s*(?P<desc>(?:(?!{_ACCT}|Func:).)*?)\s*"
    + r"\s+".join(rf"(?P<a{i}>{_AMT})" for i in range(6)) + rf"\s+{_PCT}", re.S)
_FUNC = re.compile(r"Func:\s+(?P<name>[^$\n]+?)\s*-\s*(?P<code>\d{4})\s+" + _AMT)
_GRAND = re.compile(r"Grand Total:\s+" + r"\s+".join(rf"(?P<a{i}>{_AMT})" for i in range(6)))
_TITLE = re.compile(r"General\s+Fund\s+Expenditure\s+Report", re.I)
_DATES = re.compile(r"From Date:\s*(\d{1,2}/\d{1,2}/\d{4})\s+To Date:\s*(\d{1,2}/\d{1,2}/\d{4})")
_FY = re.compile(r"Fiscal Year:\s*(\d{4})\s*-\s*(\d{4})")
COLUMNS = ("gl_budget", "period", "ytd", "balance", "encumbered", "budget_balance")


def _money(s: str) -> float:
    neg = s.startswith("(") or "-" in s
    v = float(re.sub(r"[^\d.]", "", s))
    return -v if neg else v


def _date(s: str) -> date:
    return datetime.strptime(s, "%m/%d/%Y").date()


@dataclass
class Line:
    account: str
    page: int
    description: str
    function_code: str
    location_code: str
    object_code: str
    program_code: str
    values: list[float]          # COLUMNS, in order


@dataclass
class Report:
    prefix: str                  # district part of the account code (301 = Southborough PreK-8)
    fiscal_year: int
    period_start: date | None
    as_of: date
    first_page: int
    last_page: int
    lines: list[Line] = field(default_factory=list)
    functions: dict[str, str] = field(default_factory=dict)
    grand: list[float] | None = None

    def problems(self) -> list[str]:
        """Why the report can't be trusted (empty when every column adds up to the Grand Total)."""
        if not self.grand:
            return ["no Grand Total row was read"]
        out = []
        for i, col in enumerate(COLUMNS):
            total = sum(ln.values[i] for ln in self.lines)
            if abs(total - self.grand[i]) > 1:
                out.append(f"{col} lines add to {total:,.2f} but the Grand Total is {self.grand[i]:,.2f}")
        return out


def parse_reports(pages: dict[int, str]) -> list[Report]:
    """Every expenditure report in a document, from its text by page."""
    reports: dict[tuple, Report] = {}
    current: Report | None = None
    fy = start = end = None
    for n in sorted(pages):
        t = pages[n]
        if not _TITLE.search(t) and not (current and _GRAND.search(t)):
            current = None
            continue
        if (m := _DATES.search(t)):
            start, end = _date(m[1]), _date(m[2])
        if (m := _FY.search(t)):
            fy = int(m[2])
        if not end or not fy:
            continue
        funcs = {m["code"]: re.sub(r"\s+", " ", m["name"]).strip(" -") for m in _FUNC.finditer(t)}
        for m in _ENTRY.finditer(t):
            parts = m["code"].split(".")
            key = (parts[0], fy, end)
            if key not in reports:
                reports[key] = Report(parts[0], fy, start, end, n, n)
            current = reports[key]
            current.last_page = n
            current.functions.update(funcs)
            current.lines.append(Line(m["code"], n, re.sub(r"\s+", " ", m["desc"]).strip(), parts[2], parts[3],
                                      parts[10] if len(parts) >= 12 else "", parts[-1], [_money(m[f"a{i}"]) for i in range(6)]))
        if current and (g := _GRAND.search(t)):
            current.grand = [_money(g[f"a{i}"]) for i in range(6)]
            current.last_page = n
            current.functions.update(funcs)
            current = None
    # The same account printed twice (a page repeated in the packet) would double the totals: keep the first.
    for r in reports.values():
        seen, keep = set(), []
        for ln in r.lines:
            if ln.account not in seen:
                seen.add(ln.account)
                keep.append(ln)
        r.lines = keep
    return list(reports.values())


def _locations(ctx: RunContext, source: Source) -> dict[str, dict[str, str]]:
    """{entity: {location code: name}} from the source named in `locations_from` (the budget books)."""
    o = source.options
    if "locations" in o:
        return o["locations"]
    src = next((s for s in ctx.town.sources if s.id == o.get("locations_from")), None)
    return {e: v.get("locations", {}) for e, v in (src.options.get("entities", {}) if src else {}).items()}


def store(conn, town_slug: str, entity: str, doc_id: int, r: Report, locations: dict[str, str]) -> int | None:
    """Save one reconciled report. Returns its id, or None when another document already gave this month."""
    have = conn.execute("SELECT id, document_id FROM expenditure_reports WHERE town_slug=%s AND entity=%s AND as_of=%s",
                        (town_slug, entity, r.as_of)).fetchone()
    if have and have["document_id"] != doc_id:
        return None
    if have:
        conn.execute("DELETE FROM expenditure_reports WHERE id=%s", (have["id"],))
    rid = conn.execute(
        f"""INSERT INTO expenditure_reports (town_slug, entity, fiscal_year, period_start, as_of, document_id, first_page,
                last_page, lines, {', '.join(COLUMNS)}, parser)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,{','.join(['%s'] * len(COLUMNS))},%s) RETURNING id""",
        (town_slug, entity, r.fiscal_year, r.period_start, r.as_of, doc_id, r.first_page, r.last_page, len(r.lines),
         *r.grand, PARSER_VERSION)).fetchone()["id"]
    # A function whose subtotal row wasn't read keeps its code; the budget books usually have its name.
    names = {row["function_code"]: row["function_name"] for row in conn.execute(
        """SELECT DISTINCT ON (function_code) function_code, function_name FROM budget_lines
           WHERE town_slug=%s AND entity=%s AND function_name <> function_code ORDER BY function_code, fiscal_year DESC""",
        (town_slug, entity))}
    names.update(r.functions)
    with conn.cursor() as cur:
        cur.executemany(
            f"""INSERT INTO expenditure_lines (report_id, account, page, description, function_code, function_name,
                    location_code, location, object_code, program_code, {', '.join(COLUMNS)})
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,{','.join(['%s'] * len(COLUMNS))})""",
            [(rid, ln.account, ln.page, ln.description, ln.function_code, names.get(ln.function_code, ln.function_code),
              ln.location_code, locations.get(ln.location_code), ln.object_code, ln.program_code, *ln.values) for ln in r.lines])
    return rid


class SchoolExpenditureReportsAdapter:
    type = "school_expenditure_reports"

    def collect(self, ctx: RunContext, source: Source) -> None:
        entities: dict[str, str] = source.options.get("entities", {})
        locations = _locations(ctx, source)
        docs = ctx.conn.execute(
            """SELECT id, title, url, md5(body) AS h FROM documents
               WHERE town_slug=%s AND body ~* 'General\\s+Fund\\s+Expenditure\\s+Report' ORDER BY published_at NULLS LAST, id""",
            (ctx.town.slug,)).fetchall()
        for d in docs:
            key = f"doc:{d['id']}"
            prev = db.get_state(ctx.conn, ctx.town.slug, source.id, key) or {}
            if prev.get("text") == d["h"] and prev.get("parser") == PARSER_VERSION:
                continue
            ctx.step(f"reading document {d['id']}")
            body = ctx.conn.execute("SELECT body FROM documents WHERE id=%s", (d["id"],)).fetchone()["body"]
            stored, problems = [], []
            for r in parse_reports(split_pages(body)):
                entity = entities.get(r.prefix)
                if not entity:
                    continue
                if (p := r.problems()):
                    problems.append(f"{entity} {r.as_of}: " + "; ".join(p))
                    continue
                if store(ctx.conn, ctx.town.slug, entity, d["id"], r, locations.get(entity, {})):
                    stored.append(f"{entity} {r.as_of}")
            for p in problems:
                ctx.error(source.id, f"document {d['id']} expenditure report not stored, {p} (some lines were not read)", d["url"])
            db.set_state(ctx.conn, ctx.town.slug, source.id, key,
                         {"text": d["h"], "parser": PARSER_VERSION, "stored": stored, "problems": problems})
            ctx.conn.commit()
            if stored:
                ctx.item(source_id=source.id, kind="expenditure_report", status="changed" if prev else "new",
                         title=f"{d['title']}: expenditure report as of {', '.join(stored)}", url=d["url"])
