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


class DeseProfilesAdapter:
    type = "dese_profiles"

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
        n = 0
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
                n += len(grades)
            ctx.conn.commit()
        if n:
            ctx.item(source_id=source.id, kind="school_stats", status="changed", title=f"District enrollment: {n} figures", url=ENROLLMENT_URL)

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        years = [int(y) for y in o.get("years", [])]
        if not years and not o.get("enrollment_years"):
            ctx.error(source.id, "no years configured", URL)
            return
        sess = _Session()
        total = 0
        self._enrollment(ctx, source, sess)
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
                total += len(found)
                ctx.conn.commit()
        sess.close()
        ctx.item(source_id=source.id, kind="school_stats", status="changed", title=f"Students with disabilities: {total} figures", url=URL)
