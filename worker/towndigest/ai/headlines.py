"""Meeting headlines (Pass H): a short newspaper-style headline per meeting summary, for the Headlines page.

New summaries write `news_headline` in the same call (schemas.MeetingSummary). Older ones get it here, from the stored
summary only (never the transcript), so no meeting is re-summarized:

    towndigest headlines --town X --export DIR [--meeting ID ...] [--redo] [--batch 25]
        -> headlines-in-NNN.json (rules + the facts of each meeting)
    one town-reader (Haiku) agent per few batches writes headlines-out-NNN.json and runs
    towndigest headlines --validate DIR/headlines-out-NNN.json   (reads the headlines-in file beside it; no database)
    towndigest headlines --town X --import DIR/headlines-out-*.json [--force]

The nightly enrichment step `headlines` fills any summary still missing one through the API (headlines_with_api).
The check: length, no hype or questions, and every number in the headline printed in the summary.
Style: docs/ai-writing-guide.md, "Meeting headline (Pass H)". Design: docs/headlines-and-navigation-design.md.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from pydantic import Field

from .cards import number_in_quote
from .schemas import Strict

MAX_CHARS = 90
MIN_WORDS, MAX_WORDS = 5, 16
HYPE = ("slam", "slams", "blast", "blasts", "chaos", "shocking", "shock", "outrage", "outraged", "explosive", "bombshell",
        "firestorm", "fury", "furious", "war", "battle", "erupts", "you won't believe", "must-see", "huge", "massive")

RULES = """\
Write one newspaper-style headline for each meeting below, for a town news page ("Headlines").
- 6-14 words, at most 90 characters. Present tense, active voice ("slips", "backs", "holds", not "was approved").
- Lead with what changed or what's at stake, not the board name (the page shows the board above the headline).
- One story, or two joined by ";" or "as". Pick what matters most to residents: a vote, money, a date that moved, a
  dispute, something residents can act on. Routine business (minutes, bills, schedules) is never the headline.
- A number only if the meeting facts print it; rounding is fine ($26.9M for 26893215). Vote counts as printed (4-1).
- Neutral and accurate: no question marks or exclamation marks, no hype words (slams, blasts, chaos, shocking,
  battle...), no conflict the facts don't describe. Only what the facts say.
- Plain words. Don't just shorten the old sentence headline: find the news in the items.
Examples:
  Fire station completion slips to April as resident questions architect fee
  Auto shop's overdue permit held until January; chair raises wider site plan problems
  School Committee backs $26.9M budget, 2.98% up, a month early
Write a JSON array to the out file named below: [{"meeting_id": 123, "news_headline": "..."}, ...], one entry per
meeting, then run the validator command and fix every problem it lists until it prints OK.
"""


class HeadlineOut(Strict):
    news_headline: str = Field(description="6-14 words, at most 90 characters; see the rules")


# ---------------- facts and the check ----------------

def facts(meeting_id: int, board: str, date: str, s: dict) -> dict:
    """What the headline may draw on: the stored summary, trimmed to what a headline needs."""
    items = [it for it in s.get("items") or [] if not it.get("editor_removed")]
    return {
        "meeting_id": meeting_id, "board": board, "date": date,
        "sentence_headline": s.get("headline") or "",
        "summary": s.get("summary") or "",
        "detail": s.get("detailed_summary") or "",
        "items": [{
            "title": it.get("title"), "summary": it.get("summary"), "kind": it.get("kind"),
            "category": it.get("category"),
            "amounts": [{"label": a.get("label"), "amount_usd": a.get("amount_usd")} for a in it.get("amounts") or []],
            "decision": {k: (it.get("decision") or {}).get(k) for k in ("status", "next_step", "decide_by")},
        } for it in items],
        "public_comment": s.get("public_comment") or {},
    }


def source_text(f: dict) -> str:
    """All the text and figures of a meeting's facts, for the number check."""
    parts = [f["sentence_headline"], f["summary"], f["detail"]]
    for it in f["items"]:
        parts += [it["title"] or "", it["summary"] or "", (it["decision"] or {}).get("next_step") or ""]
        parts += [f"{a['label']} {a['amount_usd']}" for a in it["amounts"]]
    pc = f.get("public_comment") or {}
    parts += [str(pc.get("count", "")), *(pc.get("themes") or [])]
    return "\n".join(p for p in parts if p)


