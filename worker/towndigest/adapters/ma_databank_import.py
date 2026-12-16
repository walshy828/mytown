"""Import Massachusetts DLS Municipal Databank exports (CSV or XLSX) dropped into the town inbox.

The DLS Gateway (https://dlsgateway.dor.state.ma.us/reports) is behind a bot challenge, so it is
not fetched automatically. Instead: open a report in your browser, export it, and save the file to
    DATA_DIR/<town>/inbox/databank/<report-name>.csv|xlsx
The file name (minus extension) becomes the report name, e.g. "tax-rates-by-class.csv".

Supported shapes:
  long:  one row per municipality per fiscal year  (columns: Municipality|DOR Code, Fiscal Year, <metrics...>)
  wide:  one row per municipality, one column per year (FY2016, 2017, ...) — for a single metric report
  votes: a "Vote Date" column (or a file named prop25-*): one row per ballot question into prop25_votes
  cherry sheets: no Municipality column; sections, then a row of years, then one row per aid line (every sheet is read)
Files whose name starts with "_" (logs, notes) are skipped.
Every numeric cell for this town becomes fiscal_metrics(metric="<report>:<column>"). If the export has other towns
(DLS lets you pick all municipalities), the ones listed under `peers` in the town file go to muni_metrics for comparison.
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
FY_COLS = ("fiscal year", "fy", "year", "fiscal_year", "schedule a fiscal year")
SHEET_KIND = (("receipt", "receipts"), ("charge", "charges"), ("assess", "charges"))


def read_sheets(path: Path) -> list[tuple[str, list[list[str]]]]:
    """Every sheet of a workbook as (sheet name, rows); a CSV is one sheet named after the file."""
    if path.suffix.lower() in (".xlsx", ".xlsm"):
        from openpyxl import load_workbook

        wb = load_workbook(path, read_only=True, data_only=True)
        return [(ws.title, [["" if c is None else str(c).strip() for c in row] for row in ws.iter_rows(values_only=True)])
                for ws in wb.worksheets]
    return [(path.stem, read_table(path))]


def read_table(path: Path) -> list[list[str]]:
    """The first (active) sheet only; use read_sheets for workbooks with several."""
    if path.suffix.lower() in (".xlsx", ".xlsm"):
        return read_sheets(path)[0][1]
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


def parse_all(rows: list[list[str]], report: str) -> list[dict]:
    """Every municipality's figures: [{municipality, dor_code, fiscal_year, metric, value, unit}]."""
    # header = first row that names a municipality/DOR column
    hi = next((i for i, r in enumerate(rows[:30]) if _find(r, MUNI_COLS) is not None or _find(r, DOR_COLS) is not None), None)
    if hi is None:
        raise ValueError("no Municipality / DOR Code header row found")
    header = rows[hi]
    mi, di, fi = _find(header, MUNI_COLS), _find(header, DOR_COLS), _find(header, FY_COLS)
    report_slug = slugify(report)
    out = []
    skip = {i for i in (mi, di, fi) if i is not None}
    year_cols = {i: int(m.group(1) + m.group(2)) for i, h in enumerate(header)
                 if (m := YEAR_COL_RE.match(h.strip()))}
    for r in rows[hi + 1:]:
        if not r:
            continue
        who = {"municipality": r[mi].strip() if mi is not None and mi < len(r) else "",
               "dor_code": int(_num(r[di])) if di is not None and di < len(r) and _num(r[di]) is not None else None}
        if not who["municipality"] and who["dor_code"] is None:
            continue
        if fi is not None:
            fy = _num(r[fi])
            if fy is None:
                continue
            # A year the town hasn't filed yet comes as a row of zeros: skip it, or it reads as the latest year.
            vals = [_num(r[i]) for i in range(len(r)) if i not in skip and i < len(header) and header[i]]
            if vals and all(v in (None, 0) for v in vals):
                continue
            for i, col in enumerate(header):
                if i in skip or i >= len(r) or not col:
                    continue
                v = _num(r[i])
                if v is not None:
                    out.append({**who, "fiscal_year": int(fy), "metric": f"{report_slug}:{slugify(col)}",
                                "value": v, "unit": _unit(col, report)})
        elif year_cols:
            for i, fy in year_cols.items():
                v = _num(r[i]) if i < len(r) else None
                if v is not None:
                    out.append({**who, "fiscal_year": fy, "metric": report_slug, "value": v, "unit": _unit("", report)})
    return out


