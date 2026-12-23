"""Town Meeting article by article, step 1: warrants and Advisory reports read by rules (no AI).

Design: docs/town-meeting-design.md. Tables: migration 0046 (town_meetings, tm_articles, tm_recommendations,
tm_outcomes, tm_debate; warrant_articles is now a view of them).

Which documents belong to which Town Meeting is hand-kept in towns/<slug>/town_meetings.yaml (doc ids), together
with what the documents can't give yet (results read by hand, goal ids, topic ids, corrected titles). `load` reads
each meeting's warrant and Advisory reports, replaces the rows it wrote before (by = 'rules'), then applies the yaml
(by = 'human'). Rows written by an agent (Pass T, later) are left alone.

Warrants print each article like this (spacing inside words is often broken by the PDF text layer):

    ARTICLE 1:  To see if the Town will vote to transfer from Free Cash a sum not to exceed $175,000 ...
    Proposed by:   SELECT BOARD
    Select Board Recommendation:   Support (5-0-0)
    Advisory Committee Recommendation:   Support (5-0-0)
    Summary:    This article proposes to fund a feasibility study ...

Advisory reports come in three shapes: "Advisory Recommendation for Article 1 ... Voted 7-0-0 (Yes-No-Abstain) to
support", "Article 6 – FY27 Budget / Recommendation: SUPPORT (5-0-0)", and a closing table "Art. Subject
Recommendation to Town Meeting" (no counts). Older reports (2024, 2025 ATM) are commentary only and give nothing here.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import date
from pathlib import Path
from typing import Any

import yaml
from psycopg.types.json import Jsonb

from . import tm_money

# ---------------------------------------------------------------- text helpers

PAGE = re.compile(r"^--- page (\d+)[^\n]*---[ \t]*$", re.M)


# The annual reports' text layer draws some letter pairs as one odd character ("MeeƟng", "Troƫer", "shiŌ").
REPORT_LETTERS = str.maketrans({"Ɵ": "ti", "Ʃ": "tt", "ƫ": "tt", "Ō": "ft"})


def tidy_report(s: str) -> str:
    """An annual report's text as the readers expect it: ligatures spelled out, non-breaking spaces plain."""
    return unicodedata.normalize("NFKC", s.translate(REPORT_LETTERS))


def page_range(body: str, first: int, last: int) -> str:
    """The pages first..last of a document's text, page marks kept so citations still work."""
    marks = list(PAGE.finditer(body))
    start = next((m.start() for m in marks if int(m.group(1)) >= first), len(body))
    end = next((m.start() for m in marks if int(m.group(1)) > last), len(body))
    return body[start:end]


def norm(s: str | None) -> str:
    """Collapse whitespace."""
    return " ".join((s or "").split())


def despace(s: str | None) -> str:
    """Letters and digits only, lower case: survives the text layer's broken spacing ("SELECT BOAR  D")."""
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def page_at(body: str, pos: int) -> int | None:
    marks = list(PAGE.finditer(body, 0, pos))
    return int(marks[-1].group(1)) if marks else None


def clean_block(s: str) -> str:
    """Drop page markers, page-number footers ("27", "2|Page") and the clerk's running heads; collapse whitespace."""
    s = PAGE.sub(" ", s)
    s = re.sub(r"(?m)^\s*\d{1,3}\s*(\|\s*Page)?\s*$", " ", s)
    s = re.sub(r"(?m)^\s*(Report of the Southborough Town Clerk|Minutes from the .*Town Meeting)\s*$", " ", s)
    return norm(s)


# ---------------------------------------------------------------- boards

BODIES = {
    "selectboard": "select-board", "boardofselectmen": "select-board", "selectmen": "select-board",
    "advisorycommittee": "advisory", "advisoryboard": "advisory", "advisory": "advisory",
    "schoolcommittee": "school-committee", "southboroughschoolcommittee": "school-committee",
    "regionalschoolcommittee": "regional-school-committee",
    "northboroughsouthboroughregionalschoolcommittee": "regional-school-committee",
    "planningboard": "planning-board",
    "cipc": "cipc", "capitalimprovementplanningcommittee": "cipc", "capitalimprovementandplanningcommittee": "cipc",
    "capitalplanningcommittee": "cipc",
    "communitypreservationcommittee": "community-preservation-committee", "cpc": "community-preservation-committee",
    "zoningboardofappeals": "zoning-board-of-appeals", "zba": "zoning-board-of-appeals",
    "boardofassessors": "board-of-assessors", "personnelboard": "personnel-board",
    "libraryboardoftrustees": "library-board-of-trustees", "conservationcommission": "conservation",
    "boardofhealth": "board-of-health", "townclerk": "town-clerk", "towntreasurer": "treasurer",
}


def body_slug(label: str) -> str | None:
    """A printed board name → its slug; None when it isn't a board we know (a petitioner, a department)."""
    k = despace(label)
    k = re.sub(r"^(the|southborough)", "", k) if k not in BODIES else k
    return BODIES.get(k)


NAMES = {"select-board": "Select Board", "advisory": "Advisory Committee", "school-committee": "School Committee",
         "regional-school-committee": "Regional School Committee", "planning-board": "Planning Board", "cipc": "CIPC",
         "community-preservation-committee": "Community Preservation Committee",
         "zoning-board-of-appeals": "Zoning Board of Appeals", "board-of-assessors": "Board of Assessors",
         "personnel-board": "Personnel Board", "library-board-of-trustees": "Library Board of Trustees",
         "conservation": "Conservation Commission", "board-of-health": "Board of Health", "town-clerk": "Town Clerk",
         "treasurer": "Town Treasurer"}


def clean_name(s: str) -> str:
    """'SELECT BOAR  D' → 'Select Board'; 'SELECT BOARD /ZONING BOARD OF APPEALS' → 'Select Board / Zoning Board of Appeals'."""
    s = norm(s).strip(" :;,")
    parts = [p for p in re.split(r"\s*(?:/|&|\band\b)\s*", s) if p.strip()] if "/" in s or "&" in s else [s]
    out = []
    for p in parts:
        slug = body_slug(p)
        out.append(NAMES.get(slug, p) if slug else (_title_case(p) if p.isupper() else p))
    return " / ".join(out)


def _title_case(s: str) -> str:
    small = {"of", "and", "the", "for", "to", "in", "on"}
    words = s.lower().split()
    return " ".join(w if (i and w in small) else w[:1].upper() + w[1:] for i, w in enumerate(words))


# ---------------------------------------------------------------- recommendations

COUNT = re.compile(r"\(\s*(\d{1,2})\s*-\s*(\d{1,2})\s*(?:-\s*(\d{1,2}))?\s*\)")


def parse_position(text: str) -> dict:
    """'Support (5-0-0)', 'Not Support (3-  4-0)', 'At Town Meeting', 'Approve' → position, counts, printed text."""
    t = norm(text)
    k = despace(t)
    if re.match(r"(notsupport|donotsupport|notapprove|donotrecommend|unfavorable|oppose|disapprove)", k):
        pos = "not_support"
    elif re.match(r"(attownmeeting|atm\b|atm$|reserve|tobedetermined|tbd|willreport|recommendationat)", k) or k == "atm":
        pos = "at_town_meeting"
    elif re.match(r"(support|approve|recommend|favorable|infavor)", k):
        pos = "support"
    elif re.match(r"(norecommendation|noposition|takesnoposition|takenoposition|none)", k):
        pos = "no_position"
    elif re.match(r"(defer|postpone|indefinitelypostpone)", k):
        pos = "deferred"
    else:
        pos = "other"
    m = COUNT.search(t)
    yes, no, ab = (int(m.group(1)), int(m.group(2)), int(m.group(3) or 0)) if m else (None, None, None)
    if yes is not None and yes + no + ab > 15:      # not a vote count
        yes = no = ab = None
    # Counts are stored as members for the article - against - abstaining. Warrants differ: the Oct 2026 one prints
    # "Not Support (1-4-0)" (1 for the article), the March 2026 one "Not Support (4-1-0)" (4 behind the recommendation).
    # A board that recommends against an article has more members against it, so a larger first number is flipped.
    if yes is not None and ((pos == "not_support" and yes > no) or (pos == "support" and no > yes)):
        yes, no = no, yes
    return {"position": pos, "position_text": t[:200], "yes": yes, "no": no, "abstain": ab}