_SCALE = {"thousand": 1e3, "k": 1e3, "million": 1e6, "m": 1e6, "billion": 1e9, "b": 1e9}
_NUM = re.compile(r"(?<![\w.])(\$)?(\d[\d,]*(?:\.\d+)?)(?:\s*(million|billion|thousand)\b|([kmb])\b)?(%)?"
                  r"(?:\s*[-–]\s*(\d+)\b)?", re.I)


def _amounts(f: dict) -> list[float]:
    return [float(a["amount_usd"]) for it in f["items"] for a in it["amounts"] if a.get("amount_usd") is not None]


def figures_missing(headline: str, f: dict) -> list[str]:
    """Numbers in the headline the facts don't print (rounding of a figure they print is fine)."""
    src = source_text(f)
    amounts = _amounts(f)
    missing = []
    for m in _NUM.finditer(headline):
        dollar, num, word, letter, _pct, second = m.groups()
        after = headline[m.end():m.end() + 1]
        if letter and not dollar:          # "40B", "6M" with no $: a name, not an amount
            continue
        if after.isalpha() and not (word or letter):   # "300th", "FY28" (letters before are skipped by the lookbehind)
            continue
        token = m.group(0).strip()
        if second is not None:             # a vote count or range: 4-1, 2026-27
            a = num.replace(",", "")
            if not re.search(rf"(?<!\d){re.escape(a)}\s*[-–]\s*{second}(?!\d)|(?<!\d){re.escape(a)} to {second}(?!\d)", src):
                missing.append(token)
            continue
        v = float(num.replace(",", ""))
        scale = _SCALE.get((word or letter or "").lower(), 1)
        if scale > 1:
            decimals = len(num.split(".")[1]) if "." in num else 0
            tol = 0.5 * 10 ** -decimals * scale + 1e-6
            if any(abs(v * scale - x) <= tol for x in amounts) or number_in_quote(v * scale, src) \
                    or re.search(rf"(?<![\d.]){re.escape(num)}\s*(?:{word or letter})", src, re.I):
                continue
            missing.append(token)
        elif not number_in_quote(v, src):
            missing.append(token)
    return missing


def check_headline(h: str, f: dict) -> list[str]:
    """Problems with one headline; empty when it may be stored."""
    h = (h or "").strip()
    if not h:
        return ["news_headline is empty"]
    out = []
    words = h.split()
    if len(h) > MAX_CHARS:
        out.append(f"{len(h)} characters; at most {MAX_CHARS}")
    if not MIN_WORDS <= len(words) <= MAX_WORDS:
        out.append(f"{len(words)} words; write 6-14")
    if "?" in h or "!" in h:
        out.append("no question marks or exclamation marks")
    low = h.lower()
    if bad := [w for w in HYPE if re.search(rf"(?<![a-z]){re.escape(w)}(?![a-z])", low)]:
        out.append(f"hype word(s) {bad}: say plainly what happened")
    if h.rstrip(".").lower() == (f.get("sentence_headline") or "").rstrip(".").lower():
        out.append("same as the old sentence headline: write a short news headline")
    board = (f.get("board") or "").strip()
    if board and any(low.startswith(n.lower()) for n in {board, re.sub(r"^Southborough\s+", "", board)} if len(n) > 2):
        out.append("starts with the board name: the page shows the board above the headline; lead with what changed")
    if h.endswith("."):
        out.append("no full stop at the end of a headline")
    if miss := figures_missing(h, f):
        out.append(f"number(s) {miss} aren't in the meeting facts: use only figures they print")
    return out


# ---------------- hand-off (Haiku agents) ----------------

