"""Chapter 40B Subsidized Housing Inventory (SHI): how much of the town's housing counts as affordable.

The state's SHI summary lists every municipality with its year-round housing units, the units on the inventory
and the percent subsidized (10% is the state's goal; towns under it can face comprehensive permits). mass.gov blocks
automated downloads, so, as with the Databank, save the Excel/CSV summary into
    DATA_DIR/<town>/inbox/shi/<anything with the year, e.g. shi-2025.xlsx>
and it is imported on the next run. The year comes from the file name (default: this year).
The columns are found by name (Municipality / Year-Round Housing Units / SHI Units / Percent), not by position,
since the state has re-laid the sheet out over the years. Peer towns listed under `peers` are kept for comparison.
"""
from __future__ import annotations

import re
import shutil

from .. import db
from ..config import Source
from ..runctx import RunContext
from ..textutil import sha256
from .ma_databank_import import _num, read_table

_MUNI = ("municipality", "city/town", "city / town", "community", "town", "city or town")


def _col(header: list[str], *needles: str, avoid: tuple[str, ...] = ()) -> int | None:
    for i, h in enumerate(header):
        low = re.sub(r"\s+", " ", h.lower())
        if all(n in low for n in needles) and not any(a in low for a in avoid):
            return i
    return None


def parse_shi(rows: list[list[str]]) -> dict[str, dict[str, float]]:
    """{municipality: {year-round-units, shi-units, percent}} (a figure is left out when the sheet doesn't have it)."""
    hi = next((i for i, r in enumerate(rows[:40]) if any(c.strip().lower() in _MUNI for c in r)), None)
    if hi is None:
        raise ValueError("no Municipality header row found")
    header = rows[hi]
    mi = next(i for i, c in enumerate(header) if c.strip().lower() in _MUNI)
    yr = _col(header, "year", "round")
    shi = _col(header, "shi", "unit", avoid=("%", "percent")) or _col(header, "subsidized", "unit", avoid=("%", "percent", "total development"))
    pct = _col(header, "percent") or _col(header, "%")
    out: dict[str, dict[str, float]] = {}
    for r in rows[hi + 1:]:
        if len(r) <= mi or not r[mi].strip():
            continue
        rec: dict[str, float] = {}
        for key, idx in (("year-round-units", yr), ("shi-units", shi), ("percent", pct)):
            v = _num(r[idx]) if idx is not None and idx < len(r) else None
            if v is not None:
                rec[key] = v
        if "percent" not in rec and rec.get("year-round-units") and "shi-units" in rec:
            rec["percent"] = round(100 * rec["shi-units"] / rec["year-round-units"], 2)
        elif "percent" in rec and rec["percent"] < 1 and rec.get("shi-units") and rec.get("year-round-units") \
                and abs(rec["percent"] * 100 - 100 * rec["shi-units"] / rec["year-round-units"]) < 0.5:
            rec["percent"] = round(rec["percent"] * 100, 2)      # stored as a fraction (0.0432), not 4.32
        if rec:
            out[r[mi].strip()] = rec
    return out


class ShiImportAdapter:
    type = "shi_import"

    def collect(self, ctx: RunContext, source: Source) -> None:
        inbox = ctx.data_dir / ctx.town.slug / "inbox" / "shi"
        inbox.mkdir(parents=True, exist_ok=True)
        files = sorted(p for p in inbox.iterdir() if p.suffix.lower() in (".csv", ".xlsx", ".xlsm"))
        if not files:
            ctx.counts["shi:no_files"] += 1
            return
        peers = {str(p).lower() for p in source.options.get("peers", [])}
        for path in files:
            h = sha256(path.read_bytes())
            try:
                if not db.get_state(ctx.conn, ctx.town.slug, source.id, f"file:{h}"):
                    m = re.search(r"(19|20)\d{2}", path.stem)
                    year = int(m.group(0)) if m else ctx.today.year
                    table = parse_shi(read_table(path))
                    mine = next((v for k, v in table.items() if k.lower() in (ctx.town.name.lower(), f"{ctx.town.name} town".lower())), None)
                    if not mine:
                        ctx.error(source.id, f"{path.name}: no row for {ctx.town.name}")
                        continue
                    for key, value in mine.items():
                        ctx.conn.execute(
                            """INSERT INTO demographics (town_slug, year, metric, value, unit, source, source_url)
                               VALUES (%s,%s,%s,%s,%s,'dhcd_shi','https://www.mass.gov/info-details/subsidized-housing-inventory')
                               ON CONFLICT (town_slug, year, metric, source) DO UPDATE
                                 SET value=EXCLUDED.value, imported_at=now()""",
                            (ctx.town.slug, year, f"affordable-housing:{key}", value, "pct" if key == "percent" else "count"))
                    n = 0
                    for name, rec in table.items():
                        base = re.sub(r" town$| city$", "", name, flags=re.I).lower()
                        if base in peers and "percent" in rec:
                            ctx.conn.execute(
                                """INSERT INTO muni_metrics (municipality, dor_code, fiscal_year, metric, value, unit, source)
                                   VALUES (%s,NULL,%s,'affordable-housing:percent',%s,'pct','dhcd_shi')
                                   ON CONFLICT (municipality, fiscal_year, metric, source) DO UPDATE
                                     SET value=EXCLUDED.value, imported_at=now()""",
                                (re.sub(r" town$| city$", "", name, flags=re.I), year, rec["percent"]))
                            n += 1
                    db.set_state(ctx.conn, ctx.town.slug, source.id, f"file:{h}", {"name": path.name, "year": year, "peers": n})
                    ctx.conn.commit()
                    ctx.item(source_id=source.id, kind="shi", status="new", title=f"{path.name}: {year} inventory", url=path.name)
                (inbox / "imported").mkdir(exist_ok=True)
                shutil.move(str(path), inbox / "imported" / path.name)
            except Exception as e:  # noqa: BLE001
                ctx.conn.rollback()
                ctx.error(source.id, f"{path.name}: {type(e).__name__}: {e}")