# ---------------------------------------------------------------- warrants

ARTICLE = re.compile(r"^[ \t]*ARTICLE[ \t]+(\d{1,3})[ \t]*[:.]", re.M)
PROPOSED = re.compile(r"^[ \t]*(?:Proposed|Submitted|Sponsored)[ \t]+by[ \t]*:?[ \t]*(.*)$", re.M | re.I)
REC_LINE = re.compile(r"^[ \t]*([A-Za-z][A-Za-z .&’'()/-]{1,80}?)[ \t]+" + r"[ \t]*".join("Recommendation") +
                      r"[ \t]*:[ \t]*(.+)$", re.M)
def rec_lines(rest: str) -> str:
    """Each board's recommendation on its own line. Some annual reports run it on after "Proposed by" or the other
    board's, break it after the colon or inside "Sup-port", or lose the "ti" of "Recommendation"."""
    s = re.sub(r"Recommenda\s*\.\s*on", "Recommendation", rest)
    s = re.sub(r"Sup-\s+port", "Support", s)
    s = re.sub(r"(?<=\S)[ \t]+(?=(?:Board\s+of\s+Selectmen|Select\s+Board|Advisory\s+(?:Committee|Board))[ \t]+Recommend)", "\n", s)
    return re.sub(r"(Recommenda[ \t]*tion[ \t]*:)[ \t]*\n[ \t]*(?=(?:Support|Not[ \t]+Support|At[ \t]+Town)\b)", r"\1 ", s)


SUMMARY = re.compile(r"^[ \t]*Summary[ \t]*:", re.M | re.I)
# In an annual report the motion and the result follow each article's printed summary: the summary stops there.
AFTER_SUMMARY = re.compile(r"(?m)^[ \t]*(?:(?:MAIN |ORIGINAL )?MOTION\b|Motion(?:\s+made)?\s*:|A MOTION\b|AMENDMENT\b|"
                           r"ARTICLE (?:PASSED|FAILED)\b|THIS ARTICLE WAS\b)")
END = re.compile(r"(?i)(?:^|(?<=[.;]))\s*(and\s+you\s+are\s+(hereby\s+)?directed|and\s+you\s+are\s+to\s+give\s+notice|"
                 r"hereof,?\s+fail\s+not|given\s+under\s+our\s+hands|in\s+witness\s+whereof)", re.M)


# "Proposed by: BOARD OF SELECTMEN  Board of Selectmen Recommendation: Support", run together on one line (2018).
RUN_ON = re.compile(r"(?m)^([ \t]*Proposed[ \t]+by[^\n]*?\S)[ \t]+((?:Board of Selectmen|Select Board|Advisory Committee)[ \t]+Recommendat)")


def parse_warrant(body: str) -> list[dict]:
    """Every article of a warrant: number, text, proposed by, the printed recommendations, summary and page."""
    heads = list(ARTICLE.finditer(body))
    out: dict[int, dict] = {}
    for i, h in enumerate(heads):
        end = heads[i + 1].start() if i + 1 < len(heads) else len(body)
        block = body[h.end():end]
        if (e := END.search(block)):
            block = block[:e.start()]
        num = int(h.group(1))
        block = RUN_ON.sub(r"\1\n\2", block)
        prop = PROPOSED.search(block)
        if not prop:
            if num not in out:       # an index line or a reference: keep only if nothing better turns up
                out[num] = {"num": num, "text": clean_block(block)[:4000], "page": page_at(body, h.start()),
                            "proposed_by": None, "recs": [], "summary": None, "weak": True}
            continue
        if num in out and not out[num].get("weak"):
            continue
        text = clean_block(block[:prop.start()]).lstrip(": ").strip()
        rest = block[prop.start():]
        recs = []
        for m in REC_LINE.finditer(rec_lines(rest)):
            label = norm(m.group(1))
            if despace(label) in ("summary",):
                continue
            slug = body_slug(label)
            recs.append({"body": slug or despace(label) or "other", "body_label": label, "quote": norm(m.group(0)),
                         **parse_position(m.group(2))})
        sm = SUMMARY.search(rest)
        after = rest[sm.end():] if sm else ""
        if (mo := AFTER_SUMMARY.search(after)):
            after = after[:mo.start()]
        summary = clean_block(after)[:2000] if sm else None
        out[num] = {"num": num, "text": text[:6000], "page": page_at(body, h.start()),
                    "proposed_by": clean_name(prop.group(1)) or None, "recs": recs, "summary": summary or None}
    return [out[k] for k in sorted(out)]


# ---------------------------------------------------------------- Advisory reports

ADV_A = re.compile(r"Advisory\s+Recommendation\s+for\s+Article\s*(\d{1,3})([^\n]*)", re.I)
ADV_A_VOTE = re.compile(r"voted\s+(\d{1,2})\s*-\s*(\d{1,2})\s*-\s*(\d{1,2})[^.\n]*?(?:\n[^.\n]*?)?\bto\s+(not\s+support|support|"
                        r"not\s+recommend|recommend|oppose|approve|not\s+approve|take\s+no\s+position)", re.I)
ADV_B = re.compile(r"^[ \t]*Art(?:icle|\.)?[ \t]*(\d{1,3})[ \t]*[–—-]+[ \t]*(.+?)[ \t]*\n[ \t]*Recommendation[ \t]*:[ \t]*(.+)$", re.M)
ADV_C_ROW = re.compile(r"^[ \t]*(\d{1,3})[ \t]{2,}(\S.*?)[ \t]{2,}(Not Approve|Approve|ATM|At Town Meeting|Not Support|Support|"
                       r"No Action|No Recommendation|Defer\w*|Postpone\w*)[ \t]*$", re.M | re.I)
BULLET = re.compile(r"^[ \t]*[•●▪][ \t]*(.+(?:\n(?![ \t]*[•●▪o][ \t])(?![ \t]*$)(?!Advisory Recommendation)(?![ \t]*Art).+)*)", re.M)


def _reasons(block: str, limit: int = 3) -> list[str]:
    out = []
    for m in BULLET.finditer(block):
        t = clean_block(m.group(1))
        if len(t) > 12:
            out.append(t[:300])
        if len(out) >= limit:
            break
    return out


def parse_advisory_report(body: str) -> dict[int, dict]:
    """{article: {position, yes, no, abstain, quote, reasons, page, title}} from an Advisory report."""
    found: dict[int, dict] = {}
    if (sec := re.search(r"Recommendation to Town Meeting", body)):          # the closing table (no counts)
        for m in ADV_C_ROW.finditer(body, sec.start()):
            found.setdefault(int(m.group(1)), {**parse_position(m.group(3)), "title": norm(m.group(2)),
                                               "quote": norm(m.group(0)), "reasons": [], "page": page_at(body, m.start())})
    heads_b = list(ADV_B.finditer(body))
    for i, m in enumerate(heads_b):
        nxt = heads_b[i + 1].start() if i + 1 < len(heads_b) else len(body)
        num = int(m.group(1))
        old = found.get(num, {})
        found[num] = {**parse_position(m.group(3)), "title": norm(m.group(2)).strip(" –—-") or old.get("title"),
                      "quote": norm(m.group(0)), "reasons": _reasons(body[m.end():nxt]), "page": page_at(body, m.start())}
    heads_a = list(ADV_A.finditer(body))
    for i, m in enumerate(heads_a):
        nxt = heads_a[i + 1].start() if i + 1 < len(heads_a) else len(body)
        block = body[m.end():nxt]
        v = ADV_A_VOTE.search(block[:1500])
        if not v:
            continue
        word = despace(v.group(4))
        pos = "not_support" if word.startswith("not") or word == "oppose" else \
              "no_position" if word.startswith("takeno") else "support"
        title = norm(m.group(2)).strip(" ():–—-") or found.get(int(m.group(1)), {}).get("title")
        found[int(m.group(1))] = {"position": pos, "position_text": norm(v.group(0))[:200], "yes": int(v.group(1)),
                                  "no": int(v.group(2)), "abstain": int(v.group(3)), "title": title or None,
                                  "quote": norm(m.group(0) + " " + v.group(0))[:400],
                                  "reasons": _reasons(block), "page": page_at(body, m.start())}
    return found


