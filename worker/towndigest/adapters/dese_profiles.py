"""State (DESE) school profiles: students with disabilities by district and school.

The School and District Profiles site (profiles.doe.mass.edu) publishes, for every district and school, how many
students are in each selected population. The district budget books don't say how many students receive special
education, so this fills the gap and lets the dashboard show special-ed cost per special-ed student.

Stored in `school_stats` as kind 'swd' (students with disabilities, a headcount). The school name is the label the
web app already uses ('Finn', 'Woodward', 'Neary', 'Trottier', 'District', 'Algonquin (all students)').
"""
from __future__ import annotations

import html
import re
import time

import httpx
from bs4 import BeautifulSoup

from ..config import Source
from ..runctx import RunContext
from .socrata import figures_changed, mark_ok, ran_recently, stored_rows

URL = "https://profiles.doe.mass.edu/statereport/selectedpopulations.aspx"
_FORM = "ctl00$ContentPlaceHolder1$"
USER_AGENT = "Mozilla/5.0 (compatible; TownDashboard/0.1; personal civic news reader)"


def parse_swd(page: str, codes: dict[str, str]) -> dict[str, tuple[int, float]]:
    """{label: (students with disabilities, percent)} for the organization codes asked for."""
    soup = BeautifulSoup(page, "lxml")
    out: dict[str, tuple[int, float]] = {}
    for tr in soup.find_all("tr"):
        cells = [c.get_text(" ", strip=True) for c in tr.find_all("td")]
        if len(cells) < 12 or cells[1] not in codes:
            continue
        try:
            out[codes[cells[1]]] = (int(cells[10].replace(",", "")), float(cells[11]))   # last pair: Students with Disabilities
        except ValueError:
            continue   # suppressed ("*") or blank
    return out


ENROLLMENT_URL = "https://profiles.doe.mass.edu/statereport/enrollmentbygrade.aspx"
GRADES = ["PK", "K", *[str(g) for g in range(1, 13)], "SP"]


def parse_enrollment(page: str, codes: dict[str, str]) -> dict[str, dict[str, int]]:
    """{label: {grade: students}} for the district codes asked for, from the Enrollment by Grade table.
    Grades are PK, K, 1-12, SP (special) and Total; a suppressed or blank cell is left out."""
    soup = BeautifulSoup(page, "lxml")
    out: dict[str, dict[str, int]] = {}
    for tr in soup.find_all("tr"):
        cells = [c.get_text(" ", strip=True) for c in tr.find_all("td")]
        if len(cells) != len(GRADES) + 3 or cells[1] not in codes:
            continue
        row = {}
        for g, v in zip([*GRADES, "Total"], cells[2:]):
            try:
                row[g] = int(v.replace(",", ""))
            except ValueError:
                continue
        if "Total" in row:
            out[codes[cells[1]]] = row
    return out


# ---------------- statewide district comparisons ----------------
# Each of these state reports lists every district in one table, so one request per year gives Southborough, its peers
# and the state total, and lets the dashboard rank the district statewide. Rows are stored in `school_stats` under the
# district's name (as the state spells it, e.g. 'Southborough', 'Northboro-Southboro', 'State Total'); kinds start
# with 'dese_' so the budget pages, which load every other kind, can skip them.

def _num(s: str) -> float | None:
    s = s.replace("$", "").replace(",", "").replace("%", "").strip()
    m = re.match(r"^-?\d+(\.\d+)?", s)
    return float(m.group(0)) if m else None


def parse_district_table(page: str) -> list[dict[str, str]]:
    """Rows of a district report as {header: cell}, read by header name (the columns change from year to year).
    The table is the one whose header names a 'District Code'."""
    soup = BeautifulSoup(page, "lxml")
    for t in soup.find_all("table"):
        rows = t.find_all("tr")
        if not rows:
            continue
        head = [c.get_text(" ", strip=True) for c in rows[0].find_all(["th", "td"])]
        if "District Code" not in head and "District Name" not in head:
            continue
        out = []
        for tr in rows[1:]:
            cells = [c.get_text(" ", strip=True) for c in tr.find_all("td")]
            if len(cells) == len(head):
                out.append(dict(zip(head, cells)))
        if out:
            return out
    return []


def _name(row: dict[str, str]) -> str:
    n = row.get("District Name", "").strip()
    return "State Total" if n.lower().startswith("state total") else n


