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