# ---------------------------------------------------------------- what an article is (rules)

MONEY = re.compile(r"\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?")


def first_amount(text: str) -> float | None:
    m = re.search(r"(?:sum|amount)\s+(?:of\s+money\s+)?(?:not\s+to\s+exceed\s+|of\s+)?(\$\s?[\d,]+(?:\.\d{2})?)", text, re.I) \
        or MONEY.search(text)
    if not m:
        return None
    raw = m.group(1) if m.re is not MONEY else m.group(0)
    try:
        v = float(raw.replace("$", "").replace(",", "").strip())
    except ValueError:
        return None
    return v if v >= 100 else None


def classify(text: str, proposed_by: str | None, summary: str | None = None) -> dict:
    """kind, funding, amount, vote required (with why) from the article text, by rules."""
    t = re.sub(r"(\d)\s+,\s*(\d{3})", r"\1,\2", norm(text)).replace("$ ", "$")
    low = t.lower()
    head = low[:500]
    petition = bool(re.search(r"petition|\bet\.?\s*al\b", proposed_by or "", re.I)) or bool(re.search(r"citizens?'? petition", low))
    borrowing = bool(re.search(r"\bborrow(ing)?\b|issue (bonds|notes)", low)) and not re.search(r"anticipation of revenue|rescind", low)
    if re.search(r"zoning (by-?law|code)|chapter 174|§\s*174|section 174", low):
        kind = "zoning_bylaw"
    elif re.search(r"petition the general court|special act|home rule", low):
        kind = "home_rule"
    elif re.search(r"community preservation", low):
        kind = "cpa"
    elif re.search(r"necessary for the (town|water enterprise fund)\W{0,4}s\s*use", head):
        kind = "operating_budget"   # the yearly budget, however the rest of the sentence runs
    elif re.search(r"capital (items|outlay)", head):
        kind = "capital"
    elif re.search(r"use for fiscal year \d{4}|operating budget|to defray the (departmental and incidental )?expenses", head):
        kind = "operating_budget"
    elif borrowing:
        kind = "borrowing"
    elif re.search(r"capital (items|outlay|improvements?|equipment|projects?)", low):
        kind = "capital"
    elif re.search(r"ballot question|debt exclusion|capital outlay expenditure exclusion", low):
        kind = "ballot_question"
    elif re.search(r"(amend|accept|adopt) (a |the )?(general |personnel )?by-?laws?|amend (the )?(town )?code|"
                   r"(amend|change) (chapter|article|section|the definition)|code of the town|change the definition", low):
        kind = "general_bylaw"
    elif re.search(r"accept the provisions of|accept (massachusetts )?general laws|accept g\.?\s?l\.?|accept chapter", low):
        kind = "acceptance"
    elif re.search(r"anticipation of revenue|accept any sum of money|hear (the )?reports|revolving fund|multi-?year contracts?|"
                   r"spending limits?|endorse the acceptance|collective bargaining|economic cost items", low):
        kind = "routine"
    elif re.search(r"purchase|equip|vehicle|replace(ment)?|design|engineering|feasibility|repair|roof", low) \
            and re.search(r"appropriat|transfer|raise", low):
        kind = "capital"
    elif re.search(r"\btransfer (from|the sum|a sum|\$)", low):
        kind = "transfer"
    else:
        kind = "citizen_petition" if petition else "other"

    funding = None
    if borrowing and re.search(r"by borrowing|borrow and appropriate|authorized to borrow|to borrow", low):
        funding = "borrowing"
    elif re.search(r"free cash", low):
        funding = "free_cash"
    elif re.search(r"community preservation", low) and re.search(r"appropriat|transfer|reserve", low):
        funding = "cpa"
    elif re.search(r"stabilization fund", low) and re.search(r"from (the )?.{0,40}stabilization fund", low):
        funding = "stabilization"
    elif borrowing:
        funding = "borrowing"
    elif re.search(r"enterprise fund|retained earnings", low) and re.search(r"appropriat|transfer|raise", low):
        funding = "enterprise"
    elif re.search(r"raise and appropriate", low):
        funding = "tax_levy"
    if funding == "borrowing" and re.search(r"debt exclusion|proposition 2\s?½|2½|exempt", low):
        funding = "debt_exclusion"

    need, why = "majority", None
    if re.search(r"two[- ]thirds|2/3", low):
        need, why = "two_thirds", "The article text says two thirds."
    elif kind == "zoning_bylaw":
        need, why = "two_thirds", ("Zoning bylaw change (G.L. c. 40A §5). Some housing zoning needs only a majority; "
                                   "the moderator's ruling at the meeting wins.")
    elif funding in ("borrowing", "debt_exclusion"):
        need, why = "two_thirds", "Borrowing (G.L. c. 44 §7-8)."
    elif funding == "stabilization" or re.search(r"(to|into) the .{0,40}stabilization fund", low):
        need, why = "two_thirds", "Money into or out of a stabilization fund (G.L. c. 40 §5B)."
    elif re.search(r"eminent domain|take by taking", low):
        need, why = "two_thirds", "Taking land (G.L. c. 40 §14)."
    elif re.search(r"\bacquire\b.{0,120}\b(land|parcel|easements?|property|fee interest)", low):
        need, why = "two_thirds", "Buying or taking land or easements (G.L. c. 40 §14)."
    elif re.search(r"(sell|convey|dispose of).{0,60}(land|parcel|property)", low):
        need, why = "two_thirds", "Selling town land (G.L. c. 40 §15A)."
    if kind == "zoning_bylaw" and re.search(r"mbta communities|multi-?family (zoning|overlay)|accessory dwelling",
                                             re.split(r"as follows|;|:", low[:300])[0] + " " + norm(summary or "").lower()[:200]):
        need, why = "majority", "Housing zoning that state law (Housing Choice, G.L. c. 40A §5) lets pass by a simple majority."

    money = bool(re.search(r"appropriat|transfer|borrow|raise|rescind|expend", low)) and kind != "operating_budget"
    return {"kind": kind, "funding": funding, "amount_usd": first_amount(t) if money else None, "vote_required": need,
            "vote_required_why": why, "petition": petition}


def rule_title(text: str) -> str:
    """'To see if the Town will vote to transfer from Free Cash a sum ... for the purpose of ...' → a short title."""
    t = norm(text)
    t = re.sub(r"^:?\s*To\s+see\s+if\s+the\s+[Tt]own(?:\s+of\s+South\s?borough)?\s+will\s+vote\s*", "", t, flags=re.I)
    t = re.sub(r"^,?\s*(?:pursuant to|in accordance with|under)\b[^;]{0,160}?\s(?=to\s+[a-z])", "", t)
    t = re.sub(r"^(?:to\s+)", "", t).lstrip(", ")
    t = re.sub(r"^([A-Z]) ([a-z]{3,})", r"\1\2", t)
    t = re.split(r";\s|\s+or\s+(?:to\s+)?(?:do|take)\s+(?:or\s+act\s+)?any(?:thing)?\b", t)[0]
    t = t[:1].upper() + t[1:]
    if len(t) > 90:
        cut = t[:90].rsplit(" ", 1)[0]
        t = cut.rstrip(",.;:") + "…"
    return t


# ---------------------------------------------------------------- the town's yaml

def yaml_path(towns_dir: Path, slug: str) -> Path:
    return towns_dir / slug / "town_meetings.yaml"


def read_yaml(towns_dir: Path, slug: str) -> list[dict]:
    p = yaml_path(towns_dir, slug)
    data = yaml.safe_load(p.read_text()) if p.is_file() else None
    return (data or {}).get("town_meetings") or []


OUTCOME_ACTIONS = {"passed", "passed_amended", "failed", "postponed_indefinitely", "tabled", "referred", "passed_over",
                   "withdrawn_motion", "consent", "unknown"}
ARTICLE_KEYS = {"num", "title", "goal_ids", "topic_id", "kind", "vote_required", "vote_required_why", "consent",
                "result", "result_note", "method", "count", "threshold", "certified", "next_steps"}
MEETING_KEYS = {"id", "kind", "title", "date", "sessions", "warrant_doc", "advisory_docs", "minutes_doc", "warrant_url",
                "results_url", "results_note", "moderator", "quorum", "attendance", "attendance_source", "notes", "articles",
                "warrant_pages", "minutes_pages"}


