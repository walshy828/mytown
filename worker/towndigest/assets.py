"""Build the /assets page data: towns/<slug>/assets.yaml -> web/content/assets/assets.json.

Town-owned vehicles, equipment, buildings and land, by department, one cited entry each (design: docs/assets-design.md).
This step checks the file and works out the gaps the page shows as placeholders:

* every asset, building fact and `known` line has exactly one `cite`: {url, label} | {doc, page} | {meeting};
* kinds, fill steps, land `section`s and years are from the known sets; `sqft` is a whole number, `acres` a positive number (`address` is
  free text); names are unique inside a department; a department may carry its own cited `facts` (upkeep and money across its land);
* each department's `expects` kinds with no assets become a gap (full placeholder); `gaps` entries add what is
  already known and how to fill it; assets missing a year or a `what` are counted as "details needed" (land with a `section`
  needs a `what` and, except trails, `acres`; the year the town got it is optional).

Run:  python -m towndigest.assets --town southborough-ma --out ../web/content/assets     (no database needed)
      add --check to validate without writing.
"""
from __future__ import annotations

import argparse
import json
from datetime import date
from pathlib import Path
from typing import Any

import yaml

KINDS = ("vehicle", "equipment", "building", "land")
FILL = ("records_request", "department_page", "capital_plan", "assessor_gis", "audit_ledger", "ask_department")
SECTIONS = ("parks", "fields", "school", "conservation", "open", "trails")
THIS_YEAR = date.today().year


def cite_link(c: dict[str, Any]) -> dict[str, str]:
    """{href, label} for a cite; internal links stay relative so the site serves them."""
    if "url" in c:
        return {"href": c["url"], "label": c.get("label") or "Source"}
    if "doc" in c:
        return {"href": f"/documents/{c['doc']}?page={c['page']}", "label": f"Document {c['doc']}, page {c['page']}"}
    return {"href": f"/meetings/{c['meeting']}", "label": f"Meeting {c['meeting']}"}


def check_cite(c: Any, where: str, errors: list[str]) -> bool:
    if not isinstance(c, dict):
        errors.append(f"{where}: missing cite")
        return False
    keys = [k for k in ("url", "doc", "meeting") if k in c]
    if len(keys) != 1:
        errors.append(f"{where}: cite needs exactly one of url, doc, meeting")
        return False
    if "doc" in c and not isinstance(c.get("page"), int):
        errors.append(f"{where}: doc cite needs an integer page")
        return False
    if "meeting" in c and not isinstance(c["meeting"], int):
        errors.append(f"{where}: meeting cite needs an integer id")
        return False
    return True


def build_facts(raw_facts: Any, where: str, errors: list[str]) -> list[dict[str, Any]]:
    facts = []
    for i, fact in enumerate(raw_facts or []):
        if not fact.get("text") or not fact.get("group"):
            errors.append(f"{where}/facts[{i}]: group and text are required")
        elif check_cite(fact.get("cite"), f"{where}/facts[{i}]", errors):
            facts.append({"group": fact["group"], "text": fact["text"], "cite": cite_link(fact["cite"])})
    return facts


def build(raw: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    if isinstance(raw.get("ledger"), dict):
        check_cite(raw["ledger"].get("cite"), "ledger", errors)
        raw["ledger"]["cite"] = cite_link(raw["ledger"]["cite"]) if not errors else raw["ledger"]["cite"]
    depts, seen_ids = [], set()
    for d in raw.get("departments", []):
        did = d.get("id", "?")
        if did in seen_ids:
            errors.append(f"{did}: duplicate department id")
        seen_ids.add(did)
        expects = d.get("expects", [])
        for k in expects:
            if k not in KINDS:
                errors.append(f"{did}: unknown expected kind {k!r}")
        names: set[tuple[str, str]] = set()
        assets = []
        for a in d.get("assets") or []:
            where = f"{did}/{a.get('name', '?')}"
            if a.get("kind") not in KINDS:
                errors.append(f"{where}: kind must be one of {KINDS}")
            if not a.get("name"):
                errors.append(f"{where}: name is required")
            key = (a.get("kind", ""), str(a.get("name", "")))
            if key in names:
                errors.append(f"{where}: duplicate name")
            names.add(key)
            y = a.get("year")
            if y is not None and not (isinstance(y, int) and 1800 <= y <= THIS_YEAR + 1):
                errors.append(f"{where}: year {y!r} is not a plausible year")
            sq = a.get("sqft")
            if sq is not None and not (isinstance(sq, int) and sq > 0):
                errors.append(f"{where}: sqft must be a positive whole number")
            acres = a.get("acres")
            if acres is not None and not (isinstance(acres, (int, float)) and not isinstance(acres, bool) and acres > 0):
                errors.append(f"{where}: acres must be a positive number")
            section = a.get("section")
            if section is not None and (section not in SECTIONS or a.get("kind") != "land"):
                errors.append(f"{where}: section is for land and must be one of {SECTIONS}")
            if not check_cite(a.get("cite"), where, errors):
                continue
            need = ("year", "what") if not section else ("what",) if section == "trails" else ("what", "acres")
            missing = [f for f in need if not a.get(f)]
            facts = build_facts(a.get("facts"), where, errors)
            assets.append({**a, "cite": cite_link(a["cite"]), "missing": missing, **({"facts": facts} if facts else {})})
        gaps = []
        explicit = {g.get("kind"): g for g in d.get("gaps") or []}
        for k in explicit:
            if k not in KINDS:
                errors.append(f"{did}: gap kind {k!r} unknown")
        have = {a["kind"] for a in assets}
        for k in dict.fromkeys([*expects, *explicit]):
            g = explicit.get(k, {})
            for f in g.get("fill", []):
                if f not in FILL:
                    errors.append(f"{did}/{k}: unknown fill step {f!r}")
            known = []
            for i, kn in enumerate(g.get("known", [])):
                if check_cite(kn.get("cite"), f"{did}/{k}/known[{i}]", errors):
                    known.append({"text": kn["text"], "cite": cite_link(kn["cite"])})
            if k in have and not g:
                continue
            # "empty": nothing listed for this kind yet. "partial": some listed, but the gap says more is missing.
            gaps.append({"kind": k, "state": "partial" if k in have else "empty", "what": g.get("what"),
                         "known": known, "fill": g.get("fill") or ["records_request", "ask_department"]})
        depts.append({"id": did, "name": d.get("name"), "slug": d.get("slug"), "expects": expects,
                      "assets": assets, "gaps": gaps, "facts": build_facts(d.get("facts"), did, errors)})
    out = {"town": raw.get("town"), "as_of": str(raw.get("as_of")), "ledger": raw.get("ledger"), "departments": depts,
           "totals": {"assets": sum(len(d["assets"]) for d in depts),
                      "gaps": sum(len(d["gaps"]) for d in depts),
                      "details_needed": sum(1 for d in depts for a in d["assets"] if a["missing"])}}
    return out, errors


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--src", help="assets.yaml path (default towns/<town>/assets.yaml)")
    ap.add_argument("--out", default="../web/content/assets")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    src = Path(args.src or Path(__file__).resolve().parents[2] / "towns" / args.town / "assets.yaml")
    out, errors = build(yaml.safe_load(src.read_text()))
    for e in errors:
        print("ERROR", e)
    t = out["totals"]
    print(f"{t['assets']} assets, {t['gaps']} gaps, {t['details_needed']} assets with details needed")
    if errors:
        return 1
    if not args.check:
        dest = Path(args.out)
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "assets.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
        print("wrote", dest / "assets.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
