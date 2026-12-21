"""What each named speaker in an enhanced transcript was at that meeting: Chair, member, staff, a member of another board.

A role belongs to a person at one meeting, never to the person: the same person chairs the Planning Board and is a
guest at the Select Board, and chairs rotate every year. So `meta.speakers[SPEAKER_xx]` keeps `name` as it is (the
voice library matches on it) and carries the role beside it:

  {"name": "Lisa Braccio", "role": "Chair", "role_kind": "chair", "role_board": "planning-board",
   "role_source": "roster", "role_as_of": "2026-08-06"}

`role` is written for this meeting's board: "Chair" at her own board, "Planning Board Chair" when she speaks at the
Select Board. Rules, in order (no AI):

  1. The names file gives one: {"SPEAKER_03": {"name": "Bob Smith", "role": "Engineer for the applicant"}}
     (role_source `editor`; kept when the same video is imported again or roles are recomputed).
  2. A seat on this meeting's board on the meeting date: the meeting's own minutes ("Members present: Chair Lisa
     Braccio, ..."), the board's own page (`board_members`, which wins for the chair), the Town Clerk's roster
     snapshot in effect on that date (`roster_entries`), or the board's nearest minutes within MINUTES_WINDOW_DAYS
     (attendance.py). An "Ex-Officio - Town Administrator" title makes them staff, a "Select Board Rep." title a
     liaison. "Also present: Town Planner Karina Quinn" in those minutes makes her staff with that title; "Doris
     Cahill, Zoning Board of Appeals" a guest from that board.
  3. Otherwise an ex-officio staff title anywhere (Town Administrator, Town Treasurer).
  4. Otherwise a seat on another board: an elected board first, a chair first.
  5. Otherwise no role.

"On the meeting date": the newest roster snapshot dated on or before the meeting; for a meeting before the first
snapshot, the first one if it is at most ROSTER_GRACE_DAYS later (role_as_of then shows the later date). The board page
counts from `first_seen` (same grace) to `last_seen`. Minutes reach back as far as the stored minutes do.
"""
from __future__ import annotations

import re
from datetime import date, timedelta
from difflib import SequenceMatcher
from pathlib import Path

import yaml

NAMES_FILE_SOURCES = ("editor", "agent")    # agent = suggested by the speaker digest's agent, quote checked
ROLE_KINDS = ("chair", "member", "liaison", "staff", "official_guest", "applicant", "public", "other")
ROSTER_GRACE_DAYS = 120
MINUTES_WINDOW_DAYS = 180   # minutes of the same board this near the meeting say who sat on it / who staffs it
MINUTES_DOCS = 12           # nearest minutes read per lookup
_GROUP = re.compile(r"(?i)\b(board|committee|commission|trust|authority|council|subcommittee)\b")
_SUFFIX = re.compile(r"(?i),?\s+(ii|iii|iv|jr\.?|sr\.?)$")
_LIAISON = re.compile(r"(?i)\b(rep\.?|representative|liaison)(\b|$)")
_EX_OFFICIO = re.compile(r"(?i)^ex[- ]officio\s*[-–:]\s*(.+)$")
_PAREN = re.compile(r"\s*\([^)]*\)")
SPELLING = 0.75     # last names this alike (Houlihan / Hoolahan) count on the meeting's own board, same first name


# ---------------- the names file ----------------

def entry_name(v) -> str:
    """A names-file value is "First Last" or {"name": ..., "role": ..., "role_kind": ...}."""
    if isinstance(v, dict):
        return (v.get("name") or "").strip()
    return (v or "").strip() if isinstance(v, str) else ""


def entry_role(v) -> dict | None:
    if not isinstance(v, dict) or not (v.get("role") or "").strip():
        return None
    kind = v.get("role_kind") if v.get("role_kind") in ROLE_KINDS else "other"
    src = v.get("role_source") if v.get("role_source") in NAMES_FILE_SOURCES else "editor"
    return {"role": v["role"].strip(), "role_kind": kind, "role_source": src}