def check_yaml(meetings: list[dict], goal_ids: set[str] | None = None) -> list[str]:
    errs = []
    seen = set()
    for tm in meetings:
        key = tm.get("id")
        if not key or not re.fullmatch(r"(atm|stm)-\d{4}-\d{2}-\d{2}", str(key)):
            errs.append(f"{key}: id must look like atm-2026-04-11 or stm-2026-10-17")
        if key in seen:
            errs.append(f"{key}: listed twice")
        seen.add(key)
        if bad := set(tm) - MEETING_KEYS:
            errs.append(f"{key}: unknown fields {sorted(bad)}")
        for f, doc in (("warrant_pages", "warrant_doc"), ("minutes_pages", "minutes_doc")):
            v = tm.get(f)
            if v is not None and not (isinstance(v, list) and len(v) == 2 and all(isinstance(x, int) for x in v)
                                      and v[0] <= v[1] and tm.get(doc)):
                errs.append(f"{key}: {f} must be [first page, last page] and needs {doc}")
        if tm.get("kind") not in ("annual", "special"):
            errs.append(f"{key}: kind must be annual or special")
        for a in tm.get("articles") or []:
            if bad := set(a) - ARTICLE_KEYS:
                errs.append(f"{key} art {a.get('num')}: unknown fields {sorted(bad)}")
            if a.get("result") and a["result"] not in OUTCOME_ACTIONS:
                errs.append(f"{key} art {a.get('num')}: result must be one of {sorted(OUTCOME_ACTIONS)}")
            if a.get("count") and not re.fullmatch(r"\d+-\d+(-\d+)?", str(a["count"])):
                errs.append(f"{key} art {a.get('num')}: count must look like \"85-80\" or \"85-80-2\" (quoted)")
            if goal_ids is not None and (bad := [g for g in a.get("goal_ids") or [] if g not in goal_ids]):
                errs.append(f"{key} art {a.get('num')}: unknown goal ids {bad}")
    return errs


# ---------------------------------------------------------------- load

SOURCE_RANK = ["warrant", "advisory_report", "board_minutes", "board_meeting", "said_at_town_meeting", "editor"]


def _doc(conn, doc_id: int | None) -> dict | None:
    if not doc_id:
        return None
    return conn.execute(
        """SELECT d.id, d.title, d.url, d.body, COALESCE(d.published_at::date, c.modified_on::date) AS as_of
             FROM documents d LEFT JOIN LATERAL (SELECT modified_on FROM doc_catalog c WHERE c.document_id = d.id
                                                  ORDER BY modified_on DESC NULLS LAST LIMIT 1) c ON true
            WHERE d.id = %s""", (doc_id,)).fetchone()


def _section(doc: dict | None, pages: list[int] | None) -> dict | None:
    """A document narrowed to one meeting's pages of an annual report. Its date is the report's, not the meeting's."""
    if not doc or not pages:
        return doc
    return {**doc, "body": tidy_report(page_range(doc["body"] or "", *pages)), "as_of": None}


def load(conn, town_slug: str, towns_dir: Path, *, only: str | None = None, check_only: bool = False) -> dict:
    """Read every Town Meeting in the yaml: its warrant and Advisory reports (rules), then the hand-kept rows."""
    meetings = read_yaml(towns_dir, town_slug)
    goal_ids = {r["goal_id"] for r in conn.execute("SELECT goal_id FROM goals WHERE town_slug=%s", (town_slug,))}
    errs = check_yaml(meetings, goal_ids or None)
    report: dict[str, Any] = {"errors": errs, "meetings": []}
    if errs or check_only:
        return report
    for tm in meetings:
        if only and tm["id"] != only:
            continue
        report["meetings"].append(_load_one(conn, town_slug, tm, towns_dir))
    if not only:
        keys = [tm["id"] for tm in meetings]
        gone = conn.execute("DELETE FROM town_meetings WHERE town_slug=%s AND NOT (tm_key = ANY(%s)) RETURNING tm_key",
                            (town_slug, keys)).fetchall()
        if gone:
            report["removed"] = [g["tm_key"] for g in gone]
    conn.commit()
    return report


