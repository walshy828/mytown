"""Corrections an editor makes to the AI's reading of a source (docs/admin-curation-design.md §15, build step 6).

Three targets, "everywhere this source is used":

  meeting_item   one item of a meeting summary (meeting_id + item_idx)
                   correct  replace the wrong words or figure in that item (and in the meeting's headline and
                            summaries, which repeat it), noting the correction on the item
                   remove   the item is wrong or not real: marked editor_removed, its topic matches rejected by 'human'
  meeting_deadline  one entry of a summary's deadlines (meeting_id + deadline_idx), shown under What's next and on the
                 calendar: correct only. After a re-summary it is found by its text, since the list may be reordered.
  document_page  what the AI's document card says about one page (the town's page text is the record and is never
                   changed): correct only, in the card part(s) covering the page: their headline and summary, and the
                   sections whose pages include it

Corrections live in source_corrections. The AI's own version is kept (meeting_summaries.summary_ai,
document_cards.card_ai) and the corrected version is written to summary / card, so every reader (pages, search, the
topic writer's evidence, number sources, MCP) sees it without knowing about corrections. store_summary and store_card
call reapply_* after each AI rewrite. A correction that no longer fits the new AI text (the item at that index is now
about something else, or the wrong words are gone) becomes needs_review instead of being moved or applied blindly.
"""
from __future__ import annotations

import copy
import re
from collections.abc import Callable

from psycopg.types.json import Jsonb

from .ai.cards import number_in_quote
from .curation import SIMILAR, figure, similar

MEETING_TEXT = ("headline", "news_headline", "summary", "detailed_summary")   # meeting-level text that repeats an item's figures
NO_DATE, ISO_DATE = "no date", re.compile(r"^\d{4}-\d\d-\d\d$")   # "2027-01-05" -> "no date" clears decide_by or a deadline's date
NUMERIC = ("amount_usd", "value")                            # number fields a figure correction also fixes


def _amount(s: str | None) -> float | None:
    from .editor_content import parse_amount

    return parse_amount(s or "") if s else None


def _walk(obj, on_str: Callable[[str], str], on_num: Callable[[str, float], float] | None = None):
    """A copy of obj with on_str applied to every string and on_num to the NUMERIC fields."""
    if isinstance(obj, str):
        return on_str(obj)
    if isinstance(obj, list):
        return [_walk(x, on_str, on_num) for x in obj]
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if k == "editor_corrections":
                out[k] = v
            elif on_num and k in NUMERIC and isinstance(v, (int, float)) and not isinstance(v, bool):
                out[k] = on_num(k, v)
            else:
                out[k] = _walk(v, on_str, on_num)
        return out
    return obj


def found(obj, wrong: str) -> bool:
    """Does the AI's text say this: the words verbatim, or (for a figure like '$4.2M') a number field with that value?"""
    hit = [False]
    w = _amount(wrong)

    def s(x: str) -> str:
        hit[0] = hit[0] or wrong in x
        return x

    def n(_k: str, v: float) -> float:
        hit[0] = hit[0] or (w is not None and figure(v) == figure(w))
        return v
    _walk(obj, s, n)
    return hit[0]


def replace(obj, wrong: str, right: str):
    if right == NO_DATE and ISO_DATE.match(wrong):   # a date field the AI guessed: empty it (words that print it stay)
        return _walk(obj, lambda x: None if x == wrong else x)
    w, r = _amount(wrong), _amount(right)
    num = (lambda _k, v: r if figure(v) == figure(w) else v) if w is not None and r is not None else None
    return _walk(obj, lambda x: x.replace(wrong, right), num)


def _note(c: dict) -> dict:
    return {"id": c["id"], "action": c["action"], "wrong": c["wrong"], "right": c["right_text"], "reason": c["reason"],
            "cite": c["cite"], "page": c.get("page")}


def _fix_deadline(s: dict, base_what: list[str], c: dict) -> str | None:
    """Correct the deadline whose AI text is closest to the fingerprint, in place. Returns why it needs review, or None."""
    i = max(range(len(base_what)), key=lambda k: (similar(base_what[k], c["fingerprint"] or ""), k == c["deadline_idx"]),
            default=None)
    if i is None or similar(base_what[i], c["fingerprint"] or "") < SIMILAR:
        return f"the meeting was summarized again and no deadline says {c['fingerprint']!r} now"
    if not found(s["deadlines"][i], c["wrong"]):
        return f"{c['wrong']!r} no longer appears in that deadline (the meeting was summarized again)"
    fixed = replace(s["deadlines"][i], c["wrong"], c["right_text"])
    fixed.setdefault("editor_corrections", []).append(_note(c))
    s["deadlines"][i] = fixed
    return None


