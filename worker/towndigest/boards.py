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
    for candidate in (raw, clean_board_name(raw)):
        bid = index.get(slugify(candidate))
        if bid:
            return bid
    return None