def _load_one(conn, town: str, tm: dict, towns_dir: Path) -> dict:
    key = tm["id"]
    day = tm["date"] if isinstance(tm["date"], date) else date.fromisoformat(str(tm["date"]))
    sessions = [d if isinstance(d, date) else date.fromisoformat(str(d)) for d in (tm.get("sessions") or [day])]
    warrant = _section(_doc(conn, tm.get("warrant_doc")), tm.get("warrant_pages"))
    advisory = [d for d in (_doc(conn, i) for i in tm.get("advisory_docs") or []) if d]
    out: dict[str, Any] = {"key": key, "warnings": []}
    for f, v in (("warrant_doc", tm.get("warrant_doc")), ("minutes_doc", tm.get("minutes_doc"))):
        if v and not _doc(conn, v):
            out["warnings"].append(f"{f} {v} not in documents")

    conn.execute(
        """INSERT INTO town_meetings (town_slug, tm_key, kind, title, meeting_date, session_dates, warrant_doc_id,
                                      advisory_doc_ids, minutes_doc_id, warrant_url, results_url, moderator, quorum,
                                      attendance, attendance_source, notes, updated_at)
           VALUES (%(t)s, %(k)s, %(kind)s, %(title)s, %(day)s, %(sessions)s, %(w)s, %(adv)s, %(min)s, %(wurl)s, %(rurl)s,
                   %(mod)s, %(quorum)s, %(att)s, %(att_src)s, %(notes)s, now())
           ON CONFLICT (town_slug, tm_key) DO UPDATE SET kind=EXCLUDED.kind, title=EXCLUDED.title,
             meeting_date=EXCLUDED.meeting_date, session_dates=EXCLUDED.session_dates, warrant_doc_id=EXCLUDED.warrant_doc_id,
             advisory_doc_ids=EXCLUDED.advisory_doc_ids, minutes_doc_id=EXCLUDED.minutes_doc_id,
             warrant_url=EXCLUDED.warrant_url, results_url=EXCLUDED.results_url, moderator=EXCLUDED.moderator,
             quorum=EXCLUDED.quorum, attendance=EXCLUDED.attendance, attendance_source=EXCLUDED.attendance_source,
             notes=EXCLUDED.notes, updated_at=now()""",
        {"t": town, "k": key, "kind": tm["kind"], "title": tm.get("title") or
         ("Annual Town Meeting" if tm["kind"] == "annual" else "Special Town Meeting"), "day": day, "sessions": sessions,
         "w": warrant["id"] if warrant else None, "adv": [d["id"] for d in advisory],
         "min": tm.get("minutes_doc") if tm.get("minutes_doc") and _doc(conn, tm.get("minutes_doc")) else None,
         "wurl": tm.get("warrant_url") or (warrant or {}).get("url"), "rurl": tm.get("results_url"),
         "mod": tm.get("moderator"), "quorum": tm.get("quorum", 100), "att": tm.get("attendance"),
         "att_src": tm.get("attendance_source"), "notes": norm(tm.get("notes") or tm.get("results_note")) or None})

    # rules rows are rebuilt every load; agent rows stay
    conn.execute("DELETE FROM tm_recommendations WHERE town_slug=%s AND tm_key=%s AND by IN ('rules','human')", (town, key))
    conn.execute("DELETE FROM tm_outcomes WHERE town_slug=%s AND tm_key=%s AND by = 'human'", (town, key))

    arts = parse_warrant(warrant["body"] or "") if warrant else []
    weak = [a["num"] for a in arts if a.get("weak")]
    if weak:
        out["warnings"].append(f"articles with no 'Proposed by' block (kept from the header only): {weak}")
    adv_found = [(d, parse_advisory_report(d["body"] or "")) for d in advisory]
    nums = sorted({a["num"] for a in arts} | {n for _, f in adv_found for n in f})
    if arts and (missing := sorted(set(range(1, max(nums) + 1)) - {a["num"] for a in arts})):
        out["warnings"].append(f"warrant numbering has gaps: {missing}")
    by_num = {a["num"]: a for a in arts}
    adv_title = {n: f.get("title") for _, found in adv_found for n, f in found.items() if f.get("title")}

    for n in nums:
        a = by_num.get(n) or {"num": n, "text": None, "page": None, "proposed_by": None, "recs": [], "summary": None}
        info = classify(" ".join(filter(None, [a["text"], a["summary"]])), a["proposed_by"], a["summary"]) if a["text"] \
            else {"kind": "other", "funding": None, "amount_usd": None, "vote_required": "majority",
                  "vote_required_why": None, "petition": False}
        title, title_by = (adv_title[n], "advisory_report") if adv_title.get(n) else \
                          (rule_title(a["text"]), "rules") if a["text"] else (f"Article {n}", "rules")
        conn.execute(
            """INSERT INTO tm_articles (town_slug, tm_key, num, title, title_by, warrant_text, warrant_summary,
                                        warrant_doc_id, warrant_page, proposed_by, proposed_by_body, petition, kind,
                                        amount_usd, funding, vote_required, vote_required_why, vote_required_by,
                                        topic_id, goal_ids, consent, by, updated_at)
               VALUES (%(t)s, %(k)s, %(n)s, %(title)s, %(title_by)s, %(text)s, %(summary)s, %(doc)s, %(page)s,
                       %(prop)s, %(prop_body)s, %(petition)s, %(kind)s, %(amount)s, %(funding)s, %(need)s, %(why)s, 'rules',
                       NULL, '{}', false, 'rules', now())
               ON CONFLICT (town_slug, tm_key, num) DO UPDATE SET
                 title = CASE WHEN tm_articles.title_by = 'agent' THEN tm_articles.title ELSE EXCLUDED.title END,
                 title_by = CASE WHEN tm_articles.title_by = 'agent' THEN tm_articles.title_by ELSE EXCLUDED.title_by END,
                 warrant_text=EXCLUDED.warrant_text, warrant_summary=EXCLUDED.warrant_summary,
                 warrant_doc_id=EXCLUDED.warrant_doc_id, warrant_page=EXCLUDED.warrant_page,
                 proposed_by=EXCLUDED.proposed_by, proposed_by_body=EXCLUDED.proposed_by_body, petition=EXCLUDED.petition,
                 kind=EXCLUDED.kind, amount_usd=EXCLUDED.amount_usd, funding=EXCLUDED.funding,
                 vote_required = CASE WHEN tm_articles.vote_required_by = 'agent' THEN tm_articles.vote_required ELSE EXCLUDED.vote_required END,
                 vote_required_why = CASE WHEN tm_articles.vote_required_by = 'agent' THEN tm_articles.vote_required_why ELSE EXCLUDED.vote_required_why END,
                 vote_required_by = CASE WHEN tm_articles.vote_required_by = 'agent' THEN 'agent' ELSE 'rules' END,
                 topic_id=NULL, goal_ids='{}', consent=false, by='rules', updated_at=now()""",
            {"t": town, "k": key, "n": n, "title": title, "title_by": title_by, "text": a["text"], "summary": a["summary"],
             "doc": warrant["id"] if warrant and a["text"] else None, "page": a["page"], "prop": a["proposed_by"],
             "prop_body": body_slug(a["proposed_by"] or "") if a["proposed_by"] else None, "petition": info["petition"],
             "kind": info["kind"], "amount": info["amount_usd"], "funding": info["funding"], "need": info["vote_required"],
             "why": info["vote_required_why"]})
        for r in a["recs"]:
            _rec(conn, town, key, n, r, "warrant", warrant, a["page"])
        printed = {r["body"]: r for r in a["recs"]}
        for d, found in adv_found:
            if (f := found.get(n)):
                w = printed.get("advisory")
                if f["yes"] is None and w and w["position"] == f["position"]:
                    continue
                _rec(conn, town, key, n, {**f, "body": "advisory", "body_label": "Advisory Committee"},
                     "advisory_report", d, f.get("page"))

    minutes = _section(_doc(conn, tm.get("minutes_doc")), tm.get("minutes_pages"))
    if minutes:
        out["minutes_results"], mw = _load_minutes(conn, town, key, minutes, set(nums),
                                                  by_summary=not tm.get("minutes_pages"))
        out["warnings"] += [f"minutes: {w}" for w in mw]
    hand = _apply_hand(conn, town, key, tm, set(nums))
    out["warnings"] += hand
    out["warnings"] += [f"money: {w}" for w in tm_money.apply(conn, town, towns_dir, tm)]
    rows = conn.execute(
        """SELECT count(*) AS articles,
                  (SELECT count(*) FROM tm_recommendations r WHERE r.town_slug=%(t)s AND r.tm_key=%(k)s) AS recs,
                  (SELECT count(*) FROM tm_recommendations r WHERE r.town_slug=%(t)s AND r.tm_key=%(k)s AND r.yes IS NOT NULL) AS counted,
                  (SELECT count(*) FROM tm_outcomes o WHERE o.town_slug=%(t)s AND o.tm_key=%(k)s) AS outcomes
             FROM tm_articles WHERE town_slug=%(t)s AND tm_key=%(k)s""", {"t": town, "k": key}).fetchone()
    out.update(rows)
    out["warrant_doc"] = warrant["id"] if warrant else None
    out["advisory_docs"] = {d["id"]: len(f) for d, f in adv_found}
    return out


def _rec(conn, town, key, num, r, source_kind, doc, page):
    if r["yes"] is not None and r["yes"] + r["no"] + (r["abstain"] or 0) > 12:
        return
    conn.execute(
        """INSERT INTO tm_recommendations (town_slug, tm_key, num, body, body_label, position, position_text, yes, no,
                                           abstain, as_of, source_kind, doc_id, page, quote, reasons, by)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'rules')
           ON CONFLICT DO NOTHING""",
        (town, key, num, r["body"], r.get("body_label"), r["position"], r.get("position_text"), r["yes"], r["no"],
         r["abstain"], doc.get("as_of") if doc else None, source_kind, doc["id"] if doc else None, page,
         r.get("quote"), Jsonb(r.get("reasons") or [])))


def _apply_hand(conn, town: str, key: str, tm: dict, known: set[int]) -> list[str]:
    warns = []
    for a in tm.get("articles") or []:
        n = int(a["num"])
        if n not in known:
            conn.execute(
                """INSERT INTO tm_articles (town_slug, tm_key, num, title, title_by, by) VALUES (%s,%s,%s,%s,'human','human')
                   ON CONFLICT DO NOTHING""", (town, key, n, a.get("title") or f"Article {n}"))
            warns.append(f"article {n} is only in the yaml (no warrant or report has it)")
        sets, vals = [], {"t": town, "k": key, "n": n}
        if a.get("title"):
            sets += ["title=%(title)s", "title_by='human'"]
            vals["title"] = norm(a["title"])
        for f in ("topic_id", "kind", "vote_required_why"):
            if a.get(f):
                sets.append(f"{f}=%({f})s")
                vals[f] = a[f]
        if a.get("vote_required"):
            sets += ["vote_required=%(vote_required)s", "vote_required_by='human'"]
            vals["vote_required"] = a["vote_required"]
        if "goal_ids" in a:
            sets.append("goal_ids=%(goal_ids)s")
            vals["goal_ids"] = a.get("goal_ids") or []
        if "consent" in a:
            sets.append("consent=%(consent)s")
            vals["consent"] = bool(a["consent"])
        if sets:
            conn.execute(f"UPDATE tm_articles SET {', '.join(sets)}, updated_at=now() "
                         "WHERE town_slug=%(t)s AND tm_key=%(k)s AND num=%(n)s", vals)
        steps = Jsonb([{**x, "date": str(x["date"])} if x.get("date") else x for x in a.get("next_steps") or []])
        if not a.get("result") and (a.get("result_note") or a.get("next_steps")):
            # a note or next steps on top of the result the minutes give
            hit = conn.execute(
                """UPDATE tm_outcomes SET note = NULLIF(concat_ws(' ', note, %s::text), ''),
                          next_steps = CASE WHEN %s::boolean THEN %s::jsonb ELSE next_steps END
                    WHERE town_slug=%s AND tm_key=%s AND num=%s AND source_kind='minutes' RETURNING num""",
                (norm(a.get("result_note")) or None, bool(a.get("next_steps")), steps, town, key, n)).fetchall()
            if not hit:
                warns.append(f"article {n}: result_note / next_steps given but no result to attach them to (add result)")
        if a.get("result"):
            got = conn.execute("SELECT action FROM tm_outcomes WHERE town_slug=%s AND tm_key=%s AND num=%s AND source_kind='minutes'",
                               (town, key, n)).fetchone()
            if got and got["action"] != a["result"]:
                warns.append(f"article {n}: the yaml says {a['result']}, the clerk's minutes say {got['action']}")
            cnt = [int(x) for x in str(a.get("count") or "").split("-") if x] + [None, None, None]
            conn.execute(
                """INSERT INTO tm_outcomes (town_slug, tm_key, num, seq, source_kind, action, method, yes, no, abstain,
                                            threshold, certified, doc_id, next_steps, note, by)
                   VALUES (%s,%s,%s,1,'editor',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'human')""",
                (town, key, n, a["result"], a.get("method"), cnt[0], cnt[1], cnt[2] if a.get("count") else None,
                 a.get("threshold"), bool(a.get("certified")),
                 tm.get("minutes_doc") if a.get("certified") and _doc(conn, tm.get("minutes_doc")) else None,
                 steps, norm(a.get("result_note")) or None))
    return warns


