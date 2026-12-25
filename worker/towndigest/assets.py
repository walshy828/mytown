"""Build the /assets page data: towns/<slug>/assets.yaml -> web/content/assets/assets.json.

Town-owned vehicles, equipment, buildings and land, by department, one cited entry each (design: docs/assets-design.md).
This step checks the file and works out the gaps the page shows as placeholders:

* every asset, building fact and `known` line has exactly one `cite`: {url, label} | {doc, page} | {meeting};
* kinds, fill steps, land `section`s and years are from the known sets; `sqft` is a whole number, `acres` a positive number (`address` is
  free text); names are unique inside a department; a department may carry its own cited `facts` (upkeep and money across its land);
* each department's `expects` kinds with no assets become a gap (full placeholder); `gaps` entries add what is
  already known and how to fill it; assets missing a year or a `what` are counted as "details needed" (land with a `section`
  needs a `what` and, except trails, `acres`; the year the town got it is optional; buildings also need `address` and `sqft`;
  `na: [sqft]` says a field doesn't apply, as for a water tank);
* `cost` (new, off the insurance schedule) and `assessed` (the assessor's value of the building, which one of its own cited facts
  must print) are whole dollars; `owner` is for land that isn't the town's (`state`), isn't yet (`offered`) or may not be (`unconfirmed`); `page` is the site's
  own page about it; `offers` tags what a visitor finds on land (each must be in the row's own cited words) and `access: closed`
  marks land with no public access; `parcel` lists the assessor's parcel numbers, else they are read off the parcel links it cites.

Where things are: `--map` asks MassGIS once for the outline of every parcel the assessor lists under the town and writes
parcels.json next to assets.json. The page draws them, and a town parcel no asset claims shows as unexplained.

Run:  python -m towndigest.assets --town southborough-ma --out ../web/content/assets     (no database needed)
      add --check to validate without writing, --map to fetch the parcel outlines again (about 20 seconds).
"""
from __future__ import annotations

import argparse
import json
import re
from datetime import date
from pathlib import Path
from typing import Any
from urllib.parse import unquote

import yaml

KINDS = ("vehicle", "equipment", "building", "land")
FILL = ("records_request", "department_page", "capital_plan", "assessor_gis", "audit_ledger", "ask_department")
SECTIONS = ("parks", "fields", "school", "conservation", "open", "trails")
OWNERS = ("state", "offered", "unconfirmed")
THIS_YEAR = date.today().year
#: What a visitor finds on a piece of land -> the words its own cited text must use for it. A planned thing doesn't count: that is
#: the editor's to judge; the pattern only catches a tag nothing on the row supports.
OFFERS = {
    "playground": r"playground|tot lot", "diamond": r"diamond|ball fields?\b", "field": r"soccer|\bfields?\b", "tennis": r"tennis",
    "pickleball": r"pickleball", "basketball": r"basketball", "track": r"\btrack\b", "golf": r"golf", "picnic": r"picnic|pavilion",
    "walk": r"\btrails?\b|walking path", "gardens": r"community gardens?", "dogs": r"dogs are allowed", "lights": r"\blight(s|ed)\b",
}

PARCELS_URL = ("https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/"
               "FeatureServer/0/query")
#: town -> (assessor's town number, a box around it: west, south, east, north). The box keeps the query off the whole state.
PARCEL_AREA = {"southborough-ma": ("277", "SOUTHBORO", "-71.59,42.26,-71.48,42.34")}
#: Names the assessor uses for the town itself, not the open land foundation, housing authority or schools named after it.
TOWN_OWNER = re.compile(r"^(SOUTHBORO(UGH)?,?\s+TOWN\s+(OF|INHABITANTS)|TOWN OF SOUTHBORO(UGH)?|SOUTHBORO(UGH)?\s+CONSERVATION COMMISSION"
                        r"|(THE )?INHABITANTS OF THE TOWN OF( SOUTHBORO(UGH)?)?$|TOWN OF$)(\b|$)")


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


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def parcels_of(a: dict[str, Any]) -> list[str]:
    """The asset's own parcel numbers: `parcel`, else the ones in the MassGIS links it and its facts cite."""
    if a.get("parcel"):
        return list(a["parcel"])
    urls = [c.get("url") or "" for c in (a.get("cite"), *(f.get("cite") for f in a.get("facts") or [])) if isinstance(c, dict)]
    return list(dict.fromkeys(m for u in urls for m in re.findall(r"MAP_PAR_ID='([^']+)'", unquote(u))))


def parcel_rows(features: list[dict[str, Any]], town_no: str) -> list[dict[str, Any]]:
    """The town's own parcels out of a MassGIS reply: number, street, acres and outline (rings of [lon, lat])."""
    out = []
    for f in features:
        a = f["attributes"]
        pid, owner = a.get("MAP_PAR_ID") or "", re.sub(r"\s+", " ", a.get("OWNER1") or "").strip()
        if pid.startswith(f"{town_no}/") and TOWN_OWNER.match(owner) and f.get("geometry", {}).get("rings"):
            out.append({"id": pid, "address": (a.get("SITE_ADDR") or "").strip().title(), "acres": round(a.get("LOT_SIZE") or 0, 2),
                        "fy": a.get("FY"), "rings": f["geometry"]["rings"]})
    return sorted(out, key=lambda p: (-p["acres"], p["id"]))