# ---------- Proposition 2 1/2 votes ----------

VOTE_KINDS = {"override": "override", "underride": "underride", "debt": "debt_exclusion", "capital": "capital_exclusion"}


def is_vote_report(rows: list[list[str]], report: str) -> bool:
    if report.lower().startswith("prop25-"):
        return True
    return any(_find(r, ("vote date",)) is not None for r in rows[:30])


def _vote_date(s: str):
    from datetime import datetime

    s = s.strip()
    for fmt, n in (("%Y-%m-%d", 10), ("%m/%d/%Y", len(s)), ("%m/%d/%y", len(s))):
        try:
            return datetime.strptime(s[:n], fmt).date()
        except ValueError:
            continue
    return None


def parse_votes(rows: list[list[str]], report: str, town_name: str, dor_code: int | None) -> list[dict]:
    """One dict per ballot question for this town: kind, fiscal_year, vote_date, description, department, won, yes, no, amount."""
    hi = next((i for i, r in enumerate(rows[:30]) if _find(r, ("vote date",)) is not None), None)
    if hi is None:
        raise ValueError("no Vote Date header row found")
    h = rows[hi]
    ix = {k: _find(h, names) for k, names in {
        "muni": MUNI_COLS, "dor": DOR_COLS, "fy": FY_COLS, "date": ("vote date",), "result": ("win / loss", "win/loss", "result"),
        "yes": ("yes votes", "number yes", "yes"), "no": ("no votes", "number no", "no"), "type": ("vote type", "type"),
        "dept": ("department",), "desc": ("description",), "amount": ("amount",)}.items()}
    stem_kind = next((v for k, v in VOTE_KINDS.items() if k in report.lower()), None)
    cell = lambda r, k: r[ix[k]].strip() if ix[k] is not None and ix[k] < len(r) else ""  # noqa: E731
    out = []
    for r in rows[hi + 1:]:
        if not r:
            continue
        code = _num(cell(r, "dor"))
        who = {"municipality": cell(r, "muni"), "dor_code": int(code) if code is not None else None}
        if not who["municipality"] and who["dor_code"] is None:
            continue
        if not is_town(who, town_name, dor_code):
            continue
        d = _vote_date(cell(r, "date"))
        res = cell(r, "result").lower()
        if d is None or not res:
            continue
        kind = stem_kind
        t = cell(r, "type").lower()
        if t:
            kind = "underride" if "under" in t else "override" if "over" in t else kind
        if kind is None:
            raise ValueError(f"cannot tell what kind of vote {report!r} lists")
        fy, yes, no, amt = _num(cell(r, "fy")), _num(cell(r, "yes")), _num(cell(r, "no")), _num(cell(r, "amount"))
        out.append({"kind": kind, "fiscal_year": int(fy) if fy is not None else None, "vote_date": d,
                    "description": re.sub(r"\s+", " ", cell(r, "desc")), "department": cell(r, "dept") or None,
                    "won": res.startswith("w") or res in ("passed", "yes", "approved"),
                    "yes": int(yes) if yes is not None else None, "no": int(no) if no is not None else None, "amount": amt})
    return out


# ---------- Cherry sheets (state aid received, assessments and charges) ----------

YEAR_CELL_RE = re.compile(r"^(19|20)\d{2}$")


def _year_of(c: str) -> int | None:
    c = c.strip()
    if c.endswith(".0"):
        c = c[:-2]
    return int(c) if YEAR_CELL_RE.match(c) else None