def check_names(names: dict) -> list[str]:
    problems = []
    for spk, v in (names or {}).items():
        if v is None or isinstance(v, str):
            continue
        if not isinstance(v, dict):
            problems.append(f"{spk}: give a name, or an object with name and role")
            continue
        extra = set(v) - {"name", "role", "role_kind", "role_source"}
        if v.get("role_source") and v["role_source"] not in NAMES_FILE_SOURCES:
            problems.append(f"{spk}: role_source must be editor or agent")
        if extra:
            problems.append(f"{spk}: unknown field(s) {', '.join(sorted(extra))}")
        if v.get("role_kind") and v["role_kind"] not in ROLE_KINDS:
            problems.append(f"{spk}: role_kind must be one of {', '.join(ROLE_KINDS)}")
        if v.get("role_kind") and not (v.get("role") or "").strip():
            problems.append(f"{spk}: role_kind without a role")
    return problems


def split_names(names: dict | None) -> tuple[dict[str, str], dict[str, dict]]:
    """Names file -> (SPEAKER_xx -> name, SPEAKER_xx -> editor role)."""
    plain, roles = {}, {}
    for spk, v in (names or {}).items():
        plain[spk] = entry_name(v)
        r = entry_role(v)
        if r:
            roles[spk] = r
    return plain, roles


# ---------------- hand-kept staff ----------------

HAND_KEPT_DAYS = 365        # a hand-kept staff list counts for meetings this close to its as_of date


def _towns_dir() -> Path | None:
    try:
        from .config import Settings
        d = Settings.from_env().towns_dir
        if d.exists():
            return d
    except Exception:          # noqa: BLE001 - no settings in a bare test run
        pass
    d = Path(__file__).resolve().parents[2] / "towns"
    return d if d.exists() else None


def hand_kept_staff(town_slug: str, towns_dir: Path | None = None) -> list[dict]:
    """Staff with titles from cited, hand-kept files: towns/<slug>/schools.yaml (district leaders, each school's
    principal). Seats with no board (`staff` set), source `schools.yaml`."""
    d = towns_dir or _towns_dir()
    f = d / town_slug / "schools.yaml" if d else None
    if not f or not f.exists():
        return []
    data = yaml.safe_load(f.read_text()) or {}
    as_of = data.get("as_of")
    as_of = as_of if isinstance(as_of, date) else (date.fromisoformat(str(as_of)) if as_of else None)
    if not as_of:
        return []
    people = [(x.get("name"), x.get("role")) for x in (data.get("district") or {}).get("leaders") or []]
    people += [(sc.get("principal"), f"Principal, {sc.get('name')}") for sc in data.get("schools") or []
               if sc.get("principal") and sc.get("name")]
    out = []
    for i, (name, title) in enumerate(people):
        w = _words(name or "")
        if len(w) >= 2 and title:
            out.append({"first": w[0].title(), "last": w[-1].title(), "board_id": None, "board_slug": None,
                        "board_name": None, "elected": False, "role": None, "title": None, "staff": title,
                        "position": i, "source": "schools.yaml", "as_of": as_of})
    return out


# ---------------- seats in effect on a date ----------------

def _words(name: str) -> list[str]:
    name = _SUFFIX.sub("", _PAREN.sub("", name or "").strip())    # "Steve Mucci (Finn Principal)" -> Steve Mucci
    return [w for w in re.findall(r"[a-z'’-]+", name.lower().replace("’", "'")) if len(w) > 1]


