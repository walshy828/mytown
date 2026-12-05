"""Import Massachusetts DLS Municipal Databank exports (CSV or XLSX) dropped into the town inbox.

The DLS Gateway (https://dlsgateway.dor.state.ma.us/reports) is behind a bot challenge, so it is
not fetched automatically. Instead: open a report in your browser, export it, and save the file to
    DATA_DIR/<town>/inbox/databank/<report-name>.csv|xlsx
The file name (minus extension) becomes the report name, e.g. "tax-rates-by-class.csv".

Supported shapes:
  long:  one row per municipality per fiscal year  (columns: Municipality|DOR Code, Fiscal Year, <metrics...>)
  wide:  one row per municipality, one column per year (FY2016, 2017, ...) — for a single metric report
Every numeric cell for this town becomes fiscal_metrics(metric="<report>:<column>").
"""
from __future__ import annotations

import csv
import io
import re
import shutil
from pathlib import Path

from .. import db
from ..boards import slugify
from ..config import Source
from ..runctx import RunContext
from ..textutil import sha256

YEAR_COL_RE = re.compile(r"^(?:FY\s*)?(19|20)(\d{2})$", re.I)
MUNI_COLS = ("municipality", "muni", "town", "lea name", "name")
DOR_COLS = ("dor code", "dor_code", "code", "lea")
FY_COLS = ("fiscal year", "fy", "year", "fiscal_year")


def read_table(path: Path) -> list[list[str]]:
    if path.suffix.lower() in (".xlsx", ".xlsm"):
        from openpyxl import load_workbook

        wb = load_workbook(path, read_only=True, data_only=True)
        ws = wb.worksheets[0]
        return [["" if c is None else str(c).strip() for c in row] for row in ws.iter_rows(values_only=True)]
    text = path.read_bytes().decode("utf-8-sig", errors="replace")
    return [[c.strip() for c in row] for row in csv.reader(io.StringIO(text))]


def _num(s: str) -> float | None:
    s = s.strip().replace(",", "").replace("$", "")
    if not s or s in ("-", "N/A", "NA"):
        return None
    neg = s.startswith("(") and s.endswith(")")
    s = s.strip("()").rstrip("%")
    try:
        v = float(s)
    except ValueError:
        return None
    return -v if neg else v


def _unit(col: str, report: str) -> str:
    c = f"{report} {col}".lower()
    if "%" in col or "percent" in c or "pct" in c:
        return "pct"
    if "tax rate" in c or "tax-rate" in c or c.endswith("rate"):
        return "usd_per_1000"
    if "count" in c or "parcels" in c or "population" in c or "number" in c:
        return "count"
    return "usd"


def _find(header: list[str], names) -> int | None:
    low = [h.lower().strip() for h in header]
    for n in names:
        if n in low:
            return low.index(n)
    return None


def parse_databank(rows: list[list[str]], report: str, town_name: str, dor_code: int | None) -> list[dict]:
    """Return [{fiscal_year, metric, value, unit}] for this town."""
    # header = first row that names a municipality/DOR column
    hi = next((i for i, r in enumerate(rows[:30]) if _find(r, MUNI_COLS) is not None or _find(r, DOR_COLS) is not None), None)
    if hi is None:
        raise ValueError("no Municipality / DOR Code header row found")
    header = rows[hi]
    mi, di, fi = _find(header, MUNI_COLS), _find(header, DOR_COLS), _find(header, FY_COLS)

    def is_town(r: list[str]) -> bool:
        if di is not None and dor_code is not None and di < len(r) and _num(r[di]) == dor_code:
            return True
        return mi is not None and mi < len(r) and r[mi].strip().lower() == town_name.lower()

    report_slug = slugify(report)
    out = []
    skip = {i for i in (mi, di, fi) if i is not None}
    year_cols = {i: int(m.group(1) + m.group(2)) for i, h in enumerate(header)
                 if (m := YEAR_COL_RE.match(h.strip()))}
    for r in rows[hi + 1:]:
        if not r or not is_town(r):
            continue
        if fi is not None:
            fy = _num(r[fi])
            if fy is None:
                continue
            for i, col in enumerate(header):
                if i in skip or i >= len(r) or not col:
                    continue
                v = _num(r[i])
                if v is not None:
                    out.append({"fiscal_year": int(fy), "metric": f"{report_slug}:{slugify(col)}",
                                "value": v, "unit": _unit(col, report)})
        elif year_cols:
            for i, fy in year_cols.items():
                v = _num(r[i]) if i < len(r) else None
                if v is not None:
                    out.append({"fiscal_year": fy, "metric": report_slug, "value": v, "unit": _unit("", report)})
    return out


class DatabankImportAdapter:
    type = "ma_databank_import"

    def collect(self, ctx: RunContext, source: Source) -> None:
        inbox = ctx.data_dir / ctx.town.slug / "inbox" / "databank"
        done_dir = inbox / "imported"
        inbox.mkdir(parents=True, exist_ok=True)
        dor_code = source.options.get("dor_code")
        files = sorted(p for p in inbox.iterdir() if p.suffix.lower() in (".csv", ".xlsx", ".xlsm"))
        if not files:
            ctx.counts["databank:no_files"] += 1
            return
        for path in files:
            h = sha256(path.read_bytes())
            seen = db.get_state(ctx.conn, ctx.town.slug, source.id, f"file:{h}")
            try:
                if not seen:
                    metrics = parse_databank(read_table(path), path.stem, ctx.town.name,
                                             int(dor_code) if dor_code else None)
                    if not metrics:
                        ctx.error(source.id, f"{path.name}: no rows for {ctx.town.name} (check DOR code / town name)")
                        continue
                    for m in metrics:
                        ctx.conn.execute(
                            """INSERT INTO fiscal_metrics (town_slug, fiscal_year, metric, value, unit, source, source_url)
                               VALUES (%s,%s,%s,%s,%s,%s,%s)
                               ON CONFLICT (town_slug, fiscal_year, metric, source) DO UPDATE
                                 SET value=EXCLUDED.value, unit=EXCLUDED.unit, imported_at=now()""",
                            (ctx.town.slug, m["fiscal_year"], m["metric"], m["value"], m["unit"],
                             f"dls_databank:{slugify(path.stem)}", "https://dlsgateway.dor.state.ma.us/reports"),
                        )
                    db.set_state(ctx.conn, ctx.town.slug, source.id, f"file:{h}", {"name": path.name, "metrics": len(metrics)})
                    ctx.conn.commit()
                    ctx.item(source_id=source.id, kind="databank", status="new",
                             title=f"{path.name}: {len(metrics)} figures", url=str(path.name))
                done_dir.mkdir(exist_ok=True)
                shutil.move(str(path), done_dir / path.name)
            except Exception as e:  # noqa: BLE001
                ctx.conn.rollback()
                ctx.error(source.id, f"{path.name}: {type(e).__name__}: {e}")
