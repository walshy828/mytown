"""Per-meeting AI summaries: one call per meeting, cached by an input hash so re-runs are free
until a document changes (e.g. minutes are posted weeks later)."""
from __future__ import annotations

import json
import logging
from datetime import date, timedelta

from psycopg.types.json import Jsonb

from ..textutil import sha256
from .clean import clean_for_ai, trim_packet
from .prompts import BRIEF_NOTE, MEETING_SYSTEM
from .providers import AIError, AIRateLimited, Provider
from .. import meeting_range
from ..goals import goal_lines
from ..topics import sync_meeting, topic_lines
from .schemas import PROMPT_VERSION, MeetingSummary

log = logging.getLogger(__name__)

# Character caps per document kind (~4 chars/token). Transcripts are never cut below 400K chars
# (~100K tokens, longer than any meeting so far); cuts are disclosed to the model and in caveats.
CAPS = {"transcript": 400_000, "minutes": 60_000, "agenda": 30_000, "packet": 160_000}
ORDER = {"agenda": 0, "minutes": 1, "transcript": 2, "packet": 3}


# Each document's part of the summary input hash. Text read by OCR counts as a different input from the same
# PDF stored without text, so re-reading a scan (towndigest extract --missing) re-summarizes its meeting;
# documents with a normal text layer hash exactly as before.
DOCS_JSON = """(SELECT json_agg(json_build_object('kind', d.kind, 'hash', d.content_hash ||
                   CASE WHEN d.meta->>'text_method' IN ('ocr', 'mixed') THEN ':ocr' ELSE '' END) ORDER BY d.kind, d.id)
                 FROM documents d WHERE d.meeting_id = m.id)"""


def meetings_needing_summary(conn, town_slug: str, since: date, until: date, model_tag: str) -> list[dict]:
    """Held meetings in the window that have a transcript or minutes, whose inputs changed since the last summary."""
    rows = conn.execute(
        f"""SELECT m.id, m.meeting_date, b.name AS board, b.priority,
                  {DOCS_JSON} AS docs,
                  s.input_hash
             FROM meetings m JOIN boards b ON b.id = m.board_id
             LEFT JOIN meeting_summaries s ON s.meeting_id = m.id
            WHERE m.town_slug = %s AND m.status = 'held' AND m.meeting_date BETWEEN %s AND %s
              AND EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id = m.id AND d.kind IN ('transcript','minutes'))
            ORDER BY b.priority, m.meeting_date DESC""",
        (town_slug, since, until),
    ).fetchall()
    out = []
    for r in rows:
        h = input_hash(r["docs"] or [])
        if r["input_hash"] != h:
            out.append({**r, "new_hash": h})
    return out


def input_hash(docs: list[dict]) -> str:
    return sha256(PROMPT_VERSION + json.dumps(sorted((d["kind"], d["hash"]) for d in docs)))


def known_topics(conn, town_slug: str, limit: int = 80) -> list[dict]:
    from ..topics import known_topics as _known

    return _known(conn, town_slug, limit)