def apply_meeting(summary: dict, corrs: list[dict]) -> tuple[dict, dict[int, str | None]]:
    """(corrected summary, {correction id: None if applied, else why it needs review})."""
    s = copy.deepcopy(summary)
    items = s.get("items") or []
    state: dict[int, str | None] = {}
    base_what = [d.get("what") or "" for d in s.get("deadlines") or []]   # as the AI wrote them: what fingerprints match
    for c in sorted(corrs, key=lambda c: c["id"]):
        if c.get("target_kind") == "meeting_deadline":
            state[c["id"]] = _fix_deadline(s, base_what, c)
            continue
        i = c["item_idx"]
        it = items[i] if 0 <= i < len(items) else None
        if it is None or (c["fingerprint"] and similar(it.get("title") or "", c["fingerprint"]) < SIMILAR):
            state[c["id"]] = (f"the meeting was summarized again and item {i + 1} is now "
                              f"{'gone' if it is None else repr(it.get('title'))}, not {c['fingerprint']!r}")
            continue
        if c["action"] == "remove":
            it["editor_removed"] = {"id": c["id"], "reason": c["reason"]}
            state[c["id"]] = None
            continue
        if not found(it, c["wrong"]):
            state[c["id"]] = f"{c['wrong']!r} no longer appears in item {i + 1} (the meeting was summarized again)"
            continue
        fixed = replace(it, c["wrong"], c["right_text"])
        fixed.setdefault("editor_corrections", []).append(_note(c))
        items[i] = fixed
        for k in MEETING_TEXT:
            if isinstance(s.get(k), str):
                s[k] = s[k].replace(c["wrong"], c["right_text"])
        state[c["id"]] = None
    return s, state


NOUN = {"meeting_item": "item", "meeting_deadline": "deadline", "document_page": "card"}
CARD_TEXT = ("headline", "summary")   # part-level text that repeats a section's figures


def _covers(sec: dict, page: int) -> bool:
    pages = sec.get("pages") or []
    return not pages or pages[0] <= page <= pages[-1]


def card_scope(card: dict, page: int) -> dict:
    """The part of a card about one page: its headline and summary, and the sections whose pages include it."""
    return {**{k: card.get(k) for k in CARD_TEXT}, "sections": [x for x in card.get("sections") or [] if _covers(x, page)]}


def _card_replace(card: dict, page: int, wrong: str, right: str) -> dict:
    out = dict(card)
    for k in CARD_TEXT:
        if isinstance(out.get(k), str):
            out[k] = out[k].replace(wrong, right)
    out["sections"] = [replace(x, wrong, right) if _covers(x, page) else x for x in card.get("sections") or []]
    return out


def apply_cards(cards: list[dict], corrs: list[dict]) -> tuple[list[dict], dict[int, str | None]]:
    """cards: [{part, page_from, page_to, card}] -> (corrected cards, state)."""
    out = [dict(c, card=copy.deepcopy(c["card"])) for c in cards]
    state: dict[int, str | None] = {}
    for c in sorted(corrs, key=lambda c: c["id"]):
        hits = 0
        for part in out:
            lo, hi = part["page_from"] or 1, part["page_to"] or 10**6
            if lo <= c["page"] <= hi and found(card_scope(part["card"], c["page"]), c["wrong"]):
                part["card"] = _card_replace(part["card"], c["page"], c["wrong"], c["right_text"])
                part["card"].setdefault("editor_corrections", []).append(_note(c))
                hits += 1
        state[c["id"]] = None if hits else f"{c['wrong']!r} no longer appears in the card for page {c['page']}"
    return out, state


def _live(conn, where: str, arg) -> list[dict]:
    return conn.execute(f"SELECT * FROM source_corrections WHERE revoked_at IS NULL AND {where} ORDER BY id", (arg,)).fetchall()


def _set_state(conn, state: dict[int, str | None]) -> None:
    for cid, why in state.items():
        conn.execute("UPDATE source_corrections SET status=%s, review_note=%s WHERE id=%s",
                     ("needs_review" if why else "live", why, cid))