# ---------------------------------------------------------------- the Town Clerk's minutes (step 3)

# A statement in the minutes' result region starts with one of these; following lines continue it.
# "AMENDMENT", "SECOND AMENDMENT", and the clerk's "AMENDENT".
_AMENDMENT = r"(?:(?:first|second|third|fourth|fifth|sixth)\s+)?amendm?ent"
STMT = re.compile(r"^[ \t]*(motion\b|main\s+motion|original\s+motion|" + _AMENDMENT + r"|a\s+motion\s+was|this\s+article\s+was|"
                  r"(?-i:(?:THE )?ARTICLE (?:AS [A-Z ]+ )?(?:PASSED|FAILED)\b)|"
                  r"(?-i:(?:PASSED|FAILED|INDEFINITELY POSTPONED)[ \t]*[–—-])|(?:the\s+)?article\s+was\s+not\s+moved|the\s+moderator\s+declared)", re.I)
VOTE_COUNT = re.compile(r"(?:yes|yeas?|ayes?|favor|in\s+favor)\s*[:–—-]?\s*(\d{1,4})\W{1,4}(?:no|nays?|opposed|against)\s*[:–—-]?\s*"
                        r"(\d{1,4})", re.I)
# The same counts written number first: "83 AYE, 82 NAY", "80 in favor, 54 opposed".
COUNT_FIRST = re.compile(r"(\d{1,4})\s*(?:ayes?|yeas?|yes|in\s+favor)\b\W{1,6}(\d{1,4})\s*(?:nays?|no|opposed|against)\b", re.I)
# Motions about the meeting itself, not the article above them: their "passed" or "failed" is not the article's result.
PROCEDURAL = re.compile(r"move\s+the\s+question|previous\s+question|to\s+dispense|to\s+(adjourn|dissolve|recess|reconvene|advance|"
                        r"reorder|waive|suspend|combine\s+discussion)|rules\s+be\s+suspended|we\s+suspend\s+the\s+rules|"
                        r"articles?\s+[\d,\s&and]{1,30}\bforward|out\s+of\s+order|to\s+(allow|permit)\b.{0,80}\b(speak|address)|"
                        r"non-held\s+budgets|bring\s+article|to\s+combine\s+articles|following\s+articles|matters\s+contained\s+in|reconsider", re.I)
# A ruling that doesn't say what it rules on: it answers the motion before it.
BARE = re.compile(r"(?i)^\s*(?:the\s+)?(?:main\s+)?(?:motion|amendment)\s*:?\s*(?:passe[sd]|passed|failed|fails|carried|defeated)\b")
# A motion that disposes of the whole article if it passes. It may be moved as a "motion" or as an "amendment".
# The clerk's spellings vary: "INDEFINTELY POSPONE", "IDEFINITELY POSTPONE", "INDEFINTIELY POSTPONE".
DISPOSE = ((re.compile(r"(?i)\bin?def\w{2,8}ly\s+post?pon|postpone[ds]?\s+indefinitely"), "postponed_indefinitely"),
           (re.compile(r"(?i)(?:motion\s+(?:made\s*:?\s*)?to\s+refer\b|article\b.{0,30}\bbe\s+referred\b)"), "referred"))
RULED = re.compile(r"(?i)\bpass(?:ed|es)\b|\bcarried\b|\bfail(?:ed|s)?\b|\bdefeated\b")


# Where an article's rulings end inside its block: the night adjourns, the clerk attests, or a note on the order taken.
SESSION_END = re.compile(r"(?i)at\s*\d{1,2}:\d{2}[\s\S]{0,90}?(?:dissolve|adjourn)|a\s+motion\s+was\s+made\s+to\s+adjourn|"
                         r"true\s+cop\s*y\s+at|\(\s*article\s+\d+\s+was\s+voted")


def vote_count(s: str) -> tuple[int, int] | None:
    m = VOTE_COUNT.search(s) or COUNT_FIRST.search(s)
    return (int(m.group(1)), int(m.group(2))) if m else None


AG = re.compile(r"Approved\s+by\s+the\s+Attorney\s+General\s+on\s+([A-Z][a-z]+\s+\d{1,2},\s*\d{4})")
HELD = re.compile(r"\[\s*These\s+budgets\s+were\s+held\s*:\s*([^\]]+?)\.?\s*\]", re.I)
ATTEND = re.compile(r"(\d{2,4})\s+(?:registered\s+)?voters\s+(?:attended|were\s+checked\s+in|checked\s+in)", re.I)
MODERATOR = re.compile(r"Moderator\s+((?:[A-Z][\w.]*\s+){1,3}[A-Z][a-z]+)\s+called", re.M)
CLOSE = re.compile(r"^[ \t]*(?:the\s+)?motion\s+to\s+(?:dissolve|adjourn)", re.I | re.M)
# One motion for several articles: "That the following articles be combined for one vote and to pass them: Articles 2, 3, 4."
BATCH = re.compile(r"(?is)\b(?:following\s+articles|matters\s+contained\s+in\s+articles?)\b(.{0,400}?)(?=\n[ \t]*ARTICLE[ \t]+\d+[ \t]*:|"
                   r"\bMOTION\s+PASSED\b|\bMOTION\s+FAILED\b|\Z)")


def batch_motions(body: str) -> dict[int, tuple[str, str, int]]:
    """{article: (action, the motion's words, offset)} for motions that dispose of several articles at once."""
    out: dict[int, tuple[str, str, int]] = {}
    for m in BATCH.finditer(body):
        words = norm(body[max(0, body.rfind("\n", 0, m.start())): m.end()])
        low = words.lower()
        action = ("referred" if re.search(r"\bbe\s+referred\b", low) else
                  "postponed_indefinitely" if re.search(r"postponed?\s+indefinitely|indefinitely\s+postpone", low) else
                  "consent" if re.search(r"consent|one\s+vote|combined|pass\s+them", low) else None)
        if not action:
            continue
        listed = PAGE.sub(" ", m.group(1))
        listed = listed.split(":", 1)[1] if ":" in listed else listed
        listed = re.split(r"(?i)\bbe\s+(?:postponed|passed|combined|referred|indefinitely)|\bMOTION\b|\bArticle \d+ was\b", listed)[0]
        for a, b in re.findall(r"(\d{1,2})(?:\s*(?:-|–|through)\s*(\d{1,2}))?", listed):
            for n in range(int(a), int(b or a) + 1):
                out[n] = (action, words[:400], m.start())
    return out


def _threshold(s: str) -> str | None:
    s = s.lower()
    if re.search(r"2\s*/\s*3|two[\s-]*thirds", s):
        return "two_thirds"
    if re.search(r"4\s*/\s*5|four[\s-]*fifths", s):
        return "four_fifths"
    if re.search(r"9\s*/\s*10|nine[\s-]*tenths", s):
        return "nine_tenths"
    return "majority" if re.search(r"\bmajority\b", s) else None


