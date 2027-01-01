"""Build the Money page's capital, debt and accounts data: towns/<slug>/money_plan.yaml -> web/content/money/plan.json.

Hand-kept from the Capital Improvement and Planning Committee's presentations (spend trend, debt outlook, ten-year bond
plan) and the draft financial reserves policy, plus the latest figures said at meetings. One cite per block:
{doc, page} or {meeting, item}. The FY28 request list itself lives in the capital ledger (capital_requests), not here.

It also ties the FY28-FY29 jump in debt payments to its loans (`jump.parts[].loan`: article, ballot question, topic) and holds
the road program (`roads`): payments by phase, contracts, and DPW's list of roads by year. `proposed` is every project on the
bond plan, one by one, for /borrowing: who would pay, how long, and whether a vote on it is likely (docs/borrowing-design.md).
`waiting` is what /borrowing/waiting needs: how fast building prices rise, what the state pays, what a wait costs beside the price.
`categories` groups projects and loans by what the money is for. --sheet / --compare take a new capital plan in as a
spreadsheet (docs/capital-plan-intake.md).

--check (needs DATABASE_URL) also confirms every figure is printed on the page it cites: each dollar amount as
1,234,567, each bond-plan project string and each policy target as printed (spacing ignored). Meeting cites must name a
summary item that exists.

Run:  python -m towndigest.money_plan [--town southborough-ma] [--out ../web/content/money] [--check]
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[2]


def _flat(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").replace("–", "-").replace("—", "-")).strip()


def _fig(n: float) -> str:
    return f"{int(round(n)):,}"


class Pages:
    """Page text from the database, cached per document; None when there is no database."""

    def __init__(self) -> None:
        self.conn = None
        url = os.environ.get("DATABASE_URL")
        if url:
            from .db import connect
            self.conn = connect(url)
        self.docs: dict[int, dict[int, str]] = {}
        self.summaries: dict[int, list] = {}

    def page(self, doc: int, page: int) -> str | None:
        if self.conn is None:
            return None
        if doc not in self.docs:
            from .ai.cards import split_pages
            r = self.conn.execute("SELECT body FROM documents WHERE id=%s", (doc,)).fetchone()
            self.docs[doc] = split_pages(r["body"] or "") if r else {}
        return self.docs[doc].get(page)

    def items(self, meeting: int) -> list | None:
        if self.conn is None:
            return None
        if meeting not in self.summaries:
            r = self.conn.execute("SELECT summary FROM meeting_summaries WHERE meeting_id=%s", (meeting,)).fetchone()
            self.summaries[meeting] = (r["summary"] or {}).get("items", []) if r else []
        return self.summaries[meeting]


def check(raw: dict[str, Any], pages: Pages) -> list[str]:
    errs: list[str] = []

    def cite(c: Any, where: str) -> dict | None:
        if not isinstance(c, dict) or len([k for k in ("doc", "meeting") if k in c]) != 1:
            errs.append(f"{where}: cite needs exactly one of doc, meeting")
            return None
        if "doc" in c and not isinstance(c.get("page"), int):
            errs.append(f"{where}: doc cite needs an integer page")
            return None
        if "doc" in c and pages.conn is not None and pages.page(c["doc"], c["page"]) is None:
            errs.append(f"{where}: document {c['doc']} has no page {c['page']}")
            return None
        if "meeting" in c:
            items = pages.items(c["meeting"])
            if items is not None and not (isinstance(c.get("item"), int) and 0 <= c["item"] < len(items)):
                errs.append(f"{where}: meeting {c['meeting']} has no summary item {c.get('item')}")
        return c

    def printed(c: dict | None, texts: list[str], where: str) -> None:
        if not c or "doc" not in c:
            return
        src = pages.page(c["doc"], c["page"])
        if src is None:
            return
        flat = _flat(src)
        for t in texts:
            if _flat(t) not in flat:
                errs.append(f"{where}: '{t}' is not printed on doc {c['doc']} page {c['page']}")

    cap = raw.get("capital") or {}
    cite(cap.get("cite"), "capital")
    if cap.get("caveat"):
        cite(cap["caveat"].get("cite"), "capital.caveat")

    st = cap.get("spend_trend") or {}
    c = cite(st.get("cite"), "spend_trend")
    n = len(st.get("years") or [])
    for fund in ("general_fund", "water_fund"):
        for k, vals in (st.get(fund) or {}).items():
            if len(vals) != n:
                errs.append(f"spend_trend.{fund}.{k}: {len(vals)} values for {n} years")
            printed(c, [_fig(v) for v in vals if v], f"spend_trend.{fund}.{k}")

    f28 = cap.get("fy28") or {}
    c = cite(f28.get("cite"), "fy28")
    printed(c, [_fig(f28[k]) for k in ("new_requests", "maintenance", "lease", "total") if f28.get(k)], "fy28")
    if f28 and f28["new_requests"] + f28["maintenance"] + f28["lease"] != f28["total"]:
        errs.append("fy28: new_requests + maintenance + lease != total")
    for i, x in enumerate(f28.get("later") or []):
        cite(x.get("cite"), f"fy28.later[{i}]")

    do = cap.get("debt_outlook") or {}
    c = cite(do.get("cite"), "debt_outlook")
    n = len(do.get("years") or [])
    for fnd in do.get("funds") or []:
        if len(fnd["values"]) != n:
            errs.append(f"debt_outlook.{fnd['id']}: {len(fnd['values'])} values for {n} years")
        printed(c, [_fig(v) for v in fnd["values"] if v], f"debt_outlook.{fnd['id']}")
    tot = do.get("total") or []
    printed(c, [_fig(v) for v in tot], "debt_outlook.total")
    for i, t in enumerate(tot):
        s = sum(f["values"][i] for f in do.get("funds") or [])
        if abs(s - t) > 2:
            errs.append(f"debt_outlook: funds add to {s:,} in year {i}, total says {t:,}")
    printed(c, [p["printed"] for p in (do.get("jump") or {}).get("parts", [])], "debt_outlook.jump")

    # Each loan behind the jump: its amount printed on the page cited, an article to link to.
    for part in (do.get("jump") or {}).get("parts", []):
        if loan := part.get("loan"):
            w = f"jump.{loan['id']}"
            printed(cite(loan.get("cite"), w), [_fig(loan["amount"])] if loan["id"] != "roads" else [], w)
            if not (loan.get("article") or {}).get("num"):
                errs.append(f"{w}: no Town Meeting article")
    errs += _check_roads(cap, cite, printed)
    rates = cap.get("rates") or {}
    for s in rates.get("seen") or []:
        w = f"rates.{s.get('when')}"
        if ("cite" in s) == ("href" in s):
            errs.append(f"{w}: needs a cite or an href, not both")
        elif "cite" in s:
            printed(cite(s["cite"], w), [s.get("printed") or f"{s['rate']:.2f}"], w)
        elif not s["href"].startswith("https://"):
            errs.append(f"{w}: href must be a web address")
    for k in ("refinanced", "rating", "existing"):
        if rates:
            cite((rates.get(k) or {}).get("cite"), f"rates.{k}")

    bp = cap.get("bond_plan") or {}
    c = cite(bp.get("cite"), "bond_plan")
    if bp.get("note_cite"):
        cite(bp["note_cite"], "bond_plan.note_cite")
    printed(c, [_fig(bp.get("total") or 0)], "bond_plan.total")
    for y in bp.get("years") or []:
        printed(c, [_fig(y["amount"]), *y["projects"]], f"bond_plan.FY{y['fy']}")
    if bp and sum(y["amount"] for y in bp["years"]) != bp["total"]:
        errs.append("bond_plan: years don't add to total")

    errs += _check_proposed(cap, cite, printed)
    errs += check_categories(cap, loan_names())
    errs += _check_waiting(cap, cite, printed)

    acc = raw.get("accounts") or {}
    pol = acc.get("policy") or {}
    cite(pol.get("cite"), "accounts.policy")
    if pol.get("total_target"):
        printed(cite(pol["total_target"]["cite"], "accounts.total_target"), [pol["total_target"]["text"]], "accounts.total_target")
    for t in pol.get("targets") or []:
        printed(cite(t.get("cite"), f"policy.{t['id']}"), [t["target"]], f"policy.{t['id']}")
    for x in acc.get("latest") or []:
        cite(x.get("cite"), f"latest.{x['id']}")
    return errs


PAYS = ("general", "water", "cpa", "ambulance")


def _printed_usd(project: str) -> float:
    """"Woodward & Trottier HVAC replacement ($8.0M each)" -> 16,000,000: what one line of the bond plan adds up to."""
    m = re.search(r"\(\$([\d.]+)M(\s+each)?", project)
    return float(m.group(1)) * 1e6 * (2 if m.group(2) else 1) if m else 0.0


def _links(links: Any, w: str, cite: Any, errs: list[str]) -> list[dict | None]:
    """Labeled links, each to a cite of ours or to an address."""
    out = []
    for x in links or []:
        if not x.get("label") or ("cite" in x) == ("href" in x):
            errs.append(f"{w}: each link needs a label and a cite or an href, not both")
        elif "href" in x and not x["href"].startswith(("https://", "/")):
            errs.append(f"{w}: '{x['href']}' is not an address")
        out.append(cite(x["cite"], w) if "cite" in x else None)
    return out


def _check_proposed(cap: dict[str, Any], cite: Any, printed: Any) -> list[str]:
    """/borrowing's projects against the bond plan: every printed project is covered, in its year, for its amount."""
    pr, errs = cap.get("proposed"), []
    if not pr:
        return errs
    cite(pr.get("rate_cite"), "proposed.rate")
    plan = {p: y["fy"] for y in (cap.get("bond_plan") or {}).get("years") or [] for p in y["projects"]}
    sums: dict[str, float] = dict.fromkeys(plan, 0.0)
    for k, a in (pr.get("aid") or {}).items():
        w = f"proposed.aid.{k}"
        if not 0 < a.get("pct", 0) <= 100 or not a.get("label") or not a.get("note") or not a.get("links"):
            errs.append(f"{w}: needs a label, a note, a link and a percent over 0 and up to 100")
            continue
        first = _links(a["links"], w, cite, errs)
        printed(first[0], [f"{a['pct']:g}%"], w)      # the first link is the one that prints the rate
    ids = [p["id"] for p in pr["projects"]]
    errs += [f"proposed: {i} is listed twice" for i in sorted({i for i in ids if ids.count(i) > 1})]
    for p in pr["projects"]:
        w = f"proposed.{p['id']}"
        if p["from"] not in plan:
            errs.append(f"{w}: '{p['from']}' is not in the bond plan (a new plan was read: match it again)")
            continue
        sums[p["from"]] += p["amount"]
        if p["fy"] != plan[p["from"]]:
            errs.append(f"{w}: bond year FY{p['fy']}, the bond plan says FY{plan[p['from']]}")
        if p["pays"] not in PAYS:
            errs.append(f"{w}: pays must be one of {', '.join(PAYS)}")
        if p.get("likely") and p["pays"] != "general":
            errs.append(f"{w}: likely is only for projects paid from taxes")
        if not p.get("why") or not 1 <= p.get("term", 0) <= 30:
            errs.append(f"{w}: needs a why and a term of 1 to 30 years")
        cite(p.get("cite"), w)
        for k in [*([p["aid"]] if p.get("aid") else []), *(p.get("try") or [])]:
            if k not in (pr.get("aid") or {}):
                errs.append(f"{w}: '{k}' is not one of the kinds of state aid")
        _links(p.get("aid_links"), f"{w}.aid_links", cite, errs)
        for o in p.get("options") or []:
            c = cite(o.get("cite"), f"{w}.{o['id']}")
            if o["amount"] % 100_000:       # an exact figure must be printed; a rounded one is said or shortened ("$45.0M")
                printed(c, [_fig(o["amount"])], f"{w}.{o['id']}")
    for line, total in sums.items():
        if abs(total - _printed_usd(line)) > 5_000:
            errs.append(f"proposed: entries for '{line}' add to {total:,.0f}")
    return errs