# report id -> (url, extra form fields, [(kind, column header, category or a column whose value is the category)])
DISTRICT_REPORTS: dict[str, tuple[str, dict[str, str], list[tuple[str, str, str]]]] = {
    "ppx": ("https://profiles.doe.mass.edu/statereport/ppx.aspx", {}, [
        ("dese_ppx_in_district", "In-District Expenditures per Pupil", ""),
        ("dese_ppx_total", "Total Expenditures per Pupil", ""),
        ("dese_pupil_fte", "Total Pupil FTEs", ""),
        ("dese_expenditures_total", "Total Expenditures", ""),
    ]),
    "teacherdata": ("https://profiles.doe.mass.edu/statereport/teacherdata.aspx", {}, [
        ("dese_teachers_fte", "Total # of Teachers (FTE)", ""),
        ("dese_student_teacher_ratio", "Student / Teacher Ratio", ""),
    ]),
    "teachersalaries": ("https://profiles.doe.mass.edu/statereport/teachersalaries.aspx", {}, [
        ("dese_teacher_avg_salary", "Average Salary", ""),
    ]),
    # Grades 3-8, all students. Category = subject (ELA, MATH, SCI).
    "mcas": ("https://profiles.doe.mass.edu/statereport/mcas.aspx",
             {"ddReportType": "DISTRICT", "ddGrade": "AL", "ddSubGroup": "100"}, [
        ("dese_mcas_me_pct", "M+E %", "@Subject"),
        ("dese_mcas_sgp", "Avg. SGP", "@Subject"),
        ("dese_mcas_students", "No. of Students Included", "@Subject"),
    ]),
    # Value = cumulative progress toward improvement targets (%); category = "classification | reason".
    "accountability": ("https://profiles.doe.mass.edu/statereport/accountability.aspx", {"ddReportType": "District"}, [
        ("dese_accountability", "Cumulative Progress Toward Improvement Targets (%)", "@Overall Classification|Reason for Classification"),
    ]),
}


def district_values(rows: list[dict[str, str]], spec: list[tuple[str, str, str]]) -> list[tuple[str, str, str, float]]:
    """(kind, district, category, value) for every row and column in the spec that has a number."""
    out = []
    for row in rows:
        name = _name(row)
        if not name:
            continue
        for kind, col, cat in spec:
            v = _num(row.get(col, ""))
            if v is None:
                continue
            category = " | ".join(row.get(c, "").strip() for c in cat[1:].split("|")) if cat.startswith("@") else cat
            out.append((kind, name, category, v))
    return out


class _Session:
    """The report is an ASP.NET form: change the report type, then the year, carrying the hidden form state each time."""

    def __init__(self) -> None:
        self.client = httpx.Client(timeout=60, follow_redirects=True, headers={"User-Agent": USER_AGENT})

    def close(self) -> None:
        self.client.close()

    @staticmethod
    def _state(page: str) -> dict[str, str]:
        return {m.group(1): html.unescape(m.group(2)) for m in re.finditer(r'<input[^>]*name="(__[A-Z]+)"[^>]*value="([^"]*)"', page)}

    def report(self, kind: str, year: int, url: str = URL) -> str:
        page = self.client.get(url).text
        for target in ("ddReportType", "ddYear"):
            data = self._state(page)
            data.update({_FORM + "ddReportType": kind, _FORM + "ddYear": str(year), "__EVENTTARGET": _FORM + target})
            time.sleep(2)   # be polite: one request at a time with spacing
            page = self.client.post(url, data=data).text
        return page

    def form(self, url: str, fields: dict[str, str], year: int) -> str:
        """One report for one year: load the form, then post it back with the year (and any other fields) set."""
        page = self.client.get(url).text
        data = self._state(page)
        data.update({_FORM + k: v for k, v in {**fields, "ddYear": str(year)}.items()})
        data["__EVENTTARGET"] = _FORM + "ddYear"
        time.sleep(2)
        return self.client.post(url, data=data).text


STORED = "SELECT fiscal_year, kind, school, category, value FROM school_stats WHERE town_slug=%s"


