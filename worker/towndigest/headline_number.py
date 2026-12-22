"""A topic's headline dollar figure: the number that matters now, not the biggest one (ROADMAP §19).

Picked from `topics.data.key_numbers` (money roles total / cost / request / revenue). Order:
  1. the topic's own whole figure (the budget, the project's price) before a part of it. `scope` says which: whole, part,
     or related (another topic's money, or not the town's: never the headline). Without a scope, a total is whole, and so
     is a budget request or cost of a comparable size (at least half the largest total: a new version of it);
  2. the latest fiscal year (`FY28` in the label, else the year of `as_of`);
  3. for whole figures the furthest stage: approved > recommended > proposed > unknown (`stage` when the dossier writer
     set it, else read off the label), then total > cost > request > revenue, the latest `as_of`, the larger value.
     For parts: spending before income, then the larger value (a $1.1M project, not its $10,000 of repairs).
Figures older than MAX_AGE_DAYS are used only when the topic has nothing newer, and never past STALE_AGE_DAYS.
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
STALE_AGE_DAYS = 800

_STRONG_APPROVED = re.compile(r"\b(approved|voted|appropriat\w*|adopted|authorized|passed)\b", re.I)
_RECOMMENDED = re.compile(r"\brecommend\w*", re.I)
_PROPOSED = re.compile(r"\b(propos\w*|draft|projected|option|request\w*|asked|estimate\w*|first|about)\b", re.I)
_WEAK_APPROVED = re.compile(r"\b(allocation|awarded|contract|signed|set by|town meeting)\b", re.I)
# Parts and changes are not the topic's number: "increase over FY27", "drop in new growth", "10-year average".
_PART = re.compile(r"\b(increase|decrease|drop|reduction|change|difference|average|annual increase|growth)\b|\bover FY", re.I)
# A price per unit or per month, and (for spending) per year, is not a total either. Yearly income is: that is how taxes come in.
_RATE = re.compile(r"\b(?:per (?:\S+ ){0,2}|a |each )(gallon|student|household|home|person|hour|day|month|ton|unit)\b|\bmonthly\b", re.I)
_YEARLY = re.compile(r"\b(per year|yearly)\b", re.I)
_BUDGET = re.compile(r"\bbudget\b", re.I)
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


def is_whole(kn: dict, largest_total: float) -> bool:
    if kn.get("scope"):
        return kn["scope"] == "whole"
    if kn.get("role") == "total":
        return True
    return kn.get("role") in SPENDING and largest_total > 0 and float(kn["value"]) >= largest_total / 2 \
        and bool(_BUDGET.search(kn.get("label") or ""))


def _sort_key(kn: dict, largest_total: float):
    stage, role, value = STAGE_RANK[stage_of(kn)], ROLE_RANK.get(kn.get("role"), 0), float(kn["value"])
    if is_whole(kn, largest_total):
        return (1, fiscal_year(kn), stage, role, kn.get("as_of") or "", value)
    return (0, fiscal_year(kn), int(kn.get("role") in SPENDING), value, kn.get("as_of") or "", stage)


def _not_whole_amount(kn: dict) -> bool:
    label = kn.get("label") or ""
    return bool(_PART.search(label) or _RATE.search(label) or (kn.get("role") != "revenue" and _YEARLY.search(label)))


def _within(kn: dict, today: date, days: int) -> bool:
    a = kn.get("as_of")
    if not a or not re.match(r"\d{4}-\d{2}-\d{2}", a):
        return True
    try:
        return (today - date.fromisoformat(a[:10])).days <= days
    except ValueError:
        return True


def candidates(key_numbers: list[dict], ignore: list[str] | tuple = (), today: date | None = None) -> list[dict]:
    today = today or date.today()
    out = []
    for k in key_numbers or []:
        if k.get("unit") != "usd" or k.get("role") not in ROLE_RANK or not k.get("value"):
            continue
        if f"key:{k.get('label')}" in ignore or k.get("scope") == "related" or _not_whole_amount(k):
            continue
        out.append(k)
    out = [k for k in out if _within(k, today, MAX_AGE_DAYS)] or [k for k in out if _within(k, today, STALE_AGE_DAYS)]
    largest = max((float(k["value"]) for k in out if k.get("role") == "total" and k.get("scope") in (None, "whole")), default=0.0)
    return sorted(out, key=lambda k: _sort_key(k, largest), reverse=True)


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
