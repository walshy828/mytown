"""Where the development projects are: towns/<slug>/project_places.yaml -> web/content/development/places.json.

Asks MassGIS once for the outline of each project's lot (the same service as `towndigest.assets --map`), so the page itself
never does. A project with no lot on record sits at a street corner, marked approximate; one not listed is off the map.

    cd worker && .venv/bin/python -m towndigest.project_places     (--check validates the file, no network)
"""

from __future__ import annotations

import argparse
import json
import re
from datetime import date
from pathlib import Path
from typing import Any

import yaml

from towndigest.assets import PARCELS_URL

ROOT = Path(__file__).resolve().parents[2]
PARCEL_ID = re.compile(r"^\d{3}/\d{3}\.\d-\d{4}-\d{4}\.[0-9A-Z]$")


def check(raw: dict[str, Any]) -> list[str]:
    errors, seen = [], set()
    for p in raw.get("places") or []:
        t = p.get("topic") or "?"
        if t in seen:
            errors.append(f"{t}: listed twice")
        seen.add(t)
        if bool(p.get("parcel")) == bool(p.get("corner")):
            errors.append(f"{t}: give a parcel or a corner, not both or neither")
        errors += [f"{t}: parcel {x!r} is not a MassGIS lot number" for x in p.get("parcel") or [] if not PARCEL_ID.match(x)]
        if p.get("corner") and len(p["corner"]) != 2:
            errors.append(f"{t}: a corner is two streets")
        s = p.get("source") or {}
        if not (s.get("assessor") or (s.get("doc") and s.get("page") and s.get("says"))):
            errors.append(f"{t}: say where the lot is printed (doc, page, says) or what the assessor lists")
    return errors


def corner(streets: dict[str, Any], a: str, b: str) -> list[float] | None:
    """Where two streets meet: the closest pair of their points, if they come within about 60 m."""
    pts = [[p for s in streets.values() if s["name"] == n for line in s["lines"] for p in line] for n in (a, b)]
    pairs = [((p[0] - q[0]) ** 2 * 0.55 + (p[1] - q[1]) ** 2, p) for p in pts[0] for q in pts[1]]
    best = min(pairs, default=None)
    return best[1] if best and best[0] < 0.00055 ** 2 else None


def fetch(ids: list[str]) -> list[dict[str, Any]]:
    import httpx

    r = httpx.post(PARCELS_URL, timeout=90, headers={"User-Agent": "TownDashboard/0.1 (parcel map build)"}, data={
        "where": "MAP_PAR_ID IN ({})".format(",".join(f"'{i}'" for i in ids)), "outFields": "MAP_PAR_ID,SITE_ADDR,LOT_SIZE",
        "returnGeometry": "true", "outSR": 4326, "geometryPrecision": 5, "maxAllowableOffset": 0.00005, "f": "json"})
    r.raise_for_status()
    d = r.json()
    if d.get("error"):
        raise RuntimeError(f"MassGIS: {d['error']}")
    return d["features"]


def build(raw: dict[str, Any], features: list[dict[str, Any]], streets: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    out, errors = {}, []
    for p in raw["places"]:
        if p.get("corner"):
            at = corner(streets, *p["corner"])
            if at:
                out[p["topic"]] = {"rings": [], "at": at, "acres": None, "near": " and ".join(p["corner"])}
            else:
                errors.append(f"{p['topic']}: {' and '.join(p['corner'])} don't meet on the street map")
            continue
        rows = [f for f in features if f["attributes"]["MAP_PAR_ID"] in p["parcel"]
                and p.get("address") in (None, f["attributes"]["SITE_ADDR"])]
        missing = set(p["parcel"]) - {f["attributes"]["MAP_PAR_ID"] for f in rows}
        if missing:
            errors.append(f"{p['topic']}: MassGIS has no lot {', '.join(sorted(missing))}")
        if rows:
            out[p["topic"]] = {"rings": [r for f in rows for r in f["geometry"]["rings"]], "at": None, "near": None,
                               "acres": round(sum(f["attributes"].get("LOT_SIZE") or 0 for f in rows), 2) or None}
    return {"source": "MassGIS property tax parcels", "fetched": date.today().isoformat(), "places": out}, errors


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--check", action="store_true", help="validate the file only")
    args = ap.parse_args()
    raw = yaml.safe_load((ROOT / "towns" / args.town / "project_places.yaml").read_text())
    errors = check(raw)
    if not errors and not args.check:
        streets = json.loads((ROOT / "web/content/police/streets.json").read_text())["streets"]
        out, errors = build(raw, fetch([i for p in raw["places"] for i in p.get("parcel") or []]), streets)
        if not errors:
            dest = ROOT / "web/content/development/places.json"
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(json.dumps(out, separators=(",", ":")) + "\n")
            print(f"wrote {dest}: {len(out['places'])} projects")
    for e in errors:
        print("ERROR", e)
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