def _check_waiting(cap: dict[str, Any], cite: Any, printed: Any) -> list[str]:
    """/borrowing/waiting: every rate has one source, every project is on the list, and the worked-out figures add up."""
    wt, errs = cap.get("waiting"), []
    if not wt:
        return errs
    listed = {p["id"] for p in cap["proposed"]["projects"]}
    errs += [f"waiting: '{i}' is not a proposed project" for i in
             [*wt["projects"], wt["opens"]["project"], *[x["project"] for x in wt["extras"] if x.get("project")]] if i not in listed]
    for kind, top in (("price", 15), ("share", 80)):
        ids = [x["id"] for x in wt[kind]]
        if wt["start"][kind] not in ids:
            errs.append(f"waiting.start.{kind}: '{wt['start'][kind]}' is not one of {', '.join(ids)}")
        for x in wt[kind]:
            w = f"waiting.{kind}.{x['id']}"
            if not 0 <= x["pct"] <= top or not x.get("label") or not x.get("note"):
                errs.append(f"{w}: needs a label, a note and a percent up to {top}")
            if x["pct"] and ("cite" in x) == ("href" in x):
                errs.append(f"{w}: needs a cite or an href, not both")
            if "cite" in x:
                want = x.get("printed") or []
                printed(cite(x["cite"], w), [want] if isinstance(want, str) else want, w)
    printed(cite(wt["base"]["cite"], "waiting.base"), [f"{wt['base']['pct']:g}%"], "waiting.base")
    for x in wt["extras"]:
        w = f"waiting.extras.{x['id']}"
        parts = [x[k] for k in ("total", "roof") if x.get(k)]
        printed(cite(x.get("cite"), w), [_fig(v) for v in parts], w)
        if parts and x["total"] - x["roof"] != x["amount"]:
            errs.append(f"{w}: total less the roof is not {x['amount']:,}")
    if len(wt["counted"]["years"]) != len(wt["counted"]["values"]):
        errs.append("waiting.counted: years and values don't match")
    return errs


