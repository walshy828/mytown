"""State education open data (educationtocareer.data.mass.gov, Socrata): how students are doing, in numbers.

Five datasets, each asked with a server-side filter for just our districts and schools (a few hundred rows in all):
  ak6h-9k7x  chronic absence and attendance rate, by school and district
  t8td-gens  enrollment and selected populations (English learners, first language not English, students with
             disabilities, low income, high needs)
  vxt3-k35x  where the town's resident students are enrolled (own district, regional, charter, choice, tuition out ...)
  5izv-jyrd  net school spending: what the district spent against the state's required minimum
  n2xa-p822  four-year graduation rate

Stored in `school_stats` (kinds `dese_*`), school year ending in `fiscal_year` (2025-26 = 2026). Percent fields come as
fractions (0.074) and are stored as percents (7.4). Each dataset's rows for the years fetched are replaced, so a rerun
gives the same table. The datasets change once a year, so the source skips itself if it ran cleanly in the last 7 days
(a custom run with chosen dates always runs).
"""
from __future__ import annotations

from ..config import Source
from ..runctx import RunContext
from .socrata import mark_ok, num, query, ran_recently

BASE = "https://educationtocareer.data.mass.gov"
PAGE = BASE + "/d/{id}"


def _pct(v) -> float | None:
    n = num(v)
    return None if n is None else round(n * 100, 3)


Row = tuple[str, int, str, str, float]   # kind, fiscal_year, school, category, value


def _in(codes) -> str:
    return ", ".join(f"'{c}'" for c in codes)


def parse_absence(rows: list[dict], names: dict[str, str]) -> list[Row]:
    out: list[Row] = []
    for r in rows:
        name = names.get(r.get("org_code", ""))
        if not name or r.get("stu_grp") != "All Students" or r.get("attend_period") != "End of Year":
            continue
        y = int(r["sy"])
        for kind, field in (("dese_chronic_absent_pct", "pct_chron_abs_10"), ("dese_attend_rate", "attend_rate")):
            v = _pct(r.get(field))
            if v is not None:
                out.append((kind, y, name, "", v))
    return out


_POP = {"dese_el_pct": ("el_pct", True), "dese_flne_pct": ("flne_pct", True), "dese_swd_pct": ("swd_pct", True),
        "dese_low_income_pct": ("li_pct", True), "dese_high_needs_pct": ("hn_pct", True),
        "dese_el_cnt": ("el_cnt", False), "dese_flne_cnt": ("flne_cnt", False), "dese_enrollment_total": ("total_cnt", False)}


def parse_populations(rows: list[dict], names: dict[str, str]) -> list[Row]:
    out: list[Row] = []
    for r in rows:
        name = names.get(r.get("org_code", ""))
        if not name:
            continue
        y = int(r["sy"])
        for kind, (field, is_pct) in _POP.items():
            v = _pct(r.get(field)) if is_pct else num(r.get(field))
            if v is not None:
                out.append((kind, y, name, "", v))
    return out


def parse_resident(rows: list[dict]) -> list[Row]:
    """Rows are already summed by year, district and reason on the server."""
    out: list[Row] = []
    for r in rows:
        v = num(r.get("enr_cnt"))
        if v is not None and r.get("dist_name") and r.get("enr_reason"):
            out.append(("dese_resident_enrollment", int(r["sy"]), r["dist_name"], r["enr_reason"], v))
    return out


def parse_nss(rows: list[dict], names: dict[str, str]) -> list[Row]:
    out: list[Row] = []
    for r in rows:
        name = names.get(r.get("dist_code", ""))
        if not name:
            continue
        y = int(r["sy"])
        for kind, field, f in (("dese_nss_actual", "actl_nss_amt", num), ("dese_nss_required", "req_nss_amt", num),
                               ("dese_nss_pct_required", "actl_nss_req_cnt", _pct)):
            v = f(r.get(field))
            if v is not None:
                out.append((kind, y, name, "", v))
    return out


def parse_graduation(rows: list[dict], names: dict[str, str], rate_type: str) -> list[Row]:
    out: list[Row] = []
    for r in rows:
        name = names.get(r.get("org_code", ""))
        if not name or r.get("stu_grp") != "All Students" or r.get("grad_rate_type") != rate_type:
            continue
        v = _pct(r.get("grad_pct"))
        if v is not None:
            out.append(("dese_grad_rate_4yr", int(r["sy"]), name, "", v))
    return out