def pending(conn, town_slug: str, *, meeting_ids: list[int] | None = None, redo: bool = False) -> list[dict]:
    rows = conn.execute(
        """SELECT s.meeting_id, b.name AS board, to_char(m.meeting_date, 'YYYY-MM-DD') AS date, s.summary
             FROM meeting_summaries s JOIN meetings m ON m.id = s.meeting_id JOIN boards b ON b.id = m.board_id
            WHERE s.town_slug = %s
              AND (%s OR coalesce(s.summary->>'news_headline', '') = '')
              AND (%s::int[] IS NULL OR s.meeting_id = ANY(%s::int[]))
            ORDER BY m.meeting_date DESC, s.meeting_id""",
        (town_slug, redo or bool(meeting_ids), meeting_ids or None, meeting_ids or None),
    ).fetchall()
    return [facts(r["meeting_id"], r["board"], r["date"], r["summary"] or {}) for r in rows]


def export(conn, town_slug: str, out_dir: Path, *, meeting_ids: list[int] | None = None, redo: bool = False,
           batch: int = 25) -> list[dict]:
    out_dir.mkdir(parents=True, exist_ok=True)
    todo = pending(conn, town_slug, meeting_ids=meeting_ids, redo=redo)
    written = []
    for n, i in enumerate(range(0, len(todo), batch), 1):
        chunk = todo[i:i + batch]
        name_in, name_out = f"headlines-in-{n:03d}.json", f"headlines-out-{n:03d}.json"
        doc = {"instructions": RULES, "out_file": name_out,
               "validate": f"towndigest headlines --validate {out_dir / name_out}", "meetings": chunk}
        (out_dir / name_in).write_text(json.dumps(doc, indent=1, ensure_ascii=False))
        written.append({"file": name_in, "meetings": len(chunk), "chars": len(json.dumps(chunk))})
    return written


def _load_out(path: Path) -> list[dict]:
    obj = json.loads(path.read_text())
    if isinstance(obj, dict):
        obj = obj.get("headlines") or obj.get("meetings") or []
    if not isinstance(obj, list):
        raise ValueError("expected a JSON array of {meeting_id, news_headline}")
    return obj


def validate_file(path: Path) -> list[str]:
    """Check an out file against the headlines-in file beside it (no database)."""
    src = path.with_name(path.name.replace("-out-", "-in-"))
    if not src.exists():
        return [f"can't find {src.name} next to it"]
    by_id = {m["meeting_id"]: m for m in json.loads(src.read_text())["meetings"]}
    try:
        rows = _load_out(path)
    except (ValueError, json.JSONDecodeError) as e:
        return [str(e)]
    problems, seen = [], set()
    for r in rows:
        mid = r.get("meeting_id") if isinstance(r, dict) else None
        if mid not in by_id:
            problems.append(f"meeting_id {mid!r} isn't in {src.name}")
            continue
        seen.add(mid)
        problems += [f"meeting {mid} {r.get('news_headline', '')!r}: {p}" for p in check_headline(r.get("news_headline", ""), by_id[mid])]
    problems += [f"meeting {m}: no headline written" for m in by_id if m not in seen]
    return problems


def store(conn, meeting_id: int, headline: str) -> None:
    """Into the summary readers see, and into the AI's own copy when an editor has corrected the summary."""
    conn.execute(
        """UPDATE meeting_summaries
              SET summary = jsonb_set(summary, '{news_headline}', to_jsonb(%s::text)),
                  summary_ai = CASE WHEN summary_ai IS NULL THEN NULL
                                    ELSE jsonb_set(summary_ai, '{news_headline}', to_jsonb(%s::text)) END
            WHERE meeting_id = %s""",
        (headline, headline, meeting_id),
    )


def _current(conn, meeting_id: int) -> dict | None:
    r = conn.execute(
        """SELECT b.name AS board, to_char(m.meeting_date, 'YYYY-MM-DD') AS date, s.summary
             FROM meeting_summaries s JOIN meetings m ON m.id = s.meeting_id JOIN boards b ON b.id = m.board_id
            WHERE s.meeting_id = %s""", (meeting_id,)).fetchone()
    return r and {"facts": facts(meeting_id, r["board"], r["date"], r["summary"] or {}),
                  "has": bool((r["summary"] or {}).get("news_headline"))}