def loan_names() -> list[str]:
    """Every loan in the town's budget detail (web/content/money/money.json), which /borrowing groups by category."""
    f = ROOT / "web" / "content" / "money" / "money.json"
    return [p["name"] for p in json.loads(f.read_text())["debt"]["projects"]] if f.exists() else []


def check_categories(cap: dict[str, Any], loans: list[str]) -> list[str]:
    """Every listed project has a category and every loan falls in exactly one, so no payment is grouped by guesswork."""
    cats = cap.get("categories") or []
    ids = [c.get("id") for c in cats]
    errs = [f"categories: {i} is listed twice" for i in sorted({i for i in ids if ids.count(i) > 1})]
    errs += [f"categories.{c.get('id')}: needs a label and an icon" for c in cats if not c.get("label") or not c.get("icon")]
    for p in (cap.get("proposed") or {}).get("projects") or []:
        if p.get("category") not in ids:
            errs.append(f"proposed.{p['id']}: category must be one of {', '.join(ids)}")
    for name in loans:
        hits = [c["id"] for c in cats if any(re.search(x, name) for x in c.get("loans") or [])]
        if len(hits) != 1:
            errs.append(f"categories: loan '{name}' matches {', '.join(hits) or 'none'}; it needs exactly one")
    return errs


KINDS = ("rebuild", "resurface", "seal", "crack")


