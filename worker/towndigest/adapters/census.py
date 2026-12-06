"""U.S. Census Bureau: who lives in town (population, households, housing mix, age, income).

Two sets of tables, both for the town's county subdivision (Massachusetts towns are county subdivisions):
  * ACS 5-year estimates, one request per release year (2012 onward), stored under the release's last year.
  * Decennial counts (2000, 2010, 2020) for a longer population trend.
Needs a free API key (https://api.census.gov/data/key_signup.html) in CENSUS_API_KEY; without one the source is skipped.
Stored in `demographics`. ACS releases never change, so a year already stored is not fetched again.
"""
from __future__ import annotations

import os

import httpx

from ..config import Source
from ..runctx import RunContext

ACS_URL = "https://api.census.gov/data/{year}/acs/acs5"
DECENNIAL = {  # year -> (url, population variable)
    2000: ("https://api.census.gov/data/2000/dec/sf1", "P001001"),
    2010: ("https://api.census.gov/data/2010/dec/sf1", "P001001"),
    2020: ("https://api.census.gov/data/2020/dec/pl", "P1_001N"),
}

# Raw ACS variables, one call. B25024 = units in structure, B01001 = sex by age, B15003 = educational attainment.
_UNITS = {"B25024_002E": "single-family", "B25024_003E": "single-family",   # detached + attached
          "B25024_004E": "2-4 units", "B25024_005E": "2-4 units",
          "B25024_006E": "5-19 units", "B25024_007E": "5-19 units",
          "B25024_008E": "20+ units", "B25024_009E": "20+ units",
          "B25024_010E": "other"}
_AGE_65 = [f"B01001_{n:03d}E" for n in (20, 21, 22, 23, 24, 25, 44, 45, 46, 47, 48, 49)]
_BACHELORS = [f"B15003_{n:03d}E" for n in (22, 23, 24, 25)]
_DIRECT = {
    "B01003_001E": ("population", "count"), "B11001_001E": ("households", "count"), "B25001_001E": ("housing-units", "count"),
    "B01002_001E": ("median-age", "years"), "B19013_001E": ("median-household-income", "usd"),
    "B25077_001E": ("median-home-value", "usd"), "B25064_001E": ("median-gross-rent", "usd"),
    "B09001_001E": ("population-under-18", "count"), "B25003_002E": ("owner-occupied-homes", "count"),
    "B25003_003E": ("renter-occupied-homes", "count"),
}
ACS_VARIABLES = sorted({*_DIRECT, *_UNITS, *_AGE_65, *_BACHELORS, "B01001_001E", "B15003_001E"})


def _num(v) -> float | None:
    """Census uses negative sentinels (-666666666 etc.) and null for 'not available'."""
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return None if n < -1000 else n


def parse_rows(payload: list[list[str]], name_prefix: str) -> dict[str, float | None] | None:
    """The Census API returns [header, row, row...]. Pick the row whose NAME starts with the town, as {variable: number}."""
    if not payload or len(payload) < 2:
        return None
    head = payload[0]
    for row in payload[1:]:
        rec = dict(zip(head, row))
        if rec.get("NAME", "").lower().startswith(name_prefix.lower()):
            return {k: _num(v) for k, v in rec.items() if k not in ("NAME", "state", "county", "county subdivision")}
    return None


def acs_metrics(raw: dict[str, float | None]) -> list[tuple[str, float, str]]:
    """Turn raw variables into [(metric, value, unit)]. Anything missing is left out rather than guessed."""
    out: list[tuple[str, float, str]] = []
    for var, (metric, unit) in _DIRECT.items():
        if raw.get(var) is not None:
            out.append((metric, raw[var], unit))
    groups: dict[str, float] = {}
    for var, label in _UNITS.items():
        if raw.get(var) is not None:
            groups[label] = groups.get(label, 0) + raw[var]
    out += [(f"housing-units:{label}", v, "count") for label, v in groups.items()]
    if all(raw.get(v) is not None for v in _AGE_65):
        out.append(("population-65-plus", sum(raw[v] for v in _AGE_65), "count"))
    if raw.get("B15003_001E") and all(raw.get(v) is not None for v in _BACHELORS):
        out.append(("bachelors-degree-or-higher", round(100 * sum(raw[v] for v in _BACHELORS) / raw["B15003_001E"], 1), "pct"))
    return out


PEER_METRICS = {"population", "households", "median-age", "median-household-income", "median-home-value"}


def _short(name: str) -> str:
    """'Northborough town' -> 'Northborough'."""
    return name.removesuffix(" town").removesuffix(" city")