def is_cherry_sheet(sheets: list[tuple[str, list[list[str]]]]) -> bool:
    """No Municipality column; instead rows that list years across the top, one aid line per row."""
    for _, rows in sheets:
        if any(_find(r, MUNI_COLS) is not None or _find(r, DOR_COLS) is not None for r in rows[:30]):
            return False
        if any(sum(_year_of(c) is not None for c in r[1:]) >= 5 for r in rows[:30]):
            return True
    return False


def _sheet_kind(name: str) -> str:
    low = name.lower()
    return next((k for key, k in SHEET_KIND if key in low), slugify(name))


def parse_cherry(sheets: list[tuple[str, list[list[str]]]], report: str) -> list[dict]:
    """[{fiscal_year, metric, value, unit}] with metric "<report>:<receipts|charges>:<line>".

    A section row is a label with nothing else on the row ("Education"); a header row lists years (a section may list
    them in its own order, e.g. General Government); a row of "-" is a sub-heading and goes back to the sheet's first order. Line names that repeat across sections get the section
    in the slug so nothing overwrites anything. Totals and sub-totals rows are kept."""
    report_slug = slugify(report)
    lines: list[tuple[str, str, str, dict[int, float]]] = []   # (kind, section, line, {year: value})
    for sheet, rows in sheets:
        kind = _sheet_kind(sheet)
        section, years, base = "", {}, {}
        for r in rows:
            if not r or not r[0].strip():
                continue
            label, rest = r[0].strip(), r[1:]
            ys = {i + 1: _year_of(c) for i, c in enumerate(rest) if _year_of(c) is not None}
            if len(ys) >= 5:
                years = ys
                base = base or ys          # the sheet's first header is its main column order
                continue
            filled = [c for c in rest if c.strip() not in ("", "-")]
            if not filled:
                if all(c.strip() == "" for c in rest):
                    section = label            # a section heading
                elif base:
                    years = base               # a "-" sub-heading: the sheet's main column order again (the state's export
                continue                       # re-lists years only on some sections, and its offset/total rows follow the main order)
            vals = {}
            for i, y in years.items():
                v = _num(r[i]) if i < len(r) else None
                if v is not None:
                    vals[y] = v
            if vals:
                lines.append((kind, section, label, vals))
    seen: dict[tuple[str, str], set[str]] = {}
    for kind, section, label, _ in lines:
        seen.setdefault((kind, slugify(label)), set()).add(section)
    out = []
    for kind, section, label, vals in lines:
        slug = slugify(label)
        if len(seen[(kind, slug)]) > 1:
            slug = f"{slugify(section)}-{slug}"
        for y, v in vals.items():
            out.append({"fiscal_year": y, "metric": f"{report_slug}:{kind}:{slug}", "value": v, "unit": "usd"})
    return out


def is_town(row: dict, town_name: str, dor_code: int | None) -> bool:
    return (dor_code is not None and row["dor_code"] == dor_code) or row["municipality"].lower() == town_name.lower()


def parse_databank(rows: list[list[str]], report: str, town_name: str, dor_code: int | None) -> list[dict]:
    """Return [{fiscal_year, metric, value, unit}] for this town."""
    return [{k: r[k] for k in ("fiscal_year", "metric", "value", "unit")}
            for r in parse_all(rows, report) if is_town(r, town_name, dor_code)]