def reapply_meeting(conn, meeting_id: int) -> dict:
    """Write summary = AI version + live corrections. Call after the AI rewrites a summary (with summary_ai cleared)."""
    row = conn.execute("SELECT summary, summary_ai FROM meeting_summaries WHERE meeting_id=%s", (meeting_id,)).fetchone()
    if row is None:
        return {}
    base = row["summary_ai"] or row["summary"]
    corrs = _live(conn, "meeting_id=%s", meeting_id)
    if not corrs:
        if row["summary_ai"] is not None:
            conn.execute("UPDATE meeting_summaries SET summary=summary_ai, summary_ai=NULL WHERE meeting_id=%s", (meeting_id,))
        return {}
    fixed, state = apply_meeting(base, corrs)
    conn.execute("UPDATE meeting_summaries SET summary=%s, summary_ai=%s WHERE meeting_id=%s",
                 (Jsonb(fixed), Jsonb(base), meeting_id))
    _set_state(conn, state)
    return state


def reapply_document(conn, document_id: int) -> dict:
    rows = conn.execute("""SELECT part, page_from, page_to, coalesce(card_ai, card) AS card, card_ai IS NOT NULL AS had
                             FROM document_cards WHERE document_id=%s ORDER BY part""", (document_id,)).fetchall()
    corrs = _live(conn, "document_id=%s", document_id)
    if not corrs:
        conn.execute("UPDATE document_cards SET card=card_ai, card_ai=NULL WHERE document_id=%s AND card_ai IS NOT NULL",
                     (document_id,))
        return {}
    fixed, state = apply_cards(rows, corrs)
    for part, base in zip(fixed, rows):
        conn.execute("UPDATE document_cards SET card=%s, card_ai=%s WHERE document_id=%s AND part=%s",
                     (Jsonb(part["card"]), Jsonb(base["card"]), document_id, part["part"]))
    _set_state(conn, state)
    return state


def _refresh_sources(conn, town_slug: str, meeting_id: int) -> None:
    """Key numbers whose source is this meeting carry its item title as their label: find their sources again."""
    from .ai import number_sources

    tids = [r["topic_id"] for r in conn.execute(
        """SELECT topic_id FROM topics WHERE town_slug=%s
            AND jsonb_path_exists(data, '$.key_numbers[*].source ? (@.meeting_id == $m)', jsonb_build_object('m', %s::int))""",
        (town_slug, meeting_id)).fetchall()]
    if tids:
        number_sources.backfill(conn, town_slug, tids, force=True)


def _target(conn, town_slug: str, d: dict) -> tuple[str, dict]:
    """(kind, the AI's current version of the target: the item, the deadline, or the covering cards)."""
    if d.get("meeting_id") is not None:
        row = conn.execute("SELECT coalesce(summary_ai, summary) AS s FROM meeting_summaries WHERE meeting_id=%s AND town_slug=%s",
                           (int(d["meeting_id"]), town_slug)).fetchone()
        s = (row["s"] or {}) if row else {}
        if d.get("deadline_idx") is not None:
            dues, i = s.get("deadlines") or [], int(d["deadline_idx"])
            if d.get("item_idx") is not None:
                raise ValueError("name an item or a deadline of the meeting, not both")
            if not 0 <= i < len(dues):
                raise ValueError(f"meeting {d['meeting_id']} has no deadline {i + 1}")
            return "meeting_deadline", dues[i]
        items = s.get("items") or []
        i = int(d.get("item_idx", -1))
        if not 0 <= i < len(items):
            raise ValueError(f"meeting {d['meeting_id']} has no summary item {i + 1}")
        return "meeting_item", items[i]
    if d.get("document_id") is not None:
        cards = conn.execute(
            """SELECT coalesce(card_ai, card) AS card FROM document_cards
                WHERE document_id=%s AND town_slug=%s AND coalesce(page_from,1) <= %s AND %s <= coalesce(page_to, 1000000)""",
            (int(d["document_id"]), town_slug, int(d["page"]), int(d["page"]))).fetchall()
        if not cards:
            raise ValueError(f"document {d['document_id']} has no card covering page {d['page']}")
        return "document_page", {"cards": [card_scope(c["card"], int(d["page"])) for c in cards]}
    raise ValueError("say which meeting item or document page to correct")


