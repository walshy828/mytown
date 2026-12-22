"""Board-name normalization: unify Agenda Center headings, YouTube titles and aliases."""
from __future__ import annotations

import re

_STATUS_WORDS = re.compile(
    r"\s*[-–—(]*\s*\b(canceled|cancelled|revised|amended|rescheduled|postponed|updated)\b\s*[)]*",
    re.IGNORECASE,
)


def slugify(name: str) -> str:
    s = name.lower().replace("&", " and ")
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")


def clean_board_name(raw: str) -> str:
    """Strip status words and trailing 'Meeting'/'Agenda' noise from a board heading or title."""
    s = _STATUS_WORDS.sub(" ", raw)
    s = re.sub(r"\b(meeting|agenda|minutes)\b", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"\s+", " ", s).strip(" -–—")
    return s


def resolve_board(index: dict[str, int], raw: str) -> int | None:
    """Return a board id for a raw name using the alias index (keys are slugified)."""
    # Video titles add an acronym or a part number: "... Committee (CIPC)", "... Committee Pt 2".
    plain = re.sub(r"\s*\([^)]*\)|\b(pt\.?|part)\s*\d+\b", " ", raw, flags=re.I).strip()
    for candidate in (raw, clean_board_name(raw), plain, clean_board_name(plain)):
        bid = index.get(slugify(candidate))
        if bid:
            return bid
    return None


def board_from_rules(rules: list[dict] | None, title: str, index: dict[str, int]) -> int | None:
    """First rule whose `match` regex hits the title wins; `board` is a configured board slug.

    rules: [{"match": "Regional|Combined", "board": "regional-school-committee"}, ...]
    """
    for r in rules or []:
        if re.search(r["match"], title, re.I):
            bid = index.get(slugify(r["board"]))
            if bid:
                return bid
    return None


def board_from_title_rules(rules: list[dict] | None, category: str, title: str, index: dict[str, int]) -> int | None:
    """Re-file a meeting by its title. Like `board_from_rules`, but a rule may also carry a `category` regex that
    the board heading must match (e.g. only "Regional" headings get the Operational Budget subcommittee)."""
    for r in rules or []:
        if r.get("category") and not re.search(r["category"], category or "", re.I):
            continue
        if re.search(r["match"], title or "", re.I):
            bid = index.get(slugify(r["board"]))
            if bid:
                return bid
    return None


BOARD_NAME_SQL = """SELECT b.name FROM boards b
                     WHERE b.town_slug=%(town)s AND (b.name=%(raw)s OR b.slug=%(raw)s OR %(raw)s = ANY(b.aliases)
                           OR lower(b.name) = replace(lower(%(raw)s), '-', ' '))
                     ORDER BY (b.name=%(raw)s) DESC, b.configured DESC LIMIT 1"""


def board_name(conn, town_slug: str, raw: str | None) -> str | None:
    """A board or department as people read it: the board's own name when one matches (name, slug, alias, or the
    catalog's 'planning-board' spelling), else the slug in words ('town-clerk' -> 'Town Clerk'). Same rule as
    migration 0036 and `boardLabelSql` in web/src/lib/activity.ts."""
    if not raw or not raw.strip():
        return None
    row = conn.execute(BOARD_NAME_SQL, {"town": town_slug, "raw": raw.strip()}).fetchone()
    if row:
        return row["name"]
    return raw.replace("-", " ").title() if re.fullmatch(r"[a-z0-9-]+", raw.strip()) else raw.strip()