def seats_on(conn, town_slug: str, when: date, board_id: int | None = None) -> list[dict]:
    """Every seat (board page and Town Clerk roster) in effect on `when`, one dict per person per board; with
    `board_id`, also who the minutes of that board list (the meeting's own minutes, else the nearest ones)."""
    grace = timedelta(days=ROSTER_GRACE_DAYS)
    seats: list[dict] = []
    snap = conn.execute(
        """SELECT id, coalesce(as_of, captured_at::date) AS d FROM roster_snapshots
            WHERE town_slug=%s AND coalesce(as_of, captured_at::date) <= %s ORDER BY d DESC, id DESC LIMIT 1""",
        (town_slug, when)).fetchone() or conn.execute(
        """SELECT id, coalesce(as_of, captured_at::date) AS d FROM roster_snapshots
            WHERE town_slug=%s AND coalesce(as_of, captured_at::date) <= %s ORDER BY d, id LIMIT 1""",
        (town_slug, when + grace)).fetchone()
    if snap:
        for r in conn.execute(
                """SELECT e.first_name, e.last_name, e.role, e.title, e.elected, e.board_id, e.board_name, e.position,
                          b.slug, b.name AS bname
                     FROM roster_entries e LEFT JOIN boards b ON b.id=e.board_id
                    WHERE e.snapshot_id=%s AND NOT e.vacant ORDER BY e.position""", (snap["id"],)):
            seats.append({"first": (r["first_name"] or "").strip(), "last": _SUFFIX.sub("", (r["last_name"] or "").strip()),
                          "board_id": r["board_id"], "board_slug": r["slug"], "board_name": r["bname"] or r["board_name"],
                          "elected": r["elected"], "role": r["role"], "title": r["title"], "position": r["position"],
                          "source": "roster", "as_of": snap["d"]})
    for r in conn.execute(
            """SELECT m.name, m.role, m.is_chair, m.position, m.first_seen, m.board_id, b.slug, b.name AS bname
                 FROM board_members m JOIN boards b ON b.id=m.board_id
                WHERE m.town_slug=%s AND m.kind='member' AND m.first_seen <= %s AND (m.current OR m.last_seen >= %s)
                ORDER BY m.is_chair DESC, m.position""", (town_slug, when + grace, when)):
        w = _words(r["name"])
        if not w:
            continue
        role = "Chair" if r["is_chair"] else (r["role"] or None)
        seats.append({"first": w[0].title(), "last": w[-1].title(), "board_id": r["board_id"], "board_slug": r["slug"],
                      "board_name": r["bname"], "elected": None, "role": None if role == "Member" else role,
                      "title": None, "position": r["position"], "source": "board-page",
                      "as_of": max(r["first_seen"], when)})    # later than the meeting = read after it
    if board_id is not None:
        seats += minutes_seats(conn, town_slug, board_id, when)
    seats += [x for x in hand_kept_staff(town_slug) if abs((x["as_of"] - when).days) <= HAND_KEPT_DAYS]
    return seats


def minutes_seats(conn, town_slug: str, board_id: int, when: date) -> list[dict]:
    """People the board's minutes list (attendance.parse), each from the minutes nearest `when` (the meeting's own
    first), within MINUTES_WINDOW_DAYS. Members present or absent are seats; "also present" people carry `also` and
    their title (Town Planner, Recording Secretary)."""
    from . import attendance
    span = timedelta(days=MINUTES_WINDOW_DAYS)
    seats, seen = [], set()
    for d in conn.execute(
            """SELECT d.body, m.meeting_date FROM documents d JOIN meetings m ON m.id=d.meeting_id
                WHERE d.town_slug=%s AND m.board_id=%s AND d.kind='minutes' AND d.body IS NOT NULL
                  AND m.meeting_date BETWEEN %s AND %s
                ORDER BY abs(m.meeting_date - %s::date), m.meeting_date DESC, d.id DESC LIMIT %s""",
            (town_slug, board_id, when - span, when + span, when, MINUTES_DOCS)):
        for i, p in enumerate(attendance.parse(d["body"])):
            w = _words(p["name"])
            if len(w) < 2 or (w[0], w[-1]) in seen:
                continue
            seen.add((w[0], w[-1]))
            seats.append({"first": w[0].title(), "last": w[-1].title(), "board_id": board_id, "board_slug": None,
                          "board_name": None, "elected": None, "role": p["role"], "title": p["title"],
                          "position": i, "source": "minutes", "as_of": d["meeting_date"],
                          "exact": d["meeting_date"] == when, "also": p["status"] == "also",
                          "absent": p["status"] == "absent" and d["meeting_date"] == when,
                          "generic": p.get("generic", False)})
    return seats


def _is(speaker: str, seat: dict) -> bool:
    """Same person: same last name and the same first name (or its first three letters: Kathy / Kathryn)."""
    s = _words(speaker)
    first, last = _words(seat["first"]), _words(seat["last"])
    if len(s) < 2 or not first or not last:
        return False
    return s[-1] == last[-1] and (s[0] == first[0] or s[0][:3] == first[0][:3])