def _check_roads(cap: dict[str, Any], cite: Any, printed: Any) -> list[str]:
    """The road program: the slide's payments by phase, DPW's list of roads and the contracts, each against its page."""
    errs: list[str] = []
    dp, rd = cap.get("debt_plan"), cap.get("roads")
    if dp:
        c = cite(dp.get("cite"), "debt_plan")
        cite(dp["approved_unbonded"]["since"]["cite"], "debt_plan.approved_unbonded.since")
        rows = {"bonded": dp["bonded"], "approved_unbonded": dp["approved_unbonded"]["values"], "atm_2026": dp["atm_2026"]["values"]}
        for i, t in enumerate(dp["other_total"]):
            if abs(sum(v[i] for v in rows.values() if i < len(v)) - t) > 2:
                errs.append(f"debt_plan: rows don't add to other_total in FY{dp['years'][i]}")
        for name, vals in (("other_total", dp["other_total"]), *rows.items()):
            if len(vals) != len(dp["years"]):
                errs.append(f"debt_plan.{name}: {len(vals)} values for {len(dp['years'])} years")
            printed(c, [_fig(v) for v in vals], f"debt_plan.{name}")
    if not rd:
        return errs
    if not dp:
        return ["roads: needs debt_plan for its years"]
    n = len(dp["years"])
    printed(cite(rd["authorized"]["cite"], "roads.authorized"), [_fig(rd["authorized"]["sidewalks"])], "roads.authorized")
    cite(rd["peak_said"]["cite"], "roads.peak_said")
    pay = rd["payments"]
    c = cite(pay["cite"], "roads.payments")
    rows = [*pay["phases"], pay["sidewalks"]]
    for i, r in enumerate(rows):
        if len(r["values"]) != n:
            errs.append(f"roads.payments[{i}]: {len(r['values'])} values for {n} years")
        printed(c, [_fig(r["amount"]), *[_fig(v) for v in r["values"] if v]], f"roads.payments[{i}]")
    printed(c, [_fig(v) for v in pay["total"]], "roads.payments.total")
    for i, t in enumerate(pay["total"]):
        s = sum(r["values"][i] for r in rows if i < len(r["values"]))
        if abs(s - t) > 2:
            errs.append(f"roads.payments: phases add to {s:,} in FY{dp['years'][i]}, total says {t:,}")
    if sum(r["amount"] for r in pay["phases"]) != rd["authorized"]["roads"]:
        errs.append("roads.payments: phases don't add to the amount authorized for roads")
    hh = rd["household"]
    printed(cite(hh["cite"], "roads.household"), [_fig(hh["value"]), *[f"{v:.2f}" for v in hh["values"]]], "roads.household")
    for k in ("paving", "sidewalks"):
        cite(rd["status"][k]["cite"], f"roads.status.{k}")
    plan = rd["plan"]
    c = cite(plan["cite"], "roads.plan")
    for y in plan["years"]:
        w = f"roads.plan.{y['year']}"
        printed(c, [_fig(y["cost"]), *[_fig(v) for v in y["costs"].values()], *[r for k in KINDS for r in y[k]]], w)
        if abs(sum(y["costs"].values()) - y["cost"]) > 2:
            errs.append(f"{w}: kinds of work don't add to the year's cost")
    return errs


