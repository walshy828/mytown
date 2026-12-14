"""Development projects: find addresses that land-use boards are hearing, and propose them as topics.

Rules only, no AI. Reads the agendas (and legal notices) of the Planning Board, Zoning Board of Appeals and
Conservation Commission, finds lines that name an address *and* a permit ("PUBLIC HEARING: 0 Southville Rd
(Apartments at Southville Road) - MBTA Communities Development - Major Site Plan Approval"), groups them by address
and queues each project that no topic covers yet in `topic_proposals` (kind new_topic, payload.project) for an editor
to create, merge or reject in Admin -> Topics. Creating one (topics.decide_proposal) gives it area `development`, a
parent where it is a 40B or MBTA Communities project, search terms for its address, and runs the evidence match.

Design: docs/blind-spots-design.md (A. Quiet but consequential, development pipeline).
"""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, datetime

from psycopg.types.json import Jsonb

from .topics import TOPIC_ID, alias_map, slugify

BOARDS_RE = r"planning board|zoning board|conservation commission"
SUFFIX = {"rd": "Road", "road": "Road", "st": "Street", "street": "Street", "dr": "Drive", "drive": "Drive",
          "ave": "Avenue", "avenue": "Avenue", "ln": "Lane", "lane": "Lane", "way": "Way", "ct": "Court",
          "court": "Court", "cir": "Circle", "circle": "Circle", "pl": "Place", "place": "Place", "hwy": "Highway",
          "highway": "Highway", "ter": "Terrace", "terrace": "Terrace", "turnpike": "Turnpike"}
ADDR = re.compile(r"\b(\d{1,4}(?:\s?[-–&]\s?\d{1,4})?[A-Z]?)\s+((?:[A-Z][a-z]+\.?\s+){1,3}?)"
                  r"(Road|Rd|Street|St|Drive|Dr|Avenue|Ave|Lane|Ln|Way|Court|Ct|Circle|Cir|Place|Pl|Highway|Hwy|"
                  r"Terrace|Ter|Turnpike(?:\s+R(?:oa)?d)?)\b\.?")
NAME = re.compile(r"^\s*[-–]?\s*\(([^)]{3,60})\)")
# (pattern, label, major?) — major permits make a project on their own; minor ones need a second board or a size
PERMITS = [
    (r"MBTA|MCOD", "MBTA Communities", True),
    (r"comprehensive permit|\b40\s?B\b", "Comprehensive permit (40B)", True),
    (r"major site plan|\bMSPA\b", "Major site plan", True),
    (r"definitive (?:subdivision|plan)|preliminary (?:subdivision|plan)|\bsubdivision\b", "Subdivision", True),
    (r"lower impact development|\bLID\b", "LID special permit", True),
    (r"special permit|\bSP\b", "Special permit", False),
    (r"\bvariance\b", "Variance", False),
    (r"notice of intent|\bNOI\b", "Notice of intent (wetlands)", False),
    (r"request for determination|\bRDA\b", "Determination of applicability", False),
    (r"\bANR\b|approval not required", "ANR plan", False),
    (r"minor site plan|site plan", "Site plan", False),
    (r"modification", "Modification", False),
]
SIZE = re.compile(r"(\d{1,4})[\s-]*(?:rental\s+|residential\s+|new\s+)?(?:unit|units|apartments?|townhouses?|townhomes?|homes|dwelling units|"
                  r"condominiums?|rental units|lots)\b", re.I)
SQFT = re.compile(r"(\d{1,3}(?:,\d{3})+|\d{4,7})[\s-]*(?:sq\.?\s?ft|square[\s-]f(?:oo|ee)t)", re.I)
DUE = re.compile(r"\((\d+)\s*Days\)\s*[-–—]+\s*(?:Extended to\s+)?([A-Z][a-z]+ \d{1,2}, \d{4})")
HEARING = re.compile(r"public hearing|hearing|continued|decision", re.I)
MIN_UNITS = 4
MAX_SOURCES = 8


def norm_address(num: str, words: str, suffix: str) -> str:
    """'0', 'Southville ', 'Rd' -> '0 Southville Road'; '40-42', 'Central ', 'St' -> '40-42 Central Street'."""
    num = re.sub(r"\s*[-–]\s*", "-", num.strip())
    suf = suffix.split()[0].rstrip(".").lower()
    full = SUFFIX.get(suf, suffix.title())
    if suf == "turnpike":
        full = "Turnpike Road"
    return f"{num} {' '.join(w.rstrip('.') for w in words.split())} {full}".strip()


def address_variants(addr: str) -> list[str]:
    """Spellings to search for: '0 Southville Road' -> also '0 Southville Rd'."""
    short = {v: k for k, v in SUFFIX.items() if len(k) <= 3}
    out = [addr]
    for full, abbr in short.items():
        if addr.endswith(" " + full):
            out.append(addr[: -len(full)] + abbr.title())
    return out