def _spelled_like(speaker: str, seat: dict) -> bool:
    """Same first name, last name spelled a little differently: transcripts spell names as they sound."""
    s, first, last = _words(speaker), _words(seat["first"]), _words(seat["last"])
    if len(s) < 2 or not first or not last or s[0] != first[0]:
        return False
    return SequenceMatcher(None, s[-1], last[-1]).ratio() >= SPELLING


def _first_only(speaker: str, seat: dict) -> bool:
    s, first = _words(speaker), _words(seat["first"])
    return len(s) == 1 and bool(first) and s[0] == first[0]


def _norm_role(role: str | None) -> str | None:
    if not role:
        return None
    r = role.strip()
    return {"vice chair": "Vice-Chair", "vice-chairman": "Vice-Chair", "chairman": "Chair", "chairperson": "Chair",
            "chairwoman": "Chair"}.get(r.lower(), r)


def _staff_title(seat: dict) -> str | None:
    if seat.get("staff"):
        return seat["staff"]
    m = _EX_OFFICIO.match((seat.get("title") or "").strip())
    return m.group(1).strip() if m else None


def _rank(seat: dict) -> int:
    """Which seat speaks for a role: this meeting's own minutes, the board's page, the roster, other minutes."""
    if seat["source"] == "minutes":
        return 0 if seat.get("exact") else 3
    return 1 if seat["source"] == "board-page" else 2


def _out(seat: dict, role: str, kind: str) -> dict:
    return {"role": role, "role_kind": kind, "role_board": seat.get("board_slug"), "role_source": seat["source"],
            "role_as_of": seat["as_of"].isoformat()}


def resolve(name: str, seats: list[dict], board_id: int) -> dict | None:
    """The role of `name` at a meeting of `board_id`, from the seats in effect that day. None if nothing fits."""
    if not (name or "").strip():
        return None
    host = [s for s in seats if s["board_id"] == board_id]
    mine = [s for s in host if _is(name, s)]
    for alt in (_spelled_like, _first_only):    # only on this board, and only if one person fits
        if mine:
            break
        one = [s for s in host if alt(name, s)]
        mine = one if len({(s["first"], s["last"]) for s in one}) == 1 else []
    members = sorted((x for x in mine if not x.get("also")), key=_rank)
    if members:
        staff = next((x for x in members if _staff_title(x)), None)
        if staff:
            return _out(staff, _staff_title(staff), "staff")
        liaison = next((x for x in members if _LIAISON.search(x.get("title") or "")), None)
        if liaison:
            return _out(liaison, liaison["title"].strip(), "liaison")
        s = next((x for x in members if _norm_role(x["role"])), members[0])
        role = _norm_role(s["role"])
        if role == "Chair":
            return _out(s, "Chair", "chair")
        return _out(s, role or "Member", "member")
    also = sorted((x for x in mine if x.get("also") and x.get("title")), key=lambda x: (x.get("generic", False), _rank(x)))
    if also and not also[0].get("generic"):   # "Also present: Town Planner Karina Quinn"; "Doris Cahill, Zoning Board of Appeals"
        s = also[0]
        title = _PAREN.sub("", s["title"]).strip(" ,")
        return _out(s, title, "official_guest" if _GROUP.search(title) else "staff")
    # another board's seat; a committee we don't follow whose title names a department ("Planning & Zoning Dept." on
    # the emergency planning list) says nothing about why they are here, so it is left out
    elsewhere = [s for s in seats if s["board_id"] != board_id and _is(name, s)
                 and not (s["board_id"] is None and s.get("title") and not _staff_title(s))]
    staff = next((s for s in sorted(elsewhere, key=lambda s: s["source"] != "schools.yaml") if _staff_title(s)), None)
    if staff:
        return {**_out(staff, _staff_title(staff), "staff"), "role_board": None}
    if also:                     # only a list heading ("Administration: Present:"), and no seat elsewhere says more
        return _out(also[0], also[0]["title"], "staff")
    if elsewhere:
        s = sorted(elsewhere, key=lambda s: (s["board_id"] is None, not s["elected"],
                                             _norm_role(s["role"]) != "Chair", s["position"] or 0))[0]
        role = _norm_role(s["role"])
        label = s["board_name"] + (f" {role}" if role in ("Chair", "Vice-Chair") else "")
        return _out(s, label, "official_guest")
    return None