def import_files(conn, town_slug: str, paths: list[Path], *, force: bool = False, model: str = "claude-haiku") -> dict:
    """Store checked headlines. Without --force a meeting that already has one keeps it (it may be an editor's)."""
    from .usage import record

    done, skipped, rejected = [], [], []
    for path in paths:
        try:
            rows = _load_out(path)
        except (ValueError, json.JSONDecodeError) as e:
            rejected.append({"file": path.name, "error": str(e)})
            continue
        for r in rows:
            mid, h = r.get("meeting_id"), (r.get("news_headline") or "").strip()
            cur = _current(conn, mid) if isinstance(mid, int) else None
            if cur is None:
                rejected.append({"file": path.name, "meeting_id": mid, "error": "no summary for this meeting"})
                continue
            if cur["has"] and not force:
                skipped.append(mid)
                continue
            if problems := check_headline(h, cur["facts"]):
                rejected.append({"file": path.name, "meeting_id": mid, "error": "; ".join(problems)})
                continue
            store(conn, mid, h)
            record(conn, town_slug, "headlines", str(mid), source="agent", model=model,
                   in_chars=len(json.dumps(cur["facts"])) + len(RULES) // 25, out={"news_headline": h})
            done.append(mid)
        conn.commit()
    return {"imported": len(done), "kept_existing": len(skipped), "rejected": rejected}


# ---------------- API (enrichment step) ----------------

SYSTEM = "You write short, neutral newspaper headlines for a town's meeting summaries.\n\n" + RULES.split("Write a JSON")[0]


def headlines_with_api(conn, town_slug: str, provider, *, limit: int = 40, progress=None) -> dict:
    """Fill missing headlines with the configured provider: one small call per meeting, one retry with the problems."""
    from .usage import record

    done, errors = [], []
    todo = pending(conn, town_slug)
    if progress:
        progress.queue(min(len(todo), limit), "meetings", more=max(0, len(todo) - limit))
    for f in todo[:limit]:
        mid = f["meeting_id"]
        if progress:
            if progress.stop_requested():
                break
            progress.item(f"meeting {mid}")
        prompt = "MEETING FACTS:\n" + json.dumps(f, ensure_ascii=False)
        try:
            for _ in range(2):
                res = provider.generate(SYSTEM, prompt, HeadlineOut, max_output_tokens=1500,
                                        thinking="off")   # thinking tokens count against the cap; 300 was eaten whole
                h = res.data.news_headline.strip()
                record(conn, town_slug, "headlines", str(mid), source="api", model=res.model, usage=res.usage,
                       in_chars=len(prompt) + len(SYSTEM), out={"news_headline": h})
                problems = check_headline(h, f)
                if not problems:
                    store(conn, mid, h)
                    conn.commit()
                    done.append(mid)
                    if progress:
                        progress.done_item(f"✓ meeting {mid}: {h[:90]}")
                    break
                if progress:
                    progress.log(f"meeting {mid}: headline rejected ({'; '.join(problems[:2])[:120]}); asking again", "warn")
                prompt += f"\n\nYOUR LAST HEADLINE {h!r} HAD THESE PROBLEMS; fix them:\n- " + "\n- ".join(problems)
            else:
                conn.commit()   # keep the usage records
                errors.append({"meeting_id": mid, "error": "; ".join(problems[:3])})
                if progress:
                    progress.done_item(f"✕ meeting {mid}: {'; '.join(problems[:2])[:140]}", "error")
        except Exception as e:  # noqa: BLE001
            conn.rollback()
            errors.append({"meeting_id": mid, "error": f"{type(e).__name__}: {str(e)[:300]}"})
            if progress:
                progress.done_item(f"✕ meeting {mid}: {type(e).__name__}: {str(e)[:140]}", "error")
    return {"written": done, "errors": errors, "waiting": max(0, len(todo) - limit)}