def _method(s: str) -> str | None:
    s = s.lower()
    for pat, m in ((r"clicker|electronic", "clicker"), (r"secret\s+ballot", "secret_ballot"), (r"standing", "standing_count"),
                   (r"hand\s+count|show\s+of\s+hands|counted\s+hands", "show_of_hands"), (r"unanimous", "unanimous"),
                   (r"voice\s+vote", "voice")):
        if re.search(pat, s):
            return m
    return None


def _verdict(s: str) -> str | None:
    low = s.lower()
    if re.search(r"not\s+moved|passed\s+over", low):
        return "passed_over"
    if "consent list" in low and re.search(r"\bpass", low):
        return "consent"
    if re.search(r"\bwithdr[ae]wn?\b", low):
        return "withdrawn_motion"
    # a motion to postpone (or refer) that passes disposes of the article; one that fails leaves it open.
    # "INDEFINITELY POSTPONED - COMBINED LIST" is itself the ruling.
    for pat, action in DISPOSE:
        if pat.search(low):
            if re.search(r"\bfail(?:ed|s)?\b|\bdefeated\b", low):
                return None
            ruled = RULED.search(low) or re.search(r"postponed\s*[–—-]|was\s+(indefinitely\s+)?postponed|be\s+referred", low)
            return action if ruled else None
    if re.search(r"\btabled\b", low):
        return "tabled"
    if re.search(r"\bfail(?:ed|s)?\b|\bdefeated\b", low):
        return "failed"
    if re.search(r"\bpass(?:ed|es)\b|\bcarried\b|\badopted\b", low):
        return "passed"
    return None


def _statements(region: str) -> list[tuple[int, str]]:
    """Split a result region into statements (offset, normalized text): each starts at a Motion / Amendment line."""
    out: list[list] = []
    pos = 0
    # "MAIN MOTION AS AMENDEDPASSED", and a second ruling on the same line as an amendment's
    region = re.sub(r"(?i)amended(?=passed|failed)", "amended ", region)
    region = re.sub(r"(?<=[.])[ \t]+(?=(?:MAIN )?MOTION AS AMENDED\b)", "\n", region)
    for line in region.splitlines(keepends=True):
        if PAGE.match(line) or re.match(r"^\s*(Report of the Southborough Town Clerk|Minutes of the .*Town Meeting|"
                                         r"[A-Z][a-z]+ \d{1,2}, ?20\s*\d\s*\d?|ATM .*\.docx.*|STM .*\.docx.*|\d{1,3})\s*$", line):
            pos += len(line)
            continue
        if STMT.match(line) or not out:
            out.append([pos, line])
        else:
            out[-1][1] += " " + line
        pos += len(line)
    return [(o, norm(t)) for o, t in out]


def parse_minutes(body: str, summaries: dict[int, str] | None = None) -> tuple[dict[int, dict], dict, list[str]]:
    """Each article's result from the Town Clerk's minutes, by rules.

    Returns ({num: outcome}, meeting facts {attendance, moderator}, warnings). An outcome has action, method, yes, no,
    threshold, declared (the clerk's words), motion, motion_differs, amendments, note and page. `summaries` (the warrant's
    summary per article) decides which article a block belongs to when a heading is missing from the text layer (a
    blank page): the block's printed Summary is matched against the warrant's.
    """
    summaries = summaries or {}
    warns: list[str] = []
    facts: dict[str, Any] = {}
    head = body[:3000]
    if (m := ATTEND.search(head)):
        facts["attendance"] = int(m.group(1))
    if (m := MODERATOR.search(norm(head))):
        facts["moderator"] = m.group(1).strip()
    # cut at the closing motion after the last article; an adjournment between two nights is not the end
    last_head = max((h.start() for h in ARTICLE.finditer(body)), default=0)
    if (c := CLOSE.search(body, last_head)):
        body = body[:c.start()]
    batched = batch_motions(body)
    heads = list(ARTICLE.finditer(body))
    sum_key = {n: despace(s)[:60] for n, s in summaries.items() if s and len(despace(s)) >= 30}
    out: dict[int, dict] = {}
    for i, h in enumerate(heads):
        num = int(h.group(1))
        block = body[h.end():heads[i + 1].start() if i + 1 < len(heads) else len(body)]
        prop = PROPOSED.search(block)
        sm = SUMMARY.search(block, prop.end() if prop else 0)
        if sm and sum_key:
            printed = despace(block[sm.end():sm.end() + 400])[:60]
            owner = next((n for n, k in sum_key.items() if printed[:40] and (k.startswith(printed[:40]) or printed.startswith(k[:40]))), None)
            if owner is not None and owner != num:
                warns.append(f"the result under Article {num}'s heading belongs to Article {owner} (matched by its "
                             f"summary); Article {num}'s own result is missing from the text, probably on a page with "
                             f"no text layer (page {page_at(body, h.start() + sm.start())} or before)")
                num = owner
        start = (sm.end() if sm else prop.end() if prop else 0)
        first = re.search(r"(?m)^[ \t]*(?:(?i:motion\b|main\s+motion|amendment|this\s+article\s+was|a\s+motion\s+was)|"
                          r"(?:THE )?ARTICLE (?:AS [A-Z ]+ )?(?:PASSED|FAILED)\b|(?:PASSED|FAILED|INDEFINITELY POSTPONED)[ \t]*[–—-]|"
                          r"(?i:(?:the\s+)?article\s+was\s+not\s+moved))", block[start:])
        if not first:
            warns.append(f"Article {num}: no motion or result found in the minutes")
            continue
        region = block[start + first.start():]
        if (end := SESSION_END.search(region)):
            region = region[:end.start()]
        stmts = _statements(region)
        main: tuple[int, str, str] | None = None
        motion: str | None = None
        amendments: list[dict] = []
        pending: dict | None = None
        skip_bare = False           # the next bare ruling answers a procedural motion
        disposing: str | None = None    # a motion to postpone or refer is waiting for its ruling
        disposed = False
        for off, st in stmts:
            low = st.lower()
            v = _verdict(st)
            if PROCEDURAL.search(low):
                skip_bare = not RULED.search(low)
                continue
            if skip_bare:
                skip_bare = False
                if BARE.match(st):
                    continue
            moved = next((a for pat, a in DISPOSE if pat.search(low)), None)
            if moved and not v:
                disposing = None if RULED.search(low) else moved
                pending = None
                continue
            if disposing:
                was, disposing = disposing, None
                if BARE.match(st):
                    if v == "passed":
                        main, disposed = (off, st, was), True
                    continue
            if moved and v:
                main, disposed = (off, st, v), True
                continue
            if disposed:
                continue
            is_amend = bool(re.match(_AMENDMENT, low)) or bool(re.search(r"\bto\s+amend\b", low)) and "as amended" not in low
            if is_amend:
                what = re.sub(r"^(" + _AMENDMENT + r"\s*#?\s*\d*\s*(made)?\s*:?|a\s+motion\s+was\s+made|motion\s+to\s+amend[^:]*?(?=passed|failed))\s*",
                              "", st, flags=re.I)
                what = re.sub(r"\s*\b(passed|failed)\b.*$", "", what, flags=re.I).strip(" .:")
                if v in ("passed", "failed"):
                    a = pending if pending and (not what or len(what) < 15) else {"what": what[:400] or None}
                    c = vote_count(st)
                    a.update(result=v, method=_method(st), yes=c[0] if c else None, no=c[1] if c else None)
                    amendments.append(a)
                    pending = None
                else:
                    pending = {"what": what[:400] or None}
                continue
            if v:
                main = (off, st, v)
                if motion is None and low.startswith("motion") and not re.match(r"motion\s*:?\s*to\s+move\s+and\s+pass\s+(all|budget)", low):
                    motion = st
            elif low.startswith("motion") and motion is None:
                motion = st
        if pending:
            amendments.append({**pending, "result": None, "method": None, "yes": None, "no": None})
        if not main:
            warns.append(f"Article {num}: the minutes give no result")
            continue
        off, st, v = main
        c = vote_count(st)
        mtext = re.sub(r"^motion\s*[:|]?\s*", "", motion or "", flags=re.I)
        mtext = re.sub(r"\s*\b(passed|failed)\b.*$", "", mtext, flags=re.I).strip(" .") or None
        as_printed = bool(mtext and re.search(r"as\s+(printed|stated|written)\s+in\s+the\s+warrant", mtext, re.I)) or v in ("consent", "passed_over")
        action = v
        # a change made to an amendment is not a change to the article
        real = [a for a in amendments if a.get("result") == "passed" and not re.search(r"(?i)to\s+amend\s+(?:the\s+)?amendment", a.get("what") or "")]
        if v == "passed" and (real or re.search(r"(?i)\b(?:as|with)\s+amend\w*", st)):
            action = "passed_amended"
        notes = []
        if (hm := HELD.search(block)):
            notes.append(f"Budgets held for a separate vote: {norm(hm.group(1))}; each passed." if all(
                "passed" in x[1].lower() for x in stmts if re.search(r"budget\s+\d", x[1], re.I)) else
                f"Budgets held for a separate vote: {norm(hm.group(1))}.")
        if any(a.get("result") == "passed" for a in amendments) and action == "failed":
            notes.append("Amended at the meeting, then failed.")
        if action == "failed" and c and c[0] > c[1] and _threshold(st) in ("two_thirds", "four_fifths", "nine_tenths"):
            notes.append("A majority voted yes, short of the " + {"two_thirds": "two thirds", "four_fifths": "four fifths",
                                                                   "nine_tenths": "nine tenths"}[_threshold(st)] + " needed.")
        failed_amend = [a for a in amendments if a.get("result") == "failed"]
        if failed_amend and action in ("passed", "failed"):
            notes.append(f"{len(failed_amend)} amendment{'s' if len(failed_amend) > 1 else ''} failed.")
        if (ag := AG.search(region)):
            notes.append(f"Approved by the Attorney General on {norm(ag.group(1))}.")
        declared = None
        if (d := re.search(r"(?:by\s+)?(moderator\s+declared[^.;(]*|\d/\d\s+majority[^.;(]*)", st, re.I)):
            declared = norm(d.group(1))
        out[num] = {
            "action": action, "method": _method(st), "yes": c[0] if c else None, "no": c[1] if c else None,
            "threshold": _threshold(st), "declared": declared,
            "motion": (mtext[:1500] if mtext and not as_printed else mtext),
            "motion_differs": not as_printed and bool(mtext),
            "amendments": amendments, "note": " ".join(notes) or None, "page": page_at(body, h.end() + start + first.start() + off),
            "statement": st[:400],
        }
    for num, (action, words, pos) in batched.items():
        o = out.get(num)
        # a bare "Motion passed." printed after the last article of a combined motion belongs to the combined motion
        if o is None or (action != "consent" and o["action"] == "passed" and not o["motion"] and not o["declared"]
                         and o["yes"] is None):
            out[num] = {"action": action, "method": _method(words), "yes": None, "no": None, "threshold": _threshold(words),
                        "declared": None, "motion": None, "motion_differs": False, "amendments": [],
                        "note": "Voted together with other articles in one motion.", "page": page_at(body, pos),
                        "statement": words}
            warns = [w for w in warns if not w.startswith(f"Article {num}:")]
    return out, facts, warns


