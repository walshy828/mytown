"""Police logs: download the daily-log PDFs the catalog lists and read every call into `police_calls`.

The logs are listed by the `documents` source (doc_catalog, type 'log', board 'police'). They are deliberately not
stored as documents: they print names and home addresses, so they never enter search or an AI step. The PDF is kept in
DATA_DIR/police-logs and parsed by rules (police.py); only counts, streets, times and charge groups reach the database.
A file is downloaded once and re-read only when police.PARSER_VERSION changes.
"""
from __future__ import annotations

import hashlib
import subprocess

from ..config import Source
from ..police import PARSER_VERSION, parse_log
from ..runctx import RunContext


class PoliceLogsAdapter:
    type = "police_logs"

    def collect(self, ctx: RunContext, source: Source) -> None:
        slug = ctx.town.slug
        files = ctx.conn.execute(
            """SELECT DISTINCT ON (item_id) item_id, url, title FROM doc_catalog
               WHERE town_slug=%s AND doc_type='log' AND board='police' AND file_ext='pdf' ORDER BY item_id""",
            (slug,)).fetchall()
        done = {r["item_id"] for r in ctx.conn.execute(
            "SELECT item_id FROM police_log_files WHERE town_slug=%s AND parser=%s", (slug, PARSER_VERSION))}
        folder = ctx.data_dir / "police-logs"
        folder.mkdir(parents=True, exist_ok=True)
        for f in files:
            if f["item_id"] in done:
                continue
            if ctx.should_stop():
                break
            ctx.step(f["title"])
            pdf = folder / f"{f['item_id']}.pdf"
            try:
                if not pdf.exists():
                    got = ctx.http.get(f["url"])
                    if not got.content.startswith(b"%PDF"):
                        raise ValueError("not a PDF")
                    pdf.write_bytes(got.content)
                text = subprocess.run(["pdftotext", "-layout", str(pdf), "-"], check=True, capture_output=True,
                                      timeout=120).stdout.decode("utf-8", errors="replace")
                calls, unmatched = parse_log(text)
            except Exception as e:  # noqa: BLE001
                ctx.error(source.id, f"{f['title']}: {e}", f["url"])
                continue
            if not calls:
                ctx.error(source.id, f"{f['title']}: no calls read (scanned, or a new layout?)", f["url"])
                continue
            days = [c.occurred_at.date() for c in calls]
            with ctx.conn.transaction(), ctx.conn.cursor() as cur:
                cur.execute("DELETE FROM police_calls WHERE town_slug=%s AND item_id=%s", (slug, f["item_id"]))
                cur.executemany(
                    """INSERT INTO police_calls (town_slug, call_number, occurred_at, reason, category, outcome, street,
                                                 cross_street, arrests, charges, item_id, page)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                       ON CONFLICT (town_slug, call_number) DO UPDATE SET occurred_at=EXCLUDED.occurred_at,
                         reason=EXCLUDED.reason, category=EXCLUDED.category, outcome=EXCLUDED.outcome,
                         street=EXCLUDED.street, cross_street=EXCLUDED.cross_street, arrests=EXCLUDED.arrests,
                         charges=EXCLUDED.charges, item_id=EXCLUDED.item_id, page=EXCLUDED.page""",
                    [(slug, c.call_number, c.occurred_at, c.reason, c.category, c.outcome, c.street, c.cross_street,
                      c.arrests, c.charges, f["item_id"], c.page) for c in calls])
                cur.execute(
                    """INSERT INTO police_log_files (town_slug, item_id, url, title, sha, parser, first_day, last_day, calls, unmatched)
                       VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                       ON CONFLICT (town_slug, item_id) DO UPDATE SET url=EXCLUDED.url, title=EXCLUDED.title,
                         sha=EXCLUDED.sha, parser=EXCLUDED.parser, first_day=EXCLUDED.first_day, last_day=EXCLUDED.last_day,
                         calls=EXCLUDED.calls, unmatched=EXCLUDED.unmatched, parsed_at=now()""",
                    (slug, f["item_id"], f["url"], f["title"], hashlib.sha256(pdf.read_bytes()).hexdigest(),
                     PARSER_VERSION, min(days), max(days), len(calls), unmatched))
            ctx.conn.commit()
            ctx.item(source_id=source.id, kind="police_log", status="new", title=f"{f['title']}: {len(calls)} calls",
                     url=f["url"])