class DeseProfilesAdapter:
    type = "dese_profiles"

    def _comparisons(self, ctx: RunContext, source: Source, sess: _Session) -> None:
        """Statewide district reports (per-pupil spending, teachers, salaries, MCAS, accountability), every district,
        for the years in `comparison_years: {report: [years]}`. Past years don't change, so a year already stored is
        skipped unless it is the newest one asked for."""
        wanted = source.options.get("comparison_years") or {}
        for rid, years in wanted.items():
            if rid not in DISTRICT_REPORTS:
                ctx.error(source.id, f"unknown comparison report {rid!r}", URL)
                continue
            url, fields, spec = DISTRICT_REPORTS[rid]
            have = {r["fiscal_year"] for r in ctx.conn.execute(
                "SELECT DISTINCT fiscal_year FROM school_stats WHERE town_slug=%s AND kind=%s", (ctx.town.slug, spec[0][0]))}
            years = sorted(int(y) for y in years)
            for y in (y for y in years if y not in have or y == years[-1]):
                try:
                    vals = district_values(parse_district_table(sess.form(url, fields, y)), spec)
                except Exception as e:  # noqa: BLE001
                    ctx.error(source.id, f"{rid} {y}: {e}", url)
                    continue
                if not vals:
                    ctx.notice(source.id, f"{rid} {y}: no district rows found (the state may not have published it yet)", url)
                    continue
                ctx.conn.execute("DELETE FROM school_stats WHERE town_slug=%s AND fiscal_year=%s AND kind = ANY(%s)",
                                 (ctx.town.slug, y, [k for k, _, _ in spec]))
                with ctx.conn.cursor() as cur:
                    cur.executemany(
                        """INSERT INTO school_stats (town_slug, fiscal_year, kind, school, category, value, doc_url)
                           VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
                        [(ctx.town.slug, y, k, name, cat, v, url) for k, name, cat, v in vals])
                ctx.conn.commit()

    def _enrollment(self, ctx: RunContext, source: Source, sess: _Session) -> None:
        """Enrollment by grade for the configured districts (Southborough and its peers), one request set per school year.
        A past year never changes, so only years not yet stored (and the latest year) are fetched."""
        o = source.options
        codes = o.get("enrollment_districts") or {}
        years = sorted(int(y) for y in o.get("enrollment_years", []))
        if not codes or not years:
            return
        have = {r["fiscal_year"] for r in ctx.conn.execute(
            "SELECT DISTINCT fiscal_year FROM school_stats WHERE town_slug=%s AND kind='enrollment_grade'", (ctx.town.slug,))}
        for y in (y for y in years if y not in have or y == years[-1]):
            try:
                found = parse_enrollment(sess.report("District", y, ENROLLMENT_URL), codes)
            except Exception as e:  # noqa: BLE001
                ctx.error(source.id, f"Enrollment {y}: {e}", ENROLLMENT_URL)
                continue
            for label, grades in found.items():
                for grade, v in grades.items():
                    ctx.conn.execute(
                        """INSERT INTO school_stats (town_slug, fiscal_year, kind, school, category, value, doc_url)
                           VALUES (%s,%s,'enrollment_grade',%s,%s,%s,%s)
                           ON CONFLICT (town_slug, fiscal_year, kind, school, category)
                           DO UPDATE SET value=EXCLUDED.value, doc_url=EXCLUDED.doc_url, imported_at=now()""",
                        (ctx.town.slug, y, label, grade, v, ENROLLMENT_URL))
            ctx.conn.commit()

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        years = [int(y) for y in o.get("years", [])]
        if not years and not o.get("enrollment_years") and not o.get("comparison_years"):
            ctx.error(source.id, "no years configured", URL)
            return
        if ran_recently(ctx, source.id):
            ctx.notice(source.id, "ran in the last 7 days; these reports change once a year, so skipped", URL)
            return
        sess = _Session()
        n_errs = len(ctx.errors)
        before = stored_rows(ctx, STORED, (ctx.town.slug,))
        self._enrollment(ctx, source, sess)
        self._comparisons(ctx, source, sess)
        for kind, key in (("District", "district_codes"), ("School", "school_codes")):
            codes = o.get(key) or {}
            if not codes:
                continue
            for y in years:
                try:
                    found = parse_swd(sess.report(kind, y), codes)
                except Exception as e:  # noqa: BLE001
                    ctx.error(source.id, f"{kind} {y}: {e}", URL)
                    continue
                for label, (n, _pct) in found.items():
                    ctx.conn.execute(
                        """INSERT INTO school_stats (town_slug, fiscal_year, kind, school, category, value, doc_url)
                           VALUES (%s,%s,'swd',%s,'',%s,%s)
                           ON CONFLICT (town_slug, fiscal_year, kind, school, category)
                           DO UPDATE SET value=EXCLUDED.value, doc_url=EXCLUDED.doc_url, imported_at=now()""",
                        (ctx.town.slug, y, label, n, URL))
                ctx.conn.commit()
        sess.close()
        n = figures_changed(before, stored_rows(ctx, STORED, (ctx.town.slug,)))
        ctx.item(source_id=source.id, kind="school_stats", status="changed" if n else "unchanged",
                 title=f"State school profiles: {n} figures changed", url=URL)
        if all(e.get("level") == "notice" for e in ctx.errors[n_errs:]):
            mark_ok(ctx, source.id)