def _respell(cap: dict[str, Any]) -> None:
    """The road list is checked as printed, then shown with its typing slips fixed."""
    plan = (cap.get("roads") or {}).get("plan") or {}
    for y in plan.get("years", []):
        for k in KINDS:
            for a, b in (plan.get("respell") or {}).items():
                y[k] = [re.sub(r"\s+", " ", r.replace(a, b)).replace("( ", "(") for r in y[k]]
    plan.pop("respell", None)


SHEET = ("project_id", "project", "category", "bond_year", "amount", "term_years", "paid_by", "note")


def sheet_rows(raw: dict[str, Any]) -> list[dict[str, str]]:
    """The listed projects as a spreadsheet, the form a new capital plan should come back in (docs/capital-plan-intake.md)."""
    return [{"project_id": p["id"], "project": p["name"], "category": p["category"], "bond_year": str(p["fy"]),
             "amount": str(int(p["amount"])), "term_years": str(p["term"]), "paid_by": p["pays"], "note": ""}
            for p in raw["capital"]["proposed"]["projects"]]


def compare_sheet(raw: dict[str, Any], rows: list[dict[str, str]]) -> list[str]:
    """What a returned sheet changes against what the site lists, one line each. It changes nothing: a person edits the yaml."""
    have = {r["project_id"]: r for r in sheet_rows(raw)}
    cats = {c["id"] for c in raw["capital"].get("categories") or []}

    def clean(k: str, v: str) -> str:
        v = (v or "").strip()
        if k in ("bond_year", "amount", "term_years"):
            v = re.sub(r"[$,\s]|^FY", "", v, flags=re.I)
        return v

    out, seen = [], set()
    for i, row in enumerate(rows, 2):
        r = {k: clean(k, row.get(k, "")) for k in SHEET}
        pid = r["project_id"]
        if not any(r.values()):
            continue
        if pid and pid in seen:
            out.append(f"ROW {i}: project_id '{pid}' is used twice")
        if r["category"] and r["category"] not in cats:
            out.append(f"ROW {i}: '{r['category']}' is not a category ({', '.join(sorted(cats))})")
        if pid not in have:
            out.append(f"NEW row {i}: {r['project']} (FY{r['bond_year']}, {r['amount']}, category {r['category'] or 'missing'})")
        else:
            seen.add(pid)
            out += [f"CHANGED {pid}: {k} {have[pid][k]} -> {r[k]}" for k in SHEET[1:-1] if r[k] and r[k] != have[pid][k]]
    out += [f"DROPPED {pid}: {have[pid]['project']} is not on the sheet" for pid in have if pid not in seen]
    return out