class DeseOpenDataAdapter:
    type = "dese_open_data"

    def _store(self, ctx: RunContext, rows: list[Row], kinds: list[str], dataset: str) -> int:
        """Replace this dataset's rows for the years it returned (delete + insert), in one transaction."""
        if not rows:
            return 0
        years = sorted({y for _, y, *_ in rows})
        url = PAGE.format(id=dataset)
        ctx.conn.execute("DELETE FROM school_stats WHERE town_slug=%s AND kind = ANY(%s) AND fiscal_year = ANY(%s)",
                         (ctx.town.slug, kinds, years))
        with ctx.conn.cursor() as cur:
            cur.executemany(
                """INSERT INTO school_stats (town_slug, fiscal_year, kind, school, category, value, doc_url)
                   VALUES (%s,%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (town_slug, fiscal_year, kind, school, category)
                   DO UPDATE SET value=EXCLUDED.value, doc_url=EXCLUDED.doc_url, imported_at=now()""",
                [(ctx.town.slug, y, k, s, c, v, url) for k, y, s, c, v in rows])
        ctx.conn.commit()
        return len(rows)

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        districts: dict[str, str] = {str(k): v for k, v in (o.get("district_codes") or {}).items()}
        schools: dict[str, str] = {str(k): v for k, v in (o.get("school_codes") or {}).items()}
        if not districts:
            ctx.error(source.id, "no district_codes configured", BASE)
            return
        if ran_recently(ctx, source.id):
            ctx.notice(source.id, "ran in the last 7 days; these datasets change once a year, so skipped", BASE)
            return
        start = str(int(o.get("since_year", 2016)))
        town_name = o.get("town_name") or ctx.town.name
        grad_districts = {str(k): v for k, v in (o.get("graduation_codes") or {}).items()}
        rate_type = o.get("graduation_rate_type", "4-Year Adjusted Cohort Graduation Rate")
        orgs = {**districts, **schools}
        n_errs = len(ctx.errors)

        jobs = [
            ("ak6h-9k7x", ["dese_chronic_absent_pct", "dese_attend_rate"],
             {"$select": "sy,org_code,stu_grp,attend_period,pct_chron_abs_10,attend_rate",
              "$where": f"org_code in ({_in(orgs)}) AND stu_grp='All Students' AND attend_period='End of Year' AND sy>='{start}'",
              "$order": "sy", "$limit": "5000"}, lambda rows: parse_absence(rows, orgs)),
            ("t8td-gens", list(_POP),
             {"$select": "sy,org_code,total_cnt,el_cnt,el_pct,flne_cnt,flne_pct,swd_pct,li_pct,hn_pct",
              "$where": f"org_code in ({_in(orgs)}) AND sy>='{start}'", "$order": "sy", "$limit": "5000"},
             lambda rows: parse_populations(rows, orgs)),
            ("vxt3-k35x", ["dese_resident_enrollment"],
             {"$select": "sy,dist_name,enr_reason,sum(enr_cnt) AS enr_cnt",
              "$where": f"town_name='{town_name}' AND sy>='{start}'", "$group": "sy,dist_name,enr_reason",
              "$order": "sy", "$limit": "5000"}, parse_resident),
            ("5izv-jyrd", ["dese_nss_actual", "dese_nss_required", "dese_nss_pct_required"],
             {"$select": "sy,dist_code,req_nss_amt,actl_nss_amt,actl_nss_req_cnt",
              "$where": f"dist_code in ({_in(districts)}) AND sy>='{start}'", "$order": "sy", "$limit": "5000"},
             lambda rows: parse_nss(rows, districts)),
        ]
        if grad_districts:
            jobs.append(("n2xa-p822", ["dese_grad_rate_4yr"],
                         {"$select": "sy,org_code,stu_grp,grad_rate_type,grad_pct",
                          "$where": f"org_code in ({_in(grad_districts)}) AND stu_grp='All Students' AND grad_rate_type='{rate_type}' AND sy>='{start}'",
                          "$order": "sy", "$limit": "5000"}, lambda rows: parse_graduation(rows, grad_districts, rate_type)))
        total = 0
        for dataset, kinds, params, parse in jobs:
            if ctx.progress:
                ctx.progress.detail(f"state education data {dataset}")
            try:
                rows = parse(query(BASE, dataset, params))
            except Exception as e:  # noqa: BLE001 - one dataset failing must not stop the others
                ctx.conn.rollback()
                ctx.error(source.id, f"{dataset}: {e}", PAGE.format(id=dataset))
                continue
            if not rows:
                ctx.notice(source.id, f"{dataset}: no rows for our districts", PAGE.format(id=dataset))
                continue
            n = self._store(ctx, rows, kinds, dataset)
            total += n
            ctx.item(source_id=source.id, kind="school_stats", status="changed", title=f"State education data {dataset}: {n} figures",
                     url=PAGE.format(id=dataset))
        if all(e.get("level") == "notice" for e in ctx.errors[n_errs:]):
            mark_ok(ctx, source.id)