# ---------------- applying them to a transcript ----------------

ROLE_FIELDS = ("role", "role_kind", "role_board", "role_source", "role_as_of")


def meeting_of(conn, meeting_id: int | None) -> dict | None:
    if meeting_id is None:
        return None
    return conn.execute("SELECT m.id, m.board_id, m.meeting_date, m.town_slug FROM meetings m WHERE m.id=%s",
                        (meeting_id,)).fetchone()


def assign(conn, town_slug: str, meeting_id: int | None, labels: dict[str, dict],
           editor: dict[str, dict] | None = None) -> dict[str, dict]:
    """Put a role on every speaker in `labels` (speaker_labels output), in place. Editor roles (from the names file or
    kept from an earlier import) win; the rest come from the seats on the meeting date and are redone every time."""
    editor = editor or {}
    m = meeting_of(conn, meeting_id)
    seats = seats_on(conn, town_slug, m["meeting_date"], m["board_id"]) if m else []
    for spk, lab in labels.items():
        for f in ROLE_FIELDS:
            lab.pop(f, None)
        if spk in editor:
            lab.update(editor[spk])
            continue
        r = resolve(lab.get("name") or "", seats, m["board_id"]) if m else None
        if r:
            lab.update(r)
    return labels


def editor_roles(speakers: dict | None) -> dict[str, dict]:
    """Roles from a names file (an editor's, or the digest agent's), from a stored meta.speakers: kept across
    re-imports and recomputes."""
    return {spk: {f: v[f] for f in ("role", "role_kind", "role_source") if v.get(f)}
            for spk, v in (speakers or {}).items() if v.get("role_source") in NAMES_FILE_SOURCES and v.get("role")}


def recompute(conn, town_slug: str, meeting_ids: list[int] | None = None) -> list[dict]:
    """Redo the roles of imported enhanced transcripts (after a roster change or a rule change). Editor roles stay."""
    from psycopg.types.json import Jsonb
    where, args = ["town_slug=%s", "source_id='enhanced-transcript'"], [town_slug]
    if meeting_ids:
        where.append("meeting_id = ANY(%s)")
        args.append(meeting_ids)
    done = []
    for d in conn.execute(f"SELECT id, meeting_id, meta FROM documents WHERE {' AND '.join(where)} ORDER BY id",
                          args).fetchall():
        speakers = d["meta"].get("speakers") or {}
        if not speakers:
            continue
        before = {k: v.get("role") for k, v in speakers.items()}
        assign(conn, town_slug, d["meeting_id"], speakers, editor_roles(speakers))
        conn.execute("UPDATE documents SET meta = meta || %s WHERE id=%s", (Jsonb({"speakers": speakers}), d["id"]))
        done.append({"doc_id": d["id"], "meeting_id": d["meeting_id"],
                     "changed": sum(1 for k, v in speakers.items() if v.get("role") != before.get(k)),
                     "speakers": [describe(v) for v in sorted(speakers.values(), key=lambda v: -(v.get("seconds") or 0))
                                  if v.get("name") or v.get("role")]})
    conn.commit()
    return done


def describe(lab: dict) -> str:
    who = lab.get("name") or lab.get("label") or "?"
    return who + (f" · {lab['role']}" if lab.get("role") else "") + (f" ({lab['role_source']})" if lab.get("role") else "")


def board_seats(conn, town_slug: str, board_id: int, when: date) -> list[dict]:
    """This board's members on `when` as {name, role}, chair first: the board's page, else the roster in effect, else
    the nearest minutes."""
    host = [s for s in seats_on(conn, town_slug, when, board_id) if s["board_id"] == board_id and not s.get("also")
            and not _staff_title(s) and not _LIAISON.search(s.get("title") or "")]
    src = next((x for x in ("board-page", "roster", "minutes") if any(s["source"] == x for s in host)), None)
    rows = [s for s in host if s["source"] == src]
    rows.sort(key=lambda s: (_norm_role(s["role"]) != "Chair", s["position"] or 0))
    return [{"name": f"{s['first']} {s['last']}".strip(), "role": _norm_role(s["role"])} for s in rows]
