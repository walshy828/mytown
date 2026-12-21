"""Police logs: parse the department's published daily logs (PDF text), by rules, no AI.

Privacy: arrest entries print the person's name, home address and charges. Only the count of people and a charge
group are kept; names, home addresses and the log's location codes ("[SOH 4546]") are never stored.

`python -m towndigest.police --streets` rebuilds web/content/police/streets.json (town boundary and street lines from
OpenStreetMap, one Overpass request) used by the map on /police.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path

PARSER_VERSION = 2

# key -> label; the web keeps its own grouping (web/src/lib/police-shared.ts).
CATEGORIES = ("traffic_stop", "radar", "crash", "disabled_vehicle", "traffic_complaint", "road_hazard", "parking",
              "alarm", "hangup_911", "suspicious", "disturbance", "crime", "welfare", "animal", "community",
              "soliciting", "assist", "paperwork", "other")

# First match wins, on the upper-cased reason.
_CATEGORY_RULES: list[tuple[str, str]] = [
    (r"^MOTOR VEHICLE STOP", "traffic_stop"),
    (r"^RADAR", "radar"),
    (r"^(MVA|MOTOR VEHICLE ACCIDENT)", "crash"),
    (r"^(DISABLED MV|ABANDONED MV)", "disabled_vehicle"),
    (r"^(ERRATIC|TRAFFIC COMPLAINT)", "traffic_complaint"),
    (r"^(ROAD|TREE|TRAFFIC LIGHTS|TRAFFIC CONTROL)", "road_hazard"),
    (r"^(PARKING|TRESPASS TOW)", "parking"),
    (r"ALARM", "alarm"),
    (r"^(9-?1-?1|OPEN LINE)", "hangup_911"),
    (r"^SUS(PICI|PISCI)", "suspicious"),
    (r"^(DISTURBANCE|NOISE|NEIGHBOR)", "disturbance"),
    (r"(LARCENY|FRAUD|FORGERY|BURGLARY|VANDALISM|ASSAULT|DRUG|THREAT|HARASS|BREAK|STOLEN|ROBBERY|TRESPASS|ILLEGAL DUMP|^ARREST)", "crime"),
    (r"(WELL ?BEING|MISSING|MEDICAL|MENTAL|SECTION)", "welfare"),
    (r"^ANIMAL", "animal"),
    (r"^COMMUNITY", "community"),
    (r"SOLICIT", "soliciting"),
    (r"^(ASSIST|MUTUAL|ESCORT)", "assist"),
    (r"^SERVE", "paperwork"),
]

# Printed action -> outcome key. Matched at the end of the line, longest first: some sit one space after the reason.
ACTIONS = {
    "Citation/Warning Issued": "citation_warning",
    "Citation / Verbal": "verbal",
    "Services Rendered": "services",
    "No Action Required": "no_action",
    "*Report Taken": "report",
    "Criminal Application": "criminal_application",
    "*Arrest(s) Made": "arrest",
    "False Alarm BILLABLE": "false_alarm",
    "FALSE ALARM NOT BILLABLE": "false_alarm",
    "Unfounded": "unfounded",
    "Could Not Locate": "not_located",
    "Building Checked/Secured": "building_checked",
    "Removed Hazard": "hazard_removed",
    "Vehicle Towed": "towed",
    "Taken/Referred to Other Agency": "referred",
    "Transported to Hospital": "hospital",
}

CHARGE_GROUPS = ("impaired", "warrant", "paperwork_mv", "driving", "drugs", "violence", "property", "other")
_CHARGE_RULES: list[tuple[str, str]] = [
    (r"\bOUI\b|OPEN CONTAINER", "impaired"),
    (r"WARRANT|FUGITIVE", "warrant"),
    (r"A&B|ASSAULT|STRANGULATION|ABUSE|THREAT|WEAPON|AMMUNITION|FIREARM|DISORDERLY|RESIST", "violence"),
    (r"LARCENY|SHOPLIFT|FORGERY|FRAUD|UTTER|B&E|BURGLARY|VANDAL|DESTRUCTION|RECEIVE STOLEN|TRESPASS(?! WITH MOTOR)", "property"),
    (r"DRUG", "drugs"),
    (r"LICENSE|UNLICENSED|REGISTRATION|UNREGISTERED|UNINSURED|INSURANCE|INSPECTION|STICKER|NUMBER PLATE|NAME/ADDRESS", "paperwork_mv"),
    (r"NEGLIGENT|SPEED|LANES|STOP|YIELD|LIGHTS|SEAT ?BELT|ELECTRONIC|LEAVE SCENE|WINDOW|HEADLIGHT|SAFETY|RECKLESS|PASSING|TURN", "driving"),
]

_DAY = re.compile(r"For Date:\s*(\d\d/\d\d/\d{4})")
_ENTRY = re.compile(r"^\s*(\d\d-\d+)\s+(\d{4})\s+(\S.*?)\s*$")
_LOCATED = re.compile(r"[\s_]*\*?Located\*?$")


def categorize(reason: str) -> str:
    r = reason.upper()
    return next((c for pat, c in _CATEGORY_RULES if re.search(pat, r)), "other")


def charge_group(charge: str) -> str:
    c = charge.upper()
    return next((g for pat, g in _CHARGE_RULES if re.search(pat, c)), "other")


def split_action(rest: str) -> tuple[str, str]:
    """(reason, outcome key) from the text after the time."""
    text = _LOCATED.sub("", rest.strip()).strip()
    for printed in sorted(ACTIONS, key=len, reverse=True):
        if text.endswith(printed):
            return text[: -len(printed)].strip(), ACTIONS[printed]
    parts = re.split(r"\s{2,}", text)
    return parts[0].strip(), "other" if len(parts) > 1 else "none"


def parse_location(text: str) -> tuple[str | None, str | None]:
    """(street, cross street). Location codes like [SOH 4546] are dropped, as is anything in parentheses."""
    t = re.sub(r"\[[^\]]*\]", " ", text)
    t = re.sub(r"\([^)]*\)", " ", t)
    parts = [re.sub(r"\s+", " ", p).strip(" ,.") for p in t.split("+")]
    parts = [street_key(p) for p in parts if p]
    if not parts:
        return None, None
    cross = parts[1] if len(parts) > 1 and parts[1] != parts[0] else None
    return parts[0], cross


@dataclass
class Call:
    call_number: str
    occurred_at: datetime
    reason: str
    category: str
    outcome: str
    page: int
    street: str | None = None
    cross_street: str | None = None
    arrests: int = 0
    charges: list[str] = field(default_factory=list)


def parse_log(text: str) -> tuple[list[Call], int]:
    """Calls in a log's text (`pdftotext -layout`, pages split by form feeds) and how many call-like lines failed."""
    calls: list[Call] = []
    unmatched = 0
    day: date | None = None
    cur: Call | None = None
    pending: str | None = None  # a charge being read; some wrap onto a second line
    in_charges = False

    def flush() -> None:
        nonlocal pending
        if pending and cur is not None:
            cur.charges.append(charge_group(pending))
        pending = None

    for page, body in enumerate(text.split("\f"), start=1):
        for line in body.split("\n"):
            s = line.strip()
            if not s:
                continue
            if m := _DAY.search(s):
                flush()
                in_charges, cur = False, None
                day = datetime.strptime(m[1], "%m/%d/%Y").date()
                continue
            if m := _ENTRY.match(line):
                flush()
                in_charges = False
                hh, mm = int(m[2][:2]), int(m[2][2:])
                if day is None or hh > 23 or mm > 59:
                    unmatched += 1
                    cur = None
                    continue
                reason, outcome = split_action(m[3])
                cur = Call(m[1], datetime(day.year, day.month, day.day, hh, mm), reason, categorize(reason), outcome, page)
                calls.append(cur)
                continue
            if re.match(r"^\d\d-\d+\b", s):
                unmatched += 1
                continue
            if cur is None:
                continue
            label = re.match(r"^(Location/Address|Vicinity of|Location|Arrest|Address|Charges|Refer To Arrest|P/C)\s*:\s*(.*)$", s)
            if label:
                flush()
                in_charges = False
                name, value = label[1], label[2]
                if name in ("Location/Address", "Vicinity of", "Location") and cur.street is None:
                    cur.street, cur.cross_street = parse_location(value)
                elif name == "Arrest":
                    cur.arrests += 1
                elif name == "Charges":
                    in_charges, pending = True, value or None
                continue
            if in_charges:
                if pending and pending.count("(") > pending.count(")"):
                    pending += " " + s
                else:
                    flush()
                    pending = s
    flush()
    return calls, unmatched