def build_meeting_prompt(conn, meeting_id: int, town_name: str, topics: list[dict], *,
                         goals_in: str | None = None) -> tuple[str, list[str]]:
    """The model's input for one meeting. Document text is cleaned for the model (clean.clean_for_ai) before the
    caps apply; KNOWN TOPICS gives briefs only for topics the documents name. With goals_in (a file name) the TOWN
    GOALS list is left out and the prompt points to that file (agent hand-off: one shared file per folder)."""
    m = conn.execute(
        """SELECT m.town_slug, m.meeting_date, m.title, m.flags, b.name AS board, b.priority FROM meetings m
           JOIN boards b ON b.id=m.board_id WHERE m.id=%s""", (meeting_id,)).fetchone()
    docs = conn.execute(
        "SELECT id, kind, title, url, body, meta FROM documents WHERE meeting_id=%s AND kind IN ('agenda','minutes','transcript','packet') "
        "AND NOT (meta ? 'superseded_by')",   # YouTube captions replaced by an enhanced (Whisper) transcript
        (meeting_id,)).fetchall()
    docs.sort(key=lambda d: (ORDER.get(d["kind"], 9), d["id"]))
    notes: list[str] = []
    parts = [
        f"TOWN: {town_name}",
        f"BOARD: {m['board']}",
        f"MEETING DATE: {m['meeting_date']:%A, %B %-d, %Y}",
        f"MEETING ID: {meeting_id}",
    ]
    if m["priority"] >= 3:
        parts.append(BRIEF_NOTE)
    if "multiple-videos" in (m["flags"] or []):
        parts.append("NOTE: this meeting was uploaded as more than one video; transcripts may overlap or be parts of one meeting.")
    rng = meeting_range.get(conn, meeting_id)    # music / dead air before and after the meeting is not summarized
    bodies = {d["id"]: clean_for_ai(meeting_range.trim_body(d["body"] or "", rng) if d["kind"] == "transcript"
                                    else d["body"] or "", d["kind"]) for d in docs}
    parts.append("KNOWN TOPICS: " + topic_lines(topics, "\n".join(bodies.values())))
    if goals_in:
        parts.append(f"TOWN GOALS: listed in {goals_in} in this folder (use those ids in goal_ids).")
    else:
        goals = goal_lines(conn, m["town_slug"])
        parts.append("TOWN GOALS (adopted by the Select Board; use these ids in goal_ids):\n" + ("\n".join(goals) or "none"))
    for d in docs:
        body = bodies[d["id"]]
        cap = CAPS.get(d["kind"], 30_000)
        if d["kind"] == "packet":      # shorten low-value runs and long pages; every page stays in the text
            body, packet_notes = trim_packet(body, cap)
            notes.extend(packet_notes)
        if len(body) > cap + 2_000:    # unmarked text, or page markers pushed it over: cut the tail
            notes.append(f"The {d['kind']} was cut to its first {cap:,} of {len(body):,} characters.")
            body = body[:cap] + f"\n[... cut: {len(body) - cap:,} more characters not shown ...]"
        meta = d["meta"] or {}
        label = d["kind"].upper() + (" (automatic captions)" if d["kind"] == "transcript" and meta.get("caption_kind") == "auto" else "")
        if d["kind"] == "transcript" and meta.get("caption_kind") == "whisper":
            label += (" (Whisper from the meeting audio; speaker labels are automatic, names given only where an editor"
                      " set them)" if meta.get("diarized") else " (Whisper from the meeting audio)")
        if meta.get("text_method") in ("ocr", "mixed"):
            notes.append(scan_note(d["kind"], meta))
            label += " (scanned; text read by OCR)"
        who = speaker_block(meta) if d["kind"] == "transcript" else ""
        parts.append(f"===== {label}: {d['title'] or ''} =====\n{who}{body}")
    return "\n\n".join(parts), notes


SPEAKER_MIN_S = 30     # speakers with less talk time than this are left out of the SPEAKERS list


def speaker_block(meta: dict) -> str:
    """For an enhanced transcript with named speakers: who they were at this meeting (speaker_roles), so the summary
    can say who asked for what. Not part of the input hash: roles added later don't redo a summary."""
    if meta.get("caption_kind") != "whisper" or not meta.get("diarized"):
        return ""
    seen: dict[str, tuple[str | None, float]] = {}
    for v in (meta.get("speakers") or {}).values():
        name = v.get("name")
        if not name:
            continue
        role, secs = seen.get(name, (None, 0.0))
        mine = v.get("role")
        if mine and v.get("role_kind") in ("chair", "member", "liaison"):
            mine = ("member" if mine == "Member" else mine) + " of this board"    # "Vice-Chair of this board"
        seen[name] = (role or mine, secs + (v.get("seconds") or 0))
    rows = sorted(((n, r) for n, (r, secs) in seen.items() if secs >= SPEAKER_MIN_S), key=lambda x: -seen[x[0]][1])
    if not rows:
        return ""
    lines = [f"- {n}" + (f": {r}" if r else "") for n, r in rows]
    return ("SPEAKERS (named speakers and their role at this meeting, from the town's rosters and minutes or what they "
            "said; most talk time first. Use a role when it helps the reader know who asked for what, e.g. \"the "
            "applicant's traffic engineer\"; speakers not listed are unidentified):\n" + "\n".join(lines) + "\n\n")


def scan_note(kind: str, meta: dict) -> str:
    """Caveat for a document whose text came (partly) from OCR."""
    pages = meta.get("ocr_pages") or []
    where = (f"The {kind} text" if meta.get("text_method") == "ocr"
             else f"Page{'s' if len(pages) != 1 else ''} {', '.join(map(str, pages))} of the {kind}")
    conf = f" (OCR confidence {meta['ocr_confidence']:.0f}%)" if meta.get("ocr_confidence") is not None else ""
    return f"{where} came from a scanned document read by OCR{conf}, so names and numbers may contain reading errors."