def save(conn, town_slug: str, d: dict, *, author: str) -> dict:
    """Add one correction (d: meeting_id + item_idx or deadline_idx, or document_id + page; action; wrong, right, cite, reason)."""
    from . import topics
    from .editor_content import dollar_figures, parse_citations, source_texts

    if not author.strip():
        raise ValueError("author is required")
    kind, target = _target(conn, town_slug, d)
    action = d.get("correction_action") or "correct"
    reason = (d.get("reason") or "").strip()
    problems = []
    if action not in ("correct", "remove"):
        problems.append("action must be correct or remove")
    if action == "remove" and kind != "meeting_item":
        problems.append("only a meeting summary item can be removed; correct the wording instead")
    if not reason:
        problems.append("say why (one line, kept in the log)")
    wrong = (d.get("wrong") or "").strip()
    right = (d.get("right") or "").strip()
    cite = None
    if action == "correct":
        if not wrong or not right:
            problems.append("give the wrong words as shown and what they should say")
        elif wrong == right:
            problems.append("the correction is the same as the original")
        elif not found(target, wrong):
            problems.append(f"{wrong!r} isn't in this {NOUN[kind]}: copy it exactly as shown")
        try:
            cites = parse_citations(d.get("cite"))
        except ValueError as e:
            cites = []
            problems.append(str(e))
        if len(cites) != 1:
            problems.append("cite the one page (or meeting) that prints the right version")
        else:
            cite = cites[0]
            if cite.get("meeting") is not None and kind != "document_page" and int(cite["meeting"]) == int(d["meeting_id"]):
                problems.append("cite the minutes or packet page that prints it, not this meeting's own summary")
            else:
                try:
                    [(_, text)] = source_texts(conn, town_slug, [cite])
                except ValueError as e:
                    problems.append(str(e))
                else:
                    nums = [v for v in [_amount(right)] if v is not None] or dollar_figures(right)
                    problems += [f"{figure(v)} isn't printed on the cited source" for v in nums if not number_in_quote(v, text)]
    if problems:
        raise ValueError("; ".join(problems))
    mid = int(d["meeting_id"]) if kind != "document_page" else None
    due = kind == "meeting_deadline"
    row = conn.execute(
        """INSERT INTO source_corrections (town_slug, target_kind, meeting_id, item_idx, deadline_idx, document_id, page, action,
                                          wrong, right_text, cite, reason, fingerprint, author)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (town_slug, kind, mid, int(d["item_idx"]) if mid and not due else None, int(d["deadline_idx"]) if due else None,
         None if mid else int(d["document_id"]), None if mid else int(d["page"]), action,
         wrong or None, right or None, Jsonb(cite) if cite else None, reason[:500],
         (target.get("what" if due else "title") or "") if mid else None, author)).fetchone()
    if action == "remove":
        ref = f"mi:{mid}:{int(d['item_idx'])}"
        refs = [r["ref"] for r in conn.execute(
            """UPDATE topic_mentions SET status='rejected', found_by='human'
                WHERE town_slug=%s AND ref=%s AND status <> 'rejected' RETURNING ref""", (town_slug, ref)).fetchall()]
        conn.execute("UPDATE source_corrections SET rejected_refs=%s WHERE id=%s", (refs, row["id"]))
    if mid:
        reapply_meeting(conn, mid)
        topics.sync_meeting(conn, town_slug, mid)
        _refresh_sources(conn, town_slug, mid)
    else:
        reapply_document(conn, int(d["document_id"]))
        topics.sync_document(conn, town_slug, int(d["document_id"]))
    conn.commit()
    return {"id": row["id"], "target_kind": kind}


def revoke(conn, town_slug: str, cid: int, *, by: str) -> dict:
    from . import topics

    row = conn.execute("""UPDATE source_corrections SET revoked_at=now(), revoked_by=%s
                           WHERE town_slug=%s AND id=%s AND revoked_at IS NULL RETURNING *""", (by, town_slug, cid)).fetchone()
    if row is None:
        raise ValueError(f"no correction {cid}")
    if row["rejected_refs"]:
        # Let the next sync propose the matches again, as the summary found them.
        conn.execute("DELETE FROM topic_mentions WHERE town_slug=%s AND ref = ANY(%s) AND found_by='human' AND status='rejected'",
                     (town_slug, row["rejected_refs"]))
    if row["meeting_id"]:
        reapply_meeting(conn, row["meeting_id"])
        topics.sync_meeting(conn, town_slug, row["meeting_id"])
        _refresh_sources(conn, town_slug, row["meeting_id"])
    else:
        reapply_document(conn, row["document_id"])
        topics.sync_document(conn, town_slug, row["document_id"])
    conn.commit()
    return {"revoked": cid}


def needs_review(conn, town_slug: str) -> list[dict]:
    return conn.execute("""SELECT * FROM source_corrections WHERE town_slug=%s AND revoked_at IS NULL AND status='needs_review'
                            ORDER BY created_at""", (town_slug,)).fetchall()
