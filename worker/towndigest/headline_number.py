"""A topic's headline dollar figure: the number that matters now, not the biggest one (ROADMAP §19).

Picked from `topics.data.key_numbers` (money roles total / cost / request / revenue). Order:
  1. the latest fiscal year (`FY28` in the label, else the year of `as_of`);
  2. inside it, the furthest stage: approved > recommended > proposed > unknown (`stage` when the dossier writer set it,
     else read off the label);
  3. then total > cost > request > revenue, then the latest `as_of`, then the larger value.
A second figure ("also") shows when it adds something a reader needs: income next to spending, or the approved figure of an
earlier year while the lead is still only proposed or recommended.
Keep in step with web/src/lib/headline-number.ts.
"""
from __future__ import annotations

import re
from datetime import date

from .curation import figure

STAGE_RANK = {"approved": 4, "recommended": 3, "proposed": 2, "unknown": 1}
ROLE_RANK = {"total": 4, "cost": 3, "request": 2, "revenue": 1}
SPENDING = {"total", "cost", "request"}
MAX_AGE_DAYS = 400   # as FIGURE_MAX_AGE_DAYS in rank.py

_STRONG_APPROVED = re.compile(r"\b(approved|voted|appropriat\w*|adopted|authorized|passed)\b", re.I)
_RECOMMENDED = re.compile(r"\brecommend\w*", re.I)
_PROPOSED = re.compile(r"\b(propos\w*|draft|projected|option|request\w*|asked|estimate\w*|first|about)\b", re.I)
_WEAK_APPROVED = re.compile(r"\b(allocation|awarded|contract|signed|set by|town meeting)\b", re.I)
# Parts and changes are not the topic's number: "increase over FY27", "drop in new growth", "10-year average".
_PART = re.compile(r"\b(increase|decrease|drop|reduction|change|difference|average|per year|yearly|annual increase|growth)\b|\bover FY", re.I)
_FY = re.compile(r"\bFY\s?'?(\d{2,4})\b", re.I)


def stage_of(kn: dict) -> str:
    s = kn.get("stage")
    if s in STAGE_RANK:
        return s
    label = kn.get("label") or ""
    if _STRONG_APPROVED.search(label):
        return "approved"
    if _RECOMMENDED.search(label):
        return "recommended"
    if _PROPOSED.search(label) or kn.get("role") == "request":
        return "proposed"
    if _WEAK_APPROVED.search(label):
        return "approved"
    return "unknown"


def fiscal_year(kn: dict) -> int:
    m = _FY.search(kn.get("label") or "")
    if m:
        y = int(m.group(1))
        return y + 2000 if y < 100 else y
    a = kn.get("as_of")
    if a and re.match(r"\d{4}-\d{2}", a):
        y, mo = int(a[:4]), int(a[5:7])
        return y + 1 if mo >= 7 else y      # July-June fiscal year, named for the year it ends
    return 0


def _sort_key(kn: dict):
    return (fiscal_year(kn), STAGE_RANK[stage_of(kn)], ROLE_RANK.get(kn.get("role"), 0), kn.get("as_of") or "", float(kn["value"]))


def _recent(kn: dict, today: date) -> bool:
    a = kn.get("as_of")
    if not a or not re.match(r"\d{4}-\d{2}-\d{2}", a):
        return True
    try:
        return (today - date.fromisoformat(a[:10])).days <= MAX_AGE_DAYS
    except ValueError:
        return True


def candidates(key_numbers: list[dict], ignore: list[str] | tuple = (), today: date | None = None) -> list[dict]:
    today = today or date.today()
    out = []
    for k in key_numbers or []:
        if k.get("unit") != "usd" or k.get("role") not in ROLE_RANK or not k.get("value"):
            continue
        if f"key:{k.get('label')}" in ignore or _PART.search(k.get("label") or "") or not _recent(k, today):
            continue
        out.append(k)
    return sorted(out, key=_sort_key, reverse=True)


def pick(key_numbers: list[dict], ignore: list[str] | tuple = (), today: date | None = None, pin: str | None = None) -> tuple[dict | None, dict | None]:
    """(headline, also), each a key number plus `stage`; None when no key number qualifies."""
    cs = candidates(key_numbers, ignore, today)
    pinned = next((k for k in key_numbers or [] if pin and k.get("unit") == "usd"
                   and f"key:{k.get('label')}" not in ignore and f"usd:{figure(float(k.get('value') or 0))}" == pin), None)
    if pinned:      # an editor's pin leads whatever its role, stage or date; the rest follow as usual
        cs = [pinned] + [c for c in cs if c is not pinned]
    if not cs:
        return None, None
    lead = cs[0]
    lead_stage, lead_kind = stage_of(lead), lead.get("role") in SPENDING
    also = None
    for c in cs[1:]:
        if (c.get("role") in SPENDING) != lead_kind:                       # income beside spending
            also = c
            break
        if lead_stage != "approved" and fiscal_year(c) < fiscal_year(lead) and stage_of(c) == "approved" \
                and c.get("role") in SPENDING and lead_kind:               # what is in force while the new one is open
            also = c
            break
    wrap = lambda k: None if k is None else {**k, "stage": stage_of(k)}
    return wrap(lead), wrap(also)
