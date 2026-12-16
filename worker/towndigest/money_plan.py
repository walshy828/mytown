"""Build the Money page's capital, debt and accounts data: towns/<slug>/money_plan.yaml -> web/content/money/plan.json.

Hand-kept from the Capital Improvement and Planning Committee's presentations (spend trend, debt outlook, ten-year bond
plan) and the draft financial reserves policy, plus the latest figures said at meetings. One cite per block:
{doc, page} or {meeting, item}. The FY28 request list itself lives in the capital ledger (capital_requests), not here.

--check (needs DATABASE_URL) also confirms every figure is printed on the page it cites: each dollar amount as
1,234,567, each bond-plan project string and each policy target as printed (spacing ignored). Meeting cites must name a
summary item that exists.

Run:  python -m towndigest.money_plan [--town southborough-ma] [--out ../web/content/money] [--check]
"""
from __future__ import annotations

import argparse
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

    bp = cap.get("bond_plan") or {}
    c = cite(bp.get("cite"), "bond_plan")
    if bp.get("note_cite"):
        cite(bp["note_cite"], "bond_plan.note_cite")
    printed(c, [_fig(bp.get("total") or 0)], "bond_plan.total")
    for y in bp.get("years") or []:
        printed(c, [_fig(y["amount"]), *y["projects"]], f"bond_plan.FY{y['fy']}")
    if bp and sum(y["amount"] for y in bp["years"]) != bp["total"]:
        errs.append("bond_plan: years don't add to total")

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
            for k in ("cite", "note_cite"):
                if isinstance(x.get(k), dict):
                    out[k] = {**x[k], "href": link(x[k])}
            return out
        if isinstance(x, list):
            return [walk(v) for v in x]
        return x
    out = walk(raw)
    out["as_of"] = str(raw.get("as_of"))
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--out", default=str(ROOT / "web" / "content" / "money"))
    ap.add_argument("--check", action="store_true", help="validate only (figures checked against pages when DATABASE_URL is set)")
    a = ap.parse_args()
    raw = yaml.safe_load((ROOT / "towns" / a.town / "money_plan.yaml").read_text())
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