def scan_text(text: str) -> list[dict]:
    """Project lines in one document: address, permits, name, size and decision due date."""
    lines = (text or "").splitlines()
    out = []
    for i, line in enumerate(lines):
        for m in ADDR.finditer(line):
            ctx = " ".join(x.strip() for x in lines[i: i + 3])   # agenda items wrap onto the next lines
            here = ctx[ctx.find(m.group(0)):] if m.group(0) in ctx else ctx
            nxt = ADDR.search(here, len(m.group(0)))   # stop at the next address: that's the next item
            if nxt and not re.match(r"\s*(?:&|and|/)\s*$", here[len(m.group(0)):nxt.start()]):
                here = here[:nxt.start()]
            # the permit may come first on the line ("Notice of Intent – 250 Turnpike Road"): look back to the
            # previous address on the line, if any
            prev = [p for p in ADDR.finditer(line[:m.start()])]
            before = line[prev[-1].end() if prev else 0: m.start()][-80:]
            permits = [(label, major) for pat, label, major in PERMITS if re.search(pat, before + " " + here[:260], re.I)]
            if not permits:
                continue
            # "Special Permit" is matched by the bare SP pattern too; keep one of each label
            seen, uniq = set(), []
            for p in permits:
                if p[0] not in seen and not (p[0] == "Site plan" and "Major site plan" in seen):
                    seen.add(p[0])
                    uniq.append(p)
            name = NAME.match(line[m.end():])
            size = SIZE.search(here[:260])
            sqft = SQFT.search(here[:260])
            due = DUE.search(here[:200])
            out.append({
                "address": norm_address(m.group(1), m.group(2), m.group(3)),
                "permits": [p[0] for p in uniq], "major": any(p[1] for p in uniq),
                "name": name.group(1).strip() if name and name.group(1)[:1].isupper() and not re.search(r"\d+\s*days|^map\b|\blots?\b|parcel", name.group(1), re.I) else None,
                "units": int(size.group(1)) if size else None,
                "sqft": int(sqft.group(1).replace(",", "")) if sqft else None,
                "due": _date(due.group(2)) if due else None,
                "line": re.sub(r"\s+", " ", ctx)[:240],
            })
    return out


def _date(s: str) -> str | None:
    try:
        return datetime.strptime(s, "%B %d, %Y").date().isoformat()
    except ValueError:
        return None


def _page_of(body: str, needle: str) -> int | None:
    pos = body.find(needle[:40])
    if pos < 0:
        return None
    marks = list(re.finditer(r"^--- page (\d+)", body[:pos], re.M))
    return int(marks[-1].group(1)) if marks else None


def collect(conn, town_slug: str) -> dict[str, dict]:
    """Every address the land-use boards have on an agenda with a permit, merged across documents."""
    rows = conn.execute(
        f"""SELECT d.id, d.kind, d.title, d.body, m.meeting_date, b.name AS board
              FROM documents d JOIN meetings m ON m.id=d.meeting_id JOIN boards b ON b.id=m.board_id
             WHERE d.town_slug=%s AND d.kind IN ('agenda', 'minutes') AND b.name ~* %s
            UNION ALL
            SELECT d.id, d.kind, d.title, d.body, coalesce(d.published_at::date, NULL), 'Legal notice'
              FROM documents d JOIN doc_catalog c ON c.document_id=d.id
             WHERE d.town_slug=%s AND c.doc_type='legal_notice'""",
        (town_slug, BOARDS_RE, town_slug)).fetchall()
    projects: dict[str, dict] = {}
    for r in rows:
        for hit in scan_text(r["body"]):
            p = projects.setdefault(hit["address"], {
                "address": hit["address"], "names": defaultdict(int), "permits": [], "boards": set(),
                "major": False, "units": None, "sqft": None, "due": None, "first": None, "last": None, "sources": []})
            if hit["name"]:
                p["names"][hit["name"]] += 1
            p["permits"] += [x for x in hit["permits"] if x not in p["permits"]]
            p["boards"].add(r["board"])
            p["major"] |= hit["major"]
            p["units"] = max(filter(None, [p["units"], hit["units"]]), default=None)
            p["sqft"] = max(filter(None, [p["sqft"], hit["sqft"]]), default=None)
            d = r["meeting_date"].isoformat() if isinstance(r["meeting_date"], date) else None
            if hit["due"] and (not p["due"] or hit["due"] > p["due"]):
                p["due"] = hit["due"]
            if d:
                p["first"] = min(filter(None, [p["first"], d]))
                p["last"] = max(filter(None, [p["last"], d]))
            if not any(s["document_id"] == r["id"] for s in p["sources"]):
                p["sources"].append({"document_id": r["id"], "page": _page_of(r["body"], hit["line"]),
                                     "board": r["board"], "date": d, "line": hit["line"]})
    for p in projects.values():
        p["name"] = max(p.pop("names").items(), key=lambda kv: kv[1])[0] if p["names"] else None
        p["boards"] = sorted(p["boards"])
        p["sources"] = sorted(p["sources"], key=lambda s: s["date"] or "", reverse=True)[:MAX_SOURCES]
    return projects


