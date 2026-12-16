"""CTHRU: what the state comptroller paid the town (payments to vendors, cthru.data.socrata.com dataset pegc-naaa).

The dataset is every state payment (tens of millions of rows), so it is only ever asked in aggregate with a server-side
filter: payments to the town itself (vendor name equals one of the configured spellings), summed by state fiscal year,
department and appropriation. Stored in `state_payments`. Each fiscal year fetched is replaced, so reruns give the
same table. The latest fiscal year is partial until the state closes it. Skipped if it ran cleanly in the last 7 days
(a custom run with chosen dates always runs).
"""
from __future__ import annotations

from ..config import Source
from ..runctx import RunContext
from .socrata import mark_ok, num, query, ran_recently

BASE = "https://cthru.data.socrata.com"
DATASET = "pegc-naaa"
PAGE = f"{BASE}/d/{DATASET}"


def parse_payments(rows: list[dict]) -> list[tuple[int, str, str, float, int]]:
    """(fiscal_year, department, appropriation, amount, payments) for each aggregated row."""
    out = []
    for r in rows:
        amount = num(r.get("amount"))
        if amount is None or not r.get("budget_fiscal_year"):
            continue
        out.append((int(r["budget_fiscal_year"]), (r.get("department") or "").strip(), (r.get("appropriation_name") or "").strip(),
                    amount, int(float(r.get("n") or 0))))
    return out


class CthruPaymentsAdapter:
    type = "cthru_payments"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        vendors = [str(v) for v in (o.get("vendors") or [])]
        if not vendors:
            ctx.error(source.id, "no vendors configured", PAGE)
            return
        if ran_recently(ctx, source.id):
            ctx.notice(source.id, "ran in the last 7 days; the state data is refreshed daily but changes slowly, so skipped", PAGE)
            return
        first = int(o.get("since_fiscal_year", 2019))
        names = ", ".join("'" + v.replace("'", "''") + "'" for v in vendors)
        try:
            rows = query(BASE, DATASET, {
                "$select": "budget_fiscal_year, department, appropriation_name, sum(amount) AS amount, count(*) AS n",
                "$where": f"vendor in ({names}) AND budget_fiscal_year >= '{first}'",
                "$group": "budget_fiscal_year, department, appropriation_name",
                "$order": "budget_fiscal_year", "$limit": "50000"})
            data = parse_payments(rows)
        except Exception as e:  # noqa: BLE001
            ctx.error(source.id, f"{DATASET}: {e}", PAGE)
            return
        if not data:
            ctx.notice(source.id, "no state payments found for the configured vendor names", PAGE)
            return
        years = sorted({d[0] for d in data})
        ctx.conn.execute("DELETE FROM state_payments WHERE town_slug=%s AND fiscal_year = ANY(%s)", (ctx.town.slug, years))
        with ctx.conn.cursor() as cur:
            cur.executemany(
                """INSERT INTO state_payments (town_slug, fiscal_year, department, appropriation, amount, payments)
                   VALUES (%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (town_slug, fiscal_year, department, appropriation)
                   DO UPDATE SET amount=state_payments.amount + EXCLUDED.amount, payments=state_payments.payments + EXCLUDED.payments, fetched_at=now()""",
                [(ctx.town.slug, *d) for d in data])
        ctx.conn.commit()
        ctx.item(source_id=source.id, kind="state_payments", status="changed",
                 title=f"State payments to the town, FY{years[0]}-FY{years[-1]}: {len(data)} lines", url=PAGE)
        mark_ok(ctx, source.id)
