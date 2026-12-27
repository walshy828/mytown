"""Census Bureau Building Permits Survey: new homes authorized each year, by size of building.

Annual place-level files (no API key) at https://www2.census.gov/econ/bps/Place/<Region>/<prefix><year>a.txt.
Each row is one town: for 1-unit, 2-unit, 3-4 unit and 5+ unit buildings, the buildings, units and value authorized.
Towns that don't report every month are filled in by the Census with estimates, so `months-reported` is stored
beside the counts; the web page treats trailing years with a partial report as preliminary.
Stored in `demographics` as building-permits:units-1 | units-2 | units-3-4 | units-5-plus | months-reported.
"""
from __future__ import annotations

import httpx

from ..config import Source
from ..runctx import RunContext
from .socrata import figures_changed, mark_ok, ran_recently, stored_rows

BASE = "https://www2.census.gov/econ/bps/Place/{region}/{prefix}{year}a.txt"
SIZES = ["units-1", "units-2", "units-3-4", "units-5-plus"]
USER_AGENT = "Mozilla/5.0 (compatible; TownDashboard/0.1; personal civic news reader)"


def parse_bps(text: str, name: str, state: str | None = None) -> dict[str, float] | None:
    """Find the town's row by its place name. Columns are located relative to the name, so the
    different file layouts over the years all parse: months reported sits just before the name, then
    (buildings, units, value) for each of the four building sizes. The file covers the whole Northeast, and names repeat
    across states (Ashland, Hopkinton, Sudbury), so pass the 2-digit state code to take only that state's row."""
    for line in text.splitlines():
        cells = [c.strip() for c in line.rstrip("\r").split(",")]
        if state is not None and (len(cells) < 2 or cells[1] != state):
            continue
        for i, c in enumerate(cells):
            if c.lower() != name.lower():
                continue
            nums = cells[i + 1:i + 13]
            if len(nums) < 12:
                return None
            try:
                units = [int(nums[3 * k + 1]) for k in range(4)]
            except ValueError:
                return None
            out = {f"building-permits:{s}": float(u) for s, u in zip(SIZES, units)}
            if i and cells[i - 1].isdigit():
                out["building-permits:months-reported"] = float(cells[i - 1])
            return out
    return None


def _short(name: str) -> str:
    return name.removesuffix(" town").removesuffix(" city")


STORED = """SELECT '' AS town, year, metric, value FROM demographics WHERE town_slug=%s AND source='census_bps'
            UNION ALL SELECT municipality, fiscal_year, metric, value FROM muni_metrics WHERE source='census_bps'"""


class CensusPermitsAdapter:
    type = "census_permits"

    def collect(self, ctx: RunContext, source: Source) -> None:
        if ran_recently(ctx, source.id):
            ctx.notice(source.id, "ran in the last 7 days; new figures are monthly at most, so skipped", BASE.split("{")[0])
            return
        n_errs = len(ctx.errors)
        before = stored_rows(ctx, STORED, (ctx.town.slug,))
        o = source.options
        state = str(o.get("state", "25"))     # Massachusetts
        name, region, prefix = str(o["name"]), str(o.get("region", "Northeast Region")), str(o.get("prefix", "ne"))
        years = sorted(int(y) for y in o.get("years", []))
        have = {r["year"] for r in ctx.conn.execute(
            "SELECT DISTINCT year FROM demographics WHERE town_slug=%s AND source='census_bps'", (ctx.town.slug,))}
        recent = set(years[-3:])    # the latest releases get revised as late reports come in
        peers = [str(x) for x in o.get("peers", [])]    # place names as the file spells them, e.g. "Northborough town"
        peer_have = {(r["municipality"], r["fiscal_year"]) for r in ctx.conn.execute(
            "SELECT DISTINCT municipality, fiscal_year FROM muni_metrics WHERE source='census_bps'")}
        with httpx.Client(timeout=90, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
            for y in (y for y in years if y not in have or y in recent or any((_short(pn), y) not in peer_have for pn in peers)):
                url = BASE.format(region=region.replace(" ", "%20"), prefix=prefix, year=y)
                try:
                    r = client.get(url)
                    if r.status_code == 404:
                        continue    # not published yet
                    r.raise_for_status()
                    row = parse_bps(r.text, name, state)
                except Exception as e:  # noqa: BLE001
                    ctx.error(source.id, f"Permits {y}: {e}", url)
                    continue
                if row is None:
                    ctx.error(source.id, f"Permits {y}: no row for {name!r}", url)
                    continue
                for metric, value in row.items():
                    ctx.conn.execute(
                        """INSERT INTO demographics (town_slug, year, metric, value, unit, source, source_url)
                           VALUES (%s,%s,%s,%s,'count','census_bps',%s)
                           ON CONFLICT (town_slug, year, metric, source) DO UPDATE
                             SET value=EXCLUDED.value, imported_at=now()""",
                        (ctx.town.slug, y, metric, value, url))
                for pn in peers:     # the same file has the neighbors: total new units, for comparison
                    prow = parse_bps(r.text, pn, state)
                    if prow is None:
                        continue
                    total = sum(v for k, v in prow.items() if k != "building-permits:months-reported")
                    ctx.conn.execute(
                        """INSERT INTO muni_metrics (municipality, dor_code, fiscal_year, metric, value, unit, source)
                           VALUES (%s,NULL,%s,'building-permits:units',%s,'count','census_bps')
                           ON CONFLICT (municipality, fiscal_year, metric, source) DO UPDATE
                             SET value=EXCLUDED.value, imported_at=now()""",
                        (_short(pn), y, total))
                ctx.conn.commit()
        n = figures_changed(before, stored_rows(ctx, STORED, (ctx.town.slug,)))
        ctx.item(source_id=source.id, kind="demographics", status="changed" if n else "unchanged",
                 title=f"Building permits: {n} figures changed", url="https://www.census.gov/construction/bps/")
        if all(e.get("level") == "notice" for e in ctx.errors[n_errs:]):
            mark_ok(ctx, source.id)