def link(c: dict) -> str:
    if "doc" in c:
        return f"/documents/{c['doc']}?page={c['page']}"
    i = c.get("item")
    return f"/meetings/{c['meeting']}" + (f"?item={i}#item-{i}" if isinstance(i, int) else "")


def build(raw: dict[str, Any]) -> dict[str, Any]:
    """The same data with every cite turned into {href, ...cite} so the page needn't know the link shapes."""
    def walk(x: Any) -> Any:
        if isinstance(x, dict):
            out = {k: walk(v) for k, v in x.items()}
            for k in ("cite", "note_cite", "rate_cite"):
                if isinstance(x.get(k), dict):
                    out[k] = {**x[k], "href": link(x[k])}
            if "rate" in x and "when" in x or set(x) == {"cite"}:      # rates: one link per row, whether ours or outside
                out.setdefault("href", link(x["cite"]) if "cite" in x else None)
            return out
        if isinstance(x, list):
            return [walk(v) for v in x]
        return x
    out = walk(raw)
    _respell(out.get("capital") or {})
    out["as_of"] = str(raw.get("as_of"))
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--out", default=str(ROOT / "web" / "content" / "money"))
    ap.add_argument("--check", action="store_true", help="validate only (figures checked against pages when DATABASE_URL is set)")
    ap.add_argument("--sheet", metavar="CSV", help="write the listed projects as a spreadsheet to hand to the capital committee")
    ap.add_argument("--compare", metavar="CSV", help="report what a returned spreadsheet adds, changes and drops")
    a = ap.parse_args()
    raw = yaml.safe_load((ROOT / "towns" / a.town / "money_plan.yaml").read_text())
    if a.sheet:
        with open(a.sheet, "w", newline="") as f:
            w = csv.DictWriter(f, SHEET)
            w.writeheader()
            w.writerows(sheet_rows(raw))
        print("wrote", a.sheet)
        return 0
    if a.compare:
        with open(a.compare, newline="", encoding="utf-8-sig") as f:
            found = compare_sheet(raw, list(csv.DictReader(f)))
        print("\n".join(found) if found else "No changes")
        return 0
    pages = Pages()
    errs = check(raw, pages)
    for e in errs:
        print("ERROR", e)
    if pages.conn is None:
        print("note: DATABASE_URL not set, so figures were not checked against their pages")
    if errs:
        return 1
    if not a.check:
        dest = Path(a.out)
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "plan.json").write_text(json.dumps(build(raw), indent=1, ensure_ascii=False) + "\n")
        print("wrote", dest / "plan.json")
    else:
        print("OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