# ---------- street map (OpenStreetMap) ----------

# Public Overpass servers, tried in order: they are often busy.
OVERPASS = ("https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
            "https://overpass.private.coffee/api/interpreter")
STREETS_OUT = Path(__file__).resolve().parents[2] / "web" / "content" / "police" / "streets.json"
_SUFFIX = {"ROAD": "RD", "STREET": "ST", "AVENUE": "AVE", "DRIVE": "DR", "LANE": "LN", "CIRCLE": "CIR", "COURT": "CT",
           "PLACE": "PL", "BOULEVARD": "BLVD", "TERRACE": "TER", "PARKWAY": "PKWY", "HIGHWAY": "HWY"}


_ALIASES = {"ROCKPOINT RD": "ROCK POINT RD"}


def street_key(name: str) -> str:
    """One spelling for a street, so the log's "TURNPIKE RD" matches the map's "Turnpike Road"."""
    words = re.sub(r"[^A-Z0-9 ]", "", name.upper()).split()
    words = [_SUFFIX.get(w, w) if i else {"MOUNT": "MT"}.get(w, w) for i, w in enumerate(words)]
    key = " ".join(words)
    return _ALIASES.get(key, key)


def build_streets(elements: list[dict]) -> dict:
    """{streets: {key: {name, lines: [[[lon, lat], ...]]}}, boundary: [...]} from an Overpass `out geom` reply."""
    streets: dict[str, dict] = {}
    boundary: list[list[list[float]]] = []
    for e in elements:
        if e.get("type") == "relation":
            boundary += [[[round(p["lon"], 5), round(p["lat"], 5)] for p in m["geometry"]]
                         for m in e.get("members", []) if m.get("role") == "outer" and m.get("geometry")]
            continue
        name = (e.get("tags") or {}).get("name")
        if e.get("type") != "way" or not name or not e.get("geometry"):
            continue
        line = [[round(p["lon"], 5), round(p["lat"], 5)] for p in e["geometry"]]
        streets.setdefault(street_key(name), {"name": name, "lines": []})["lines"].append(line)
    return {"source": "© OpenStreetMap contributors", "fetched": date.today().isoformat(),
            "streets": dict(sorted(streets.items())), "boundary": boundary}


def fetch_streets(town_name: str = "Southborough", out: Path = STREETS_OUT) -> dict:
    import httpx

    query = f"""[out:json][timeout:90];
area["name"="Massachusetts"]["admin_level"="4"]->.s;
rel(area.s)["name"="{town_name}"]["boundary"="administrative"]->.t;
.t map_to_area->.a;
(way(area.a)["highway"]["name"]; .t;);
out geom;"""
    for url in OVERPASS:
        try:
            r = httpx.post(url, data={"data": query}, headers={"User-Agent": "TownDashboard/0.1 (street map build)"}, timeout=150)
            r.raise_for_status()
            break
        except httpx.HTTPError as e:
            last = e
    else:
        raise RuntimeError(f"no Overpass server answered: {last}")
    data = build_streets(r.json()["elements"])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, separators=(",", ":")))
    return data


if __name__ == "__main__":
    import sys

    if "--streets" not in sys.argv:
        raise SystemExit("usage: python -m towndigest.police --streets")
    d = fetch_streets()
    print(f"{len(d['streets'])} streets, {len(d['boundary'])} boundary lines -> {STREETS_OUT}")