class DatabankImportAdapter:
    type = "ma_databank_import"

    def collect(self, ctx: RunContext, source: Source) -> None:
        inbox = ctx.data_dir / ctx.town.slug / "inbox" / "databank"
        done_dir = inbox / "imported"
        inbox.mkdir(parents=True, exist_ok=True)
        dor_code = source.options.get("dor_code")
        peers = {str(p).lower() for p in source.options.get("peers", [])}   # other towns kept for comparison
        # data files only: logs and notes ("_dls-export-log.json") and temp files stay where they are
        files = sorted(p for p in inbox.iterdir() if p.is_file() and p.suffix.lower() in (".csv", ".xlsx", ".xlsm")
                       and not p.name.startswith(("_", ".", "~")))
        if not files:
            ctx.counts["databank:no_files"] += 1
            return
        for path in files:
            h = sha256(path.read_bytes())
            seen = db.get_state(ctx.conn, ctx.town.slug, source.id, f"file:{h}")
            try:
                if not seen:
                    code = int(dor_code) if dor_code else None
                    sheets = read_sheets(path)
                    rows = sheets[0][1]
                    if is_vote_report(rows, path.stem):
                        votes = parse_votes(rows, path.stem, ctx.town.name, code)
                        if not votes:
                            ctx.error(source.id, f"{path.name}: no votes for {ctx.town.name} (check DOR code / town name)")
                            continue
                        for v in votes:
                            ctx.conn.execute(
                                """INSERT INTO prop25_votes (town_slug, kind, fiscal_year, vote_date, description, department, won, yes, no, amount, source)
                                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                                   ON CONFLICT (town_slug, kind, vote_date, description) DO UPDATE
                                     SET fiscal_year=EXCLUDED.fiscal_year, department=EXCLUDED.department, won=EXCLUDED.won, yes=EXCLUDED.yes,
                                         no=EXCLUDED.no, amount=EXCLUDED.amount, source=EXCLUDED.source, imported_at=now()""",
                                (ctx.town.slug, v["kind"], v["fiscal_year"], v["vote_date"], v["description"], v["department"], v["won"],
                                 v["yes"], v["no"], v["amount"], f"dls_databank:{slugify(path.stem)}"))
                        db.set_state(ctx.conn, ctx.town.slug, source.id, f"file:{h}", {"name": path.name, "votes": len(votes)})
                        ctx.conn.commit()
                        ctx.item(source_id=source.id, kind="databank", status="new", title=f"{path.name}: {len(votes)} votes", url=str(path.name))
                        done_dir.mkdir(exist_ok=True)
                        shutil.move(str(path), done_dir / path.name)
                        continue
                    if is_cherry_sheet(sheets):
                        everyone = [{**m, "municipality": ctx.town.name, "dor_code": code} for m in parse_cherry(sheets, path.stem)]
                    else:
                        everyone = parse_all(rows, path.stem)
                    metrics = [m for m in everyone if is_town(m, ctx.town.name, code)]
                    peer_rows = [m for m in everyone if m["municipality"].lower() in peers and not is_town(m, ctx.town.name, code)]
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
                    for m in peer_rows:
                        ctx.conn.execute(
                            """INSERT INTO muni_metrics (municipality, dor_code, fiscal_year, metric, value, unit, source)
                               VALUES (%s,%s,%s,%s,%s,%s,%s)
                               ON CONFLICT (municipality, fiscal_year, metric, source) DO UPDATE
                                 SET value=EXCLUDED.value, unit=EXCLUDED.unit, dor_code=EXCLUDED.dor_code, imported_at=now()""",
                            (m["municipality"], m["dor_code"], m["fiscal_year"], m["metric"], m["value"], m["unit"],
                             f"dls_databank:{slugify(path.stem)}"))
                    db.set_state(ctx.conn, ctx.town.slug, source.id, f"file:{h}",
                                 {"name": path.name, "metrics": len(metrics), "peer_figures": len(peer_rows)})
                    ctx.conn.commit()
                    ctx.item(source_id=source.id, kind="databank", status="new",
                             title=f"{path.name}: {len(metrics)} figures" + (f" + {len(peer_rows)} for peer towns" if peer_rows else ""), url=str(path.name))
                done_dir.mkdir(exist_ok=True)
                shutil.move(str(path), done_dir / path.name)
            except Exception as e:  # noqa: BLE001
                ctx.conn.rollback()
                ctx.error(source.id, f"{path.name}: {type(e).__name__}: {e}")