def is_project(p: dict) -> bool:
    """A major permit, a real size, or the same address before two boards. A lone variance for a deck is not."""
    return p["major"] or (p["units"] or 0) >= MIN_UNITS or len(p["boards"]) >= 2


def covering_topic(conn, town_slug: str, addr: str) -> str | None:
    """The topic that already covers this address (its title or a search term names it), if any."""
    pats = [v.lower() for v in address_variants(addr)]
    for t in conn.execute("SELECT topic_id, title, search_terms FROM topics WHERE town_slug=%s", (town_slug,)):
        hay = " | ".join([t["title"] or ""] + list(t["search_terms"] or [])).lower()
        if any(re.search(r"(?<![\d-])" + re.escape(v) + r"\b", hay) for v in pats):
            return t["topic_id"]
    return None


def title_for(p: dict) -> str:
    """'0 Southville Road (60 apartments, MBTA Communities)', '21 Coslin Drive (Costco)'."""
    bits = []
    if p["units"]:
        bits.append(f"{p['units']} units")
    elif p["sqft"]:
        bits.append(f"{p['sqft']:,} sq ft")
    lead = next((x for x in p["permits"] if x in ("MBTA Communities", "Comprehensive permit (40B)", "Subdivision")), None)
    if p["name"] and not p["name"].lower().startswith(p["address"].split()[1].lower()):
        bits.append(p["name"])
    elif lead:
        bits.append(lead)
    elif p["permits"]:
        bits.append(p["permits"][0])
    return f"{p['address']} ({', '.join(bits)})" if bits else p["address"]


def parent_for(conn, town_slug: str, p: dict) -> str | None:
    want = ("mbta-communities-housing" if "MBTA Communities" in p["permits"]
            else "affordable-housing" if "Comprehensive permit (40B)" in p["permits"] else None)
    if want and conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, want)).fetchone():
        return want
    return None


def propose(conn, town_slug: str, *, dry_run: bool = False) -> dict:
    """Queue every uncovered project for review. Returns what was proposed, what was already covered, and skipped."""
    aliases = alias_map(conn, town_slug)
    decided = {r["topic_id"] for r in conn.execute(
        "SELECT topic_id FROM topic_proposals WHERE town_slug=%s AND status <> 'pending'", (town_slug,))}
    out = {"proposed": [], "covered": {}, "small": 0}
    for addr, p in sorted(collect(conn, town_slug).items(), key=lambda kv: kv[1]["last"] or "", reverse=True):
        if not is_project(p):
            out["small"] += 1
            continue
        if (tid := covering_topic(conn, town_slug, addr)):
            out["covered"][addr] = tid
            continue
        tid = slugify(addr)
        if not TOPIC_ID.match(tid) or tid in aliases or tid in decided:
            continue
        project = {**p, "title": title_for(p), "parent_topic_id": parent_for(conn, town_slug, p),
                   "search_terms": address_variants(addr) + ([p["name"]] if p["name"] and len(p["name"]) > 8 else [])}
        payload = {"project": project, "mentions": len(p["sources"]), "documents": len(p["sources"]), "last": p["last"]}
        out["proposed"].append({"topic_id": tid, "title": project["title"], "boards": p["boards"],
                                "permits": p["permits"], "last": p["last"]})
        if not dry_run:
            conn.execute(
                """INSERT INTO topic_proposals (town_slug, kind, topic_id, title, payload, proposed_by)
                   VALUES (%s,'new_topic',%s,%s,%s,'rule:projects')
                   ON CONFLICT (town_slug, topic_id) WHERE status='pending'
                   DO UPDATE SET title=EXCLUDED.title, payload=EXCLUDED.payload""",
                (town_slug, tid, project["title"], Jsonb(payload)))
    if not dry_run:
        conn.commit()
    return out


def topic_fields(project: dict, title: str | None = None) -> dict:
    """What create_topic gets when an editor accepts a project proposal."""
    bits = [f"{project['address']}"]
    if project.get("name"):
        bits.append(f"({project['name']})")
    brief = (" ".join(bits) + ": " + ", ".join(project.get("permits") or []) + " before the "
             + ", ".join(project.get("boards") or []) + ".")
    return {"title": (title or project["title"]).strip(), "status": "open", "area_id": "development",
            "parent_topic_id": project.get("parent_topic_id"), "search_terms": project.get("search_terms") or [],
            "brief": brief}