def _load_minutes(conn, town: str, key: str, doc: dict, known: set[int],
                  by_summary: bool = True) -> tuple[int, list[str]]:
    # by_summary repairs a heading lost on a blank page of the minutes. Not for an annual report, where the warrant text
    # and the minutes are the same page and look-alike articles ("return the unused funds ...") would be swapped.
    summaries = {} if not by_summary else {r["num"]: r["warrant_summary"] for r in conn.execute(
        "SELECT num, warrant_summary FROM tm_articles WHERE town_slug=%s AND tm_key=%s", (town, key)).fetchall()}
    found, facts, warns = parse_minutes(doc["body"] or "", summaries)
    conn.execute("DELETE FROM tm_outcomes WHERE town_slug=%s AND tm_key=%s AND source_kind='minutes' AND by='rules'", (town, key))
    n_ok = 0
    for n, o in found.items():
        if n not in known:
            warns.append(f"the minutes have Article {n}, which isn't in the warrant")
            continue
        conn.execute(
            """INSERT INTO tm_outcomes (town_slug, tm_key, num, seq, source_kind, action, motion, motion_differs, amendments,
                                        method, yes, no, threshold, declared, certified, doc_id, page, note, by)
               VALUES (%s,%s,%s,1,'minutes',%s,%s,%s,%s,%s,%s,%s,%s,%s,true,%s,%s,%s,'rules')
               ON CONFLICT (town_slug, tm_key, num, seq, source_kind) DO NOTHING""",
            (town, key, n, o["action"], o["motion"], o["motion_differs"], Jsonb(o["amendments"]), o["method"], o["yes"],
             o["no"], o["threshold"], o["declared"], doc["id"], o["page"], o["note"]))
        n_ok += 1
    if (missing := sorted(known - set(found))):
        warns.append(f"no result in the minutes for articles {missing}")
    if facts:
        conn.execute("""UPDATE town_meetings SET attendance = COALESCE(attendance, %s),
                               attendance_source = CASE WHEN attendance IS NULL AND %s::int IS NOT NULL THEN 'minutes' ELSE attendance_source END,
                               moderator = COALESCE(moderator, %s) WHERE town_slug=%s AND tm_key=%s""",
                     (facts.get("attendance"), facts.get("attendance"), facts.get("moderator"), town, key))
    return n_ok, warns


# ---------------------------------------------------------------- listing / discovery

def listing(conn, town_slug: str, key: str | None = None) -> list[dict]:
    """Articles with their current recommendation per board (latest source) and outcome, for the CLI and checks."""
    arts = conn.execute(
        """SELECT a.tm_key, a.num, a.title, a.kind, a.amount_usd, a.funding, a.vote_required, a.proposed_by, a.goal_ids
             FROM tm_articles a WHERE a.town_slug=%s AND (%s::text IS NULL OR a.tm_key=%s) ORDER BY a.tm_key DESC, a.num""",
        (town_slug, key, key)).fetchall()
    recs = conn.execute(
        """SELECT tm_key, num, body, position, yes, no, abstain, source_kind FROM tm_recommendations
            WHERE town_slug=%s AND (%s::text IS NULL OR tm_key=%s)""", (town_slug, key, key)).fetchall()
    outs = conn.execute("SELECT tm_key, num, action FROM tm_outcomes WHERE town_slug=%s AND (%s::text IS NULL OR tm_key=%s) "
                        "ORDER BY certified DESC", (town_slug, key, key)).fetchall()
    cur: dict[tuple, dict] = {}
    for r in sorted(recs, key=lambda r: SOURCE_RANK.index(r["source_kind"])):
        cur[(r["tm_key"], r["num"], r["body"])] = r
    res = []
    for a in arts:
        rs = {b: (f"{r['position']}" + (f" {r['yes']}-{r['no']}-{r['abstain'] or 0}" if r["yes"] is not None else "")
                  + f" [{r['source_kind']}]")
              for (k, n, b), r in cur.items() if k == a["tm_key"] and n == a["num"]}
        o = next((o for o in outs if o["tm_key"] == a["tm_key"] and o["num"] == a["num"]), None)
        res.append({**a, "amount_usd": float(a["amount_usd"]) if a["amount_usd"] is not None else None,
                    "recs": rs, "outcome": o["action"] if o else None})
    return res


def discover(conn, town_slug: str) -> list[dict]:
    """Town Meeting sessions and the documents whose first pages name their date: a starting point for the yaml."""
    sessions = conn.execute(
        """SELECT m.id, m.meeting_date FROM meetings m JOIN boards b ON b.id=m.board_id
            WHERE m.town_slug=%s AND b.slug='town-meeting' ORDER BY m.meeting_date""", (town_slug,)).fetchall()
    docs = conn.execute(
        r"""SELECT d.id, d.title, left(d.body, 6000) AS head FROM documents d
             WHERE d.town_slug=%s AND d.kind <> 'transcript' AND d.body IS NOT NULL
               AND (d.title ~* 'warrant|town meeting|advisory.*report|report to .*town meeting')""",
        (town_slug,)).fetchall()
    out = []
    for s in sessions:
        d = s["meeting_date"]
        pat = re.compile(rf"{d.strftime('%B')}\s+{d.day},?\s+{d.year}")
        hits = [{"doc": x["id"], "title": x["title"]} for x in docs if pat.search(norm(x["head"]))]
        out.append({"meeting_id": s["id"], "date": str(d), "documents": hits})
    return out