def fetch_parcels(town: str) -> dict[str, Any]:
    import httpx

    no, name, box = PARCEL_AREA[town]
    r = httpx.post(PARCELS_URL, timeout=90, headers={"User-Agent": "TownDashboard/0.1 (parcel map build)"}, data={
        "where": f"OWNER1 LIKE '%{name}%' OR OWNER1 LIKE '%TOWN OF%' OR OWNER1 LIKE '%INHABITANTS%'", "geometry": box, "geometryType": "esriGeometryEnvelope", "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects", "outFields": "MAP_PAR_ID,SITE_ADDR,OWNER1,LOT_SIZE,FY", "returnGeometry": "true",
        "outSR": 4326, "geometryPrecision": 5, "maxAllowableOffset": 0.00005, "f": "json"})
    r.raise_for_status()
    d = r.json()
    if d.get("error") or d.get("exceededTransferLimit"):
        raise RuntimeError(f"MassGIS: {d.get('error') or 'more parcels than one reply holds'}")
    return {"source": "MassGIS property tax parcels", "fetched": date.today().isoformat(), "parcels": parcel_rows(d["features"], no)}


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
            for f in ("cost", "assessed"):
                if a.get(f) is not None and not (type(a[f]) is int and a[f] > 0):
                    errors.append(f"{where}: {f} must be a positive whole number of dollars")
            if a.get("owner") is not None and (a["owner"] not in OWNERS or a.get("kind") != "land"):
                errors.append(f"{where}: owner is for land and must be one of {OWNERS}")
            page = a.get("page")
            if page is not None and not (isinstance(page, dict) and str(page.get("href", "")).startswith("/") and page.get("label")):
                errors.append(f"{where}: page needs an href on this site and a label")
            if not check_cite(a.get("cite"), where, errors):
                continue
            kind = a.get("kind")
            need = (("what",) if section == "trails" else ("what", "acres") if section else ("year", "what", "acres") if kind == "land"
                    else ("year", "what", "address", "sqft") if kind == "building" else ("year", "what"))
            missing = [f for f in need if not a.get(f) and f not in (a.get("na") or [])]
            facts = build_facts(a.get("facts"), where, errors)
            said = " ".join([a.get("name") or "", a.get("what") or "", *(f["text"] for f in facts)])
            for o in a.get("offers") or []:
                if o not in OFFERS or a.get("kind") != "land":
                    errors.append(f"{where}: offers is for land, from {tuple(OFFERS)}; got {o!r}")
                elif not re.search(OFFERS[o], said, re.I):
                    errors.append(f"{where}: offers {o}, but nothing on the row says so")
            if a.get("access") is not None and (a["access"] != "closed" or not re.search(r"no public access", said, re.I)):
                errors.append(f"{where}: access can only be `closed`, on a row that says it has no public access")
            if a.get("assessed") and not any(f"${a['assessed']:,}" in f["text"] for f in facts):
                errors.append(f"{where}: assessed ${a['assessed']:,} is not printed in any of its facts")
            parcels = parcels_of(a)
            assets.append({**{k: v for k, v in a.items() if k not in ("parcel", "na")}, "id": f"{did}-{slug(str(a.get('name', '')))}",
                           "cite": cite_link(a["cite"]), "missing": missing,
                           **({"parcels": parcels} if parcels else {}), **({"facts": facts} if facts else {})})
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
    ids = [a["id"] for d in depts for a in d["assets"]]
    errors += [f"{i}: two assets share this id" for i in {i for i in ids if ids.count(i) > 1}]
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
    ap.add_argument("--map", action="store_true", help="fetch the outlines of the town's parcels from MassGIS")
    args = ap.parse_args()
    src = Path(args.src or Path(__file__).resolve().parents[2] / "towns" / args.town / "assets.yaml")
    out, errors = build(yaml.safe_load(src.read_text()))
    map_file = Path(args.out) / "parcels.json"
    if args.map:
        shapes = fetch_parcels(args.town)
        map_file.parent.mkdir(parents=True, exist_ok=True)
        map_file.write_text(json.dumps(shapes, separators=(",", ":")) + "\n")
        print(f"wrote {map_file}: {len(shapes['parcels'])} town parcels")
    if map_file.exists():
        on_file = {p["id"] for p in json.loads(map_file.read_text())["parcels"]}
        errors += [f"{a['id']}: parcel {p} is not among the town's parcels" for d in out["departments"] for a in d["assets"]
                   for p in a.get("parcels", []) if p not in on_file]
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