class CensusAdapter:
    type = "census"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        key = os.environ.get("CENSUS_API_KEY", "").strip()
        if not key:
            ctx.error(source.id, "CENSUS_API_KEY is not set (free key: https://api.census.gov/data/key_signup.html)")
            return
        state, county, name = str(o.get("state", "25")), str(o["county"]), str(o["name"])
        def geo(cty: str) -> dict[str, str]:
            return {"for": "county subdivision:*", "in": f"state:{state} county:{cty}", "key": key}

        have = {(r["year"], r["source"]) for r in ctx.conn.execute(
            "SELECT DISTINCT year, source FROM demographics WHERE town_slug=%s", (ctx.town.slug,))}
        total = 0

        def fetch(url: str, get: list[str], cty: str = county) -> list[list[str]] | None:
            try:
                r = httpx.get(url, params={"get": ",".join(["NAME", *get]), **geo(cty)}, timeout=60, follow_redirects=False)
                r.raise_for_status()
                return r.json()
            except Exception as e:  # noqa: BLE001 - one bad release must not stop the rest
                ctx.error(source.id, f"{url}: {e}".replace(key, "***"), url)
                return None

        def save(year: int, metrics: list[tuple[str, float, str]], src: str, url: str) -> None:
            nonlocal total
            for metric, value, unit in metrics:
                ctx.conn.execute(
                    """INSERT INTO demographics (town_slug, year, metric, value, unit, source, source_url)
                       VALUES (%s,%s,%s,%s,%s,%s,%s)
                       ON CONFLICT (town_slug, year, metric, source) DO UPDATE
                         SET value=EXCLUDED.value, unit=EXCLUDED.unit, imported_at=now()""",
                    (ctx.town.slug, year, metric, value, unit, src, url))
            ctx.conn.commit()
            total += len(metrics)

        for y in (int(v) for v in o.get("acs_years", [])):
            if (y, "census_acs5") in have:
                continue
            url = ACS_URL.format(year=y)
            raw = parse_rows(fetch(url, ACS_VARIABLES) or [], name)
            if raw is None:
                ctx.error(source.id, f"ACS {y}: no row starting with {name!r}", url)
                continue
            save(y, acs_metrics(raw), "census_acs5", url)
        for y in (int(v) for v in o.get("decennial_years", [])):
            if (y, "census_decennial") in have or y not in DECENNIAL:
                continue
            url, var = DECENNIAL[y]
            raw = parse_rows(fetch(url, [var]) or [], name)
            if raw is None or raw.get(var) is None:
                ctx.error(source.id, f"Census {y}: no row starting with {name!r}", url)
                continue
            save(y, [("population", raw[var], "count")], "census_decennial", url)
        total += self._peers(ctx, source, fetch)
        ctx.item(source_id=source.id, kind="demographics", status="changed" if total else "unchanged",
                 title=f"Census figures: {total} new", url="https://data.census.gov")

    def _peers(self, ctx: RunContext, source: Source, fetch) -> int:
        """The same survey figures for the peer towns (muni_metrics, metric 'census:<name>'), one request per county and year."""
        o = source.options
        by_county: dict[str, list[str]] = {}
        for p in o.get("peers") or []:
            by_county.setdefault(str(p["county"]), []).append(str(p["name"]))
        have = {(r["municipality"], r["fiscal_year"]) for r in ctx.conn.execute(
            "SELECT DISTINCT municipality, fiscal_year FROM muni_metrics WHERE source='census_acs5'")}
        n = 0
        for y in (int(v) for v in o.get("acs_years", [])):
            url = ACS_URL.format(year=y)
            for county, names in by_county.items():
                todo = [nm for nm in names if (_short(nm), y) not in have]
                if not todo:
                    continue
                payload = fetch(url, ACS_VARIABLES, county)
                if payload is None:
                    continue
                for nm in todo:
                    raw = parse_rows(payload, nm)
                    if raw is None:
                        ctx.error(source.id, f"ACS {y}: no row starting with {nm!r} in county {county}", url)
                        continue
                    for metric, value, unit in acs_metrics(raw):
                        if metric not in PEER_METRICS:
                            continue
                        ctx.conn.execute(
                            """INSERT INTO muni_metrics (municipality, dor_code, fiscal_year, metric, value, unit, source)
                               VALUES (%s,NULL,%s,%s,%s,%s,'census_acs5')
                               ON CONFLICT (municipality, fiscal_year, metric, source) DO UPDATE
                                 SET value=EXCLUDED.value, imported_at=now()""",
                            (_short(nm), y, f"census:{metric}", value, unit))
                        n += 1
                ctx.conn.commit()
        return n
