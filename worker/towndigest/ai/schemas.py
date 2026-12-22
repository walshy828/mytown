"""Output schemas for AI summaries. The same schemas are used by every provider and by Claude Desktop
imports, so summaries from any source look identical to the app.

All fields are required (use null / empty list when unknown) so the schema works with strict
structured-output modes (Claude, OpenAI) as well as Gemini.
"""
from __future__ import annotations

import copy
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

PROMPT_VERSION = "m5-2026-12-07"

Category = Literal["must_know", "money", "attention", "nice"]
TaxLevel = Literal["none", "low", "medium", "high", "unknown"]
DecisionStatus = Literal["none", "discussed", "scheduled", "voted", "deferred"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Amount(Strict):
    label: str = Field(description="What the money is for, e.g. 'Atwood tank lead removal'")
    amount_usd: float
    is_estimate: bool


class TaxImpact(Strict):
    level: TaxLevel
    note: str | None = Field(description="One short sentence, or null")


class Decision(Strict):
    status: DecisionStatus
    outcome: str | None = Field(description="What was decided, or null")
    vote: str | None = Field(description="e.g. '4-1, Smith opposed', or null")
    next_step: str | None
    decide_by: str | None = Field(description="YYYY-MM-DD of the next decision point, or null")
    decided_by_body: str | None = Field(description="Who makes the next decision, e.g. 'Town Meeting'")


class Item(Strict):
    title: str = Field(description="Short plain-English title")
    summary: str = Field(description="1-2 plain sentences a resident can understand")
    category: Category = Field(description="must_know: affects most residents or is being decided soon; "
                                           "money: budget/tax/spending; attention: contested or drawing public comment; "
                                           "nice: good to know")
    topic: str = Field(description="Short name of the ongoing issue this belongs to, e.g. 'FY28 budget and override'")
    topic_id: str = Field(description="kebab-case id for the topic, e.g. 'fy28-budget-override'. Reuse an id from KNOWN TOPICS when it fits")
    kind: Literal["decision", "vote", "discussion", "presentation", "public_hearing", "update"]
    goal_ids: list[str] = Field(default_factory=list, description="ids from TOWN GOALS that this item clearly advances, "
                                "blocks or reports on; empty if none. Never invent ids")
    amounts: list[Amount]
    tax_impact: TaxImpact
    decision: Decision
    risks: list[str]
    opportunities: list[str]
    transcript_times: list[str] = Field(description="h:mm:ss timestamps from the transcript where this is discussed")


class Deadline(Strict):
    date: str | None = Field(description="YYYY-MM-DD or null if unknown")
    what: str
    body: str | None


class Person(Strict):
    name: str
    role: str = Field(description="e.g. 'Select Board chair', 'Town Administrator', 'resident'")
    name_confidence: Literal["confirmed", "likely", "unsure"] = Field(
        description="confirmed if spelled the same in the agenda/minutes; auto-captions often misspell names")


class PublicComment(Strict):
    count: int
    themes: list[str]


class MeetingSummary(Strict):
    headline: str = Field(description="One plain sentence: the most important thing that happened")
    # Added after PROMPT_VERSION m5 without bumping it (a bump would re-summarize every meeting): older summaries
    # get theirs from the headline pass (ai/headlines.py), so it defaults to empty.
    news_headline: str = Field(default="", description=(
        "A newspaper-style headline for the Headlines page, 6-14 words, at most 90 characters: present tense, active "
        "voice, what changed or what's at stake first; up to two stories joined by ';' or 'as'. No question marks, "
        "no hype words, no board name needed. Every number in it must appear in this summary. "
        "e.g. 'Fire station completion slips to April as resident questions architect fee'"))
    summary: str = Field(description="2-4 plain sentences for a resident who doesn't follow government")
    detailed_summary: str = Field(description="Markdown, a few short paragraphs for a resident who wants detail")
    importance: Literal["low", "medium", "high"] = Field(
        description="high if it involves money, taxes, land, schools, a vote, or a decision coming soon")
    items: list[Item]
    deadlines: list[Deadline] = Field(description="Upcoming dates mentioned: votes, hearings, applications, meetings")
    people: list[Person]
    public_comment: PublicComment
    volunteer_opportunities: list[str]
    open_questions: list[str]
    caveats: list[str] = Field(description="e.g. parts of the recording inaudible, transcript missing, numbers unclear")


# ---------------- weekly digest ----------------

class KeyNumber(Strict):
    label: str
    value: float
    unit: Literal["usd", "pct", "count", "usd_per_1000", "other"]
    as_of: str | None
    is_estimate: bool


class TimelineEntry(Strict):
    date: str = Field(description="YYYY-MM-DD")
    body: str | None
    entry: str = Field(description="One sentence: what happened")
    meeting_id: int | None


class TopicUpdate(Strict):
    topic_id: str
    title: str
    status: Literal["open", "watching", "closed"]
    what_it_is: str = Field(description="2 plain sentences explaining the issue from scratch")
    why_it_matters: str
    who_decides: str | None
    next_deadline: Deadline | None
    key_numbers: list[KeyNumber]
    timeline: list[TimelineEntry] = Field(description="New events this week only")
    open_questions: list[str]
    risks: list[str]
    opportunities: list[str]


NumberRole = Literal["gap", "offset", "request", "cost", "revenue", "total", "other"]


class DossierKeyNumber(KeyNumber):
    role: NumberRole = Field(description=(
        "What the figure is, so the page can group them: gap (a shortfall or deficit), offset (savings or new money "
        "that would shrink a gap), request (spending someone asked for), cost (the price of a project or item), "
        "revenue (income: taxes, fees, grants), total (a whole budget or levy), other"))
    stage: Literal["approved", "recommended", "proposed", "unknown"] | None = Field(default=None, description=(
        "How far the figure has got: approved (voted, appropriated, adopted, contract signed), recommended (a board or "
        "committee recommends it), proposed (asked for, drafted, projected, an option). null if unsure; the page then reads "
        "it off the label"))
    scope: Literal["whole", "part", "related"] | None = Field(default=None, description=(
        "whole: this topic's own full figure (the whole budget, the project's total price, the yearly tax it would bring "
        "the town). part: one piece of it. related: money that belongs to another topic, or that is not the town's "
        "(a developer's or the state's). null if unsure"))


class SentenceSource(Strict):
    field: Literal["what_it_is", "why_it_matters", "who_decides", "next_deadline", "risks", "opportunities", "open_questions"]
    index: int | None = Field(description="For risks / opportunities / open_questions: which entry (0-based); else null")
    text: str = Field(description="One sentence copied exactly from that field")
    evidence: list[str] = Field(description="Evidence ids (E1, E2, ...) that state it; [] only for background that "
                                            "explains a term and is not about Southborough's record")


class TopicDossier(TopicUpdate):
    """The topic page as the dossier pass writes it: TopicUpdate plus where each sentence comes from."""
    key_numbers: list[DossierKeyNumber]
    sources: list[SentenceSource] = Field(description="Every sentence of what_it_is and why_it_matters, and each "
                                                      "risk, opportunity and open question, with the evidence ids that state it")


class DigestItem(Strict):
    section: Category
    topic_id: str
    title: str
    summary: str = Field(description="1-2 plain sentences")
    board: str | None
    meeting_date: str | None
    meeting_ids: list[int] = Field(description="Ids of the meetings this comes from (from the input)")
    tax_impact: TaxImpact
    decision: Decision


class ComingUp(Strict):
    date: str
    body: str
    what: str
    topic_ids: list[str]


class WeeklyDigest(Strict):
    headlines: list[str] = Field(description="Exactly 3 short headlines, most important first")
    basics: str = Field(description="One short paragraph: if you read nothing else this week")
    items: list[DigestItem]
    coming_up: list[ComingUp]
    topic_updates: list[TopicUpdate]
    risks: list[str] = Field(description="Risks to the town's budget, services or plans raised this week")
    opportunities: list[str]
    volunteer: str | None = Field(description="Volunteer/appointment openings worth mentioning, or null")


# ---------------- document card (Pass A) ----------------
# One card per document part: a short document is one part; a long one (an annual report) is split at page
# boundaries into parts of ~60K characters, each carded on its own. Every fact carries the page it is on and a
# short verbatim quote, so the site can show its source (a fact without a source is not shown).

CARD_PROMPT_VERSION = "card1-2026-12-08"

CardDocType = Literal["plan", "report", "study", "budget", "audit", "policy", "decision", "warrant", "minutes", "agenda",
                      "packet", "bid", "contract", "legal_notice", "map", "form", "flyer", "newsletter", "log",
                      "tax_record", "image", "other"]
MetricUnit = Literal["count", "usd", "pct", "hours", "days", "miles", "acres", "gallons", "tons", "people", "other"]


class Cite(Strict):
    page: int | None = Field(description="Page number from the '--- page N ---' marker the fact is under; null only if the text has no markers")
    quote: str = Field(description="Short verbatim quote (at most ~25 words) from that page that supports the fact. "
                                   "For a number, the quote must contain that number as printed")
    read_from: Literal["text", "page_image"] = Field(
        default="text", description="page_image only when the number was read from the page image because the text "
                                    "is garbled or missing (scanned tables); the quote is then the row or table label")


class Metric(Strict):
    label: str = Field(description="What is counted, e.g. 'Building permits issued', 'Library circulation', 'Fire calls for service'")
    value: float
    unit: MetricUnit
    period: str | None = Field(description="What period the number covers, e.g. 'FY2025', '2024', 'July 2024-June 2025'; null if not stated")
    is_estimate: bool
    source: Cite


class Money(Strict):
    label: str = Field(description="What the money is for")
    amount_usd: float
    kind: Literal["appropriation", "expense", "request", "grant", "revenue", "debt", "balance", "other"]
    period: str | None = Field(description="e.g. 'FY2026'; null if not stated")
    is_estimate: bool
    source: Cite


class Commitment(Strict):
    what: str = Field(description="What the department/board says it will do or aims to do, in one plain sentence")
    kind: Literal["plan", "goal", "recommendation", "request", "requirement"] = Field(
        description="plan: says it will do it; goal: aims for it; recommendation: advises someone to; "
                    "request: asks for money/staff/approval; requirement: a law, permit or agency requires it")
    by_when: str | None = Field(description="YYYY, YYYY-MM-DD or 'FY2027' if stated; null if not")
    who: str | None = Field(description="The department, board or person responsible, if stated")
    source: Cite


class Initiative(Strict):
    topic: str = Field(description="Short name of the project or ongoing issue, e.g. 'Neary School building project'")
    topic_id: str = Field(description="kebab-case id. Reuse an id from KNOWN TOPICS when it is the same thing")
    status: str | None = Field(description="Where it stands per this document, in a few words, e.g. 'design underway', 'completed'")
    note: str = Field(description="One plain sentence: what this document says about it")
    source: Cite


class Entity(Strict):
    name: str = Field(description="As written in the document")
    kind: Literal["person", "body", "department", "organization", "place", "project"]
    role: str | None = Field(description="For a person: title/role, e.g. 'Fire Chief', 'chair'; for a place: what it is, e.g. 'park', 'street'")
    page: int | None


class Section(Strict):
    name: str = Field(description="The section's heading as in the document, e.g. 'Department of Public Works', 'Planning Board'")
    body: str | None = Field(description="kebab-case id of the department or board it reports for, e.g. 'public-works', "
                                         "'planning-board', 'select-board', 'library', 'police', 'fire', 'school-committee'; null if none")
    pages: list[int] = Field(description="First and last page of the section within this part, e.g. [12, 15]")
    continues: bool = Field(description="True if the section started before this part or runs past its end")
    summary: str = Field(description="2-4 plain sentences: what this department or board did and what it is responsible for")
    staff: list[Entity] = Field(description="Named staff and members, with their role (kind person)")
    metrics: list[Metric] = Field(description="Every activity or outcome number reported (counts, workloads, response times, enrolment, revenue collected)")
    money: list[Money]
    commitments: list[Commitment] = Field(description="Plans, goals and requests for the future ('next year we will...', 'we are requesting...')")
    accomplishments: list[str] = Field(description="Things completed in the period, one short sentence each")
    challenges: list[str] = Field(description="Problems, risks or unmet needs the section names")
    initiatives: list[Initiative]
    goal_ids: list[str] = Field(description="ids from TOWN GOALS this section clearly advances, blocks or reports on; empty if none. Never invent ids")


class DocumentCard(Strict):
    doc_type: CardDocType
    title: str = Field(description="Plain title, e.g. 'Southborough Annual Town Report 2025'")
    issued_by: str | None = Field(description="The board or department that issued the document as a whole, or null")
    date: str | None = Field(description="YYYY-MM-DD (or YYYY-MM, YYYY) the document is dated, if stated")
    period: str | None = Field(description="Period it covers, e.g. 'calendar 2025', 'FY2026'; null if not applicable")
    headline: str = Field(description="One plain sentence: the most important thing in this part")
    summary: str = Field(description="2-4 plain sentences for a resident: what this part covers and what stands out")
    importance: Literal["low", "medium", "high"] = Field(
        description="high if it involves money, taxes, land, schools, a vote, or a long-term plan")
    sections: list[Section] = Field(description="One per department/board/chapter in this part, in page order. "
                                                "A single-subject document has one section")
    places: list[Entity] = Field(description="Named places (streets, parcels, schools, parks, buildings), kind place")
    deadlines: list[Deadline] = Field(description="Future dates the document mentions: votes, hearings, deadlines, completions")
    caveats: list[str] = Field(description="e.g. pages that are unreadable, tables whose numbers are unclear, OCR errors")


# ---------------- JSON schema for providers ----------------

def strict_schema(model: type[BaseModel]) -> dict:
    """JSON schema with $refs inlined, titles dropped, additionalProperties=false and every property required."""
    raw = model.model_json_schema()
    defs = raw.pop("$defs", {})

    def walk(node, is_properties: bool = False):
        if isinstance(node, dict):
            if is_properties:  # keys here are field names (one may be called "title"), not keywords
                return {k: walk(v) for k, v in node.items()}
            if "$ref" in node:
                target = copy.deepcopy(defs[node["$ref"].split("/")[-1]])
                rest = {k: v for k, v in node.items() if k != "$ref"}
                return walk({**target, **rest})
            out = {k: walk(v, k == "properties") for k, v in node.items() if k not in ("title", "default")}
            if out.get("type") == "object" and "properties" in out:
                out["additionalProperties"] = False
                out["required"] = list(out["properties"].keys())
            return out
        if isinstance(node, list):
            return [walk(x) for x in node]
        return node

    return walk(raw)