def summarize_meeting(conn, provider: Provider, meeting: dict, town_slug: str, town_name: str) -> dict:
    prompt, notes = build_meeting_prompt(conn, meeting["id"], town_name, known_topics(conn, town_slug))
    res = provider.generate(MEETING_SYSTEM, prompt, MeetingSummary, max_output_tokens=16000)
    summary: MeetingSummary = res.data
    if notes:
        summary.caveats.extend(notes)
    from .headlines import check_headline, facts
    if summary.news_headline and check_headline(summary.news_headline, facts(meeting["id"], meeting["board"], "",
                                                                             summary.model_dump(mode="json"))):
        summary.news_headline = ""   # the nightly headlines step writes a checked one
    store_summary(conn, meeting["id"], town_slug, summary, source="api", provider=res.provider,
                  model=res.model, input_hash=meeting["new_hash"], usage=res.usage)
    from .usage import record
    record(conn, town_slug, "summaries", str(meeting["id"]), source="api", model=res.model, usage=res.usage,
           in_chars=len(prompt) + len(MEETING_SYSTEM), out=summary.model_dump(mode="json"))
    return {"meeting_id": meeting["id"], "board": meeting["board"], "date": str(meeting["meeting_date"]),
            "headline": summary.headline, "usage": res.usage}


def store_summary(conn, meeting_id: int, town_slug: str, summary: MeetingSummary, *, source: str, provider: str,
                  model: str | None, input_hash: str, usage: dict | None = None) -> None:
    from .. import item_refs

    prev = conn.execute("SELECT coalesce(summary_ai, summary) AS s FROM meeting_summaries WHERE meeting_id=%s",
                        (meeting_id,)).fetchone()
    conn.execute(
        """INSERT INTO meeting_summaries (meeting_id, town_slug, source, provider, model, prompt_version, input_hash, summary, usage)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (meeting_id) DO UPDATE SET source=EXCLUDED.source, provider=EXCLUDED.provider, model=EXCLUDED.model,
             prompt_version=EXCLUDED.prompt_version, input_hash=EXCLUDED.input_hash, summary=EXCLUDED.summary,
             usage=EXCLUDED.usage, summary_ai=NULL, created_at=now()""",
        (meeting_id, town_slug, source, provider, model, PROMPT_VERSION, input_hash,
         Jsonb(summary.model_dump(mode="json")), Jsonb(usage or {})),
    )
    from ..corrections import reapply_meeting

    if prev:   # a re-summary can renumber items: move every stored reference with its item first
        moved = item_refs.remap(conn, town_slug, meeting_id,
                                item_refs.match_items((prev["s"] or {}).get("items") or [], summary.model_dump(mode="json")["items"]))
        if moved.get("changed"):
            log.info("meeting %s re-summarized: item refs %s", meeting_id, moved)
    reapply_meeting(conn, meeting_id)   # an editor's corrections outlive the AI's rewrite
    sync_meeting(conn, town_slug, meeting_id)


def summarize_pending(conn, provider: Provider, town_slug: str, town_name: str, *, today: date,
                      since_days: int = 21, limit: int = 30, progress=None) -> dict:
    todo = meetings_needing_summary(conn, town_slug, today - timedelta(days=since_days), today, provider.model)
    done, errors = [], []
    if progress:
        progress.queue(min(len(todo), limit), "meetings", more=max(0, len(todo) - limit))
    for m in todo[:limit]:
        if progress:
            if progress.stop_requested():
                break
            progress.item(f"{m['board']} {m['meeting_date']}")
        try:
            done.append(summarize_meeting(conn, provider, m, town_slug, town_name))
            conn.commit()
            log.info("summarized %s %s", m["board"], m["meeting_date"])
            if progress:
                progress.done_item(f"✓ summarized {m['board']} {m['meeting_date']}")
        except AIRateLimited as e:
            conn.rollback()
            errors.append({"meeting_id": m["id"], "error": f"rate limited, stopping: {e}"})
            if progress:
                progress.done_item(f"✕ rate limited, stopping the summaries: {str(e)[:160]}", "error")
            break
        except AIError as e:
            conn.rollback()
            errors.append({"meeting_id": m["id"], "error": str(e)})
            if progress:
                progress.done_item(f"✕ {m['board']} {m['meeting_date']}: {str(e)[:160]}", "error")
    return {"summarized": done, "errors": errors, "remaining": max(0, len(todo) - limit)}
