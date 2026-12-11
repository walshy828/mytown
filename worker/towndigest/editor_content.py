"""What an editor adds to a topic page (docs/admin-curation-design.md, build step 4).

Four kinds, each checked against the record before it is saved:

  summary         text written from sources: at least one cite, and every dollar figure in it printed on a cited page
  note            the editor's own note or analysis: shown as such; cites optional
  key_number      label, value, unit, as_of, is_estimate: the figure must be printed on a cited page (or meeting summary)
  timeline_event  date, board, what happened: one cite (the meeting, or the document page)

Cites are {"doc": id, "page": n} or {"meeting": id}. The admin form accepts this site's own links
(/documents/12?page=4, /meetings/45) or "doc 12 p 4" / "meeting 45", one per line.

Additions never change the topic's score. With feeds_ai, the topic writer gets them as established facts
(topic_passes.export_dossiers: EDITOR ADDITIONS) and must not repeat them; MCP get_topic returns them too.
"""
from __future__ import annotations

import json
import re

from psycopg.types.json import Jsonb

from .ai.cards import number_in_quote, split_pages
from .curation import figure
from .topics import alias_map, resolve

KINDS = ("summary", "note", "key_number", "timeline_event")
UNITS = ("usd", "pct", "count", "usd_per_1000", "other")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

_CITE_PATTERNS = [
    (re.compile(r"/documents/(\d+)\?(?:[^\s#]*&)?page=(\d+)"), "doc"),
    (re.compile(r"\bdoc(?:ument)?\s*#?(\d+)\s*[,;]?\s*(?:p\.?|page)\s*(\d+)", re.I), "doc"),
    (re.compile(r"/meetings/(\d+)"), "meeting"),
    (re.compile(r"\bmeeting\s*#?(\d+)", re.I), "meeting"),
]
_DOLLARS = re.compile(r"\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(million|billion|thousand|[mbk])?\b", re.I)
_SCALE = {"million": 1e6, "m": 1e6, "billion": 1e9, "b": 1e9, "thousand": 1e3, "k": 1e3}


def parse_citations(raw) -> list[dict]:
    """Cites from a list of dicts, or from text (one per line: a link on this site, 'doc 12 p 4', 'meeting 45')."""
    if isinstance(raw, list):
        out = []
        for c in raw:
            if isinstance(c, dict) and c.get("doc") and c.get("page"):
                out.append({"doc": int(c["doc"]), "page": int(c["page"])})
            elif isinstance(c, dict) and c.get("meeting"):
                out.append({"meeting": int(c["meeting"])})
            else:
                raise ValueError(f"a source must be {{doc, page}} or {{meeting}}, not {c!r}")
        return out
    out = []
    for line in str(raw or "").splitlines():
        line = line.strip()
        if not line:
            continue
        for pat, kind in _CITE_PATTERNS:
            m = pat.search(line)
            if m:
                out.append({"doc": int(m.group(1)), "page": int(m.group(2))} if kind == "doc" else {"meeting": int(m.group(1))})
                break
        else:
            raise ValueError(f"can't read the source '{line[:80]}': paste the page's link from this site "
                             "(a document page or a meeting), or write 'doc 12 p 4' / 'meeting 45'")
    return list({json.dumps(c, sort_keys=True): c for c in out}.values())


def source_texts(conn, town_slug: str, cites: list[dict]) -> list[tuple[dict, str]]:
    """(cite, text) for each cite; raises if a document, page or meeting doesn't exist."""
    out = []
    for c in cites:
        if "doc" in c:
            d = conn.execute("SELECT body FROM documents WHERE id=%s AND town_slug=%s", (c["doc"], town_slug)).fetchone()
            if d is None:
                raise ValueError(f"no document {c['doc']}")
            pages = split_pages(d["body"] or "") or {1: d["body"] or ""}
            if c["page"] not in pages:
                raise ValueError(f"document {c['doc']} has no page {c['page']} (it has {len(pages)})")
            out.append((c, pages[c["page"]]))
        else:
            m = conn.execute(
                """SELECT s.summary FROM meetings mt LEFT JOIN meeting_summaries s ON s.meeting_id=mt.id
                    WHERE mt.id=%s AND mt.town_slug=%s""", (c["meeting"], town_slug)).fetchone()
            if m is None:
                raise ValueError(f"no meeting {c['meeting']}")
            out.append((c, json.dumps(m["summary"] or {}, ensure_ascii=False)))
    return out


def dollar_figures(text: str) -> list[float]:
    out = []
    for whole, frac, scale in _DOLLARS.findall(text or ""):
        v = float(whole.replace(",", "") + (frac or ""))
        out.append(v * _SCALE.get(scale.lower(), 1) if scale else v)
    return out


def _name(c: dict) -> str:
    return f"document {c['doc']} page {c['page']}" if "doc" in c else f"meeting {c['meeting']}"


def check(conn, town_slug: str, item: dict) -> list[str]:
    """Problems with one addition (empty = OK to save). Fills item['citations'] with the parsed cites."""
    kind = item.get("kind")
    if kind not in KINDS:
        return [f"kind must be one of {', '.join(KINDS)}"]
    problems = []
    try:
        cites = parse_citations(item.get("citations"))
        texts = source_texts(conn, town_slug, cites)
    except ValueError as e:
        return [str(e)]
    item["citations"] = cites
    body, data = (item.get("body") or "").strip(), item.get("data") or {}
    if kind in ("summary", "note") and not body:
        problems.append("write the text")
    if kind in ("summary", "key_number", "timeline_event") and not cites:
        problems.append("add the source it comes from")
    if kind == "summary":
        missing = [v for v in dollar_figures(body) if not any(number_in_quote(v, t) for _, t in texts)]
        problems += [f"${v:,.0f} isn't printed on any cited page: cite the page that prints it, or make this an "
                     "editor's note" for v in missing]
    if kind == "key_number":
        if not (data.get("label") or "").strip():
            problems.append("give the number a label")
        if data.get("unit") not in UNITS:
            problems.append(f"unit must be one of {', '.join(UNITS)}")
        try:
            v = float(data.get("value"))
        except (TypeError, ValueError):
            problems.append("value must be a number")
        else:
            if texts and not any(number_in_quote(v, t) for _, t in texts):
                problems.append(f"{figure(v)} isn't printed on {', '.join(_name(c) for c, _ in texts)}")
        if data.get("as_of") and not DATE.match(str(data["as_of"])):
            problems.append("as of must be YYYY-MM-DD")
    if kind == "timeline_event":
        if not DATE.match(str(data.get("date") or "")):
            problems.append("date must be YYYY-MM-DD")
        if not body:
            problems.append("say what happened")
    return problems


def _clean_data(kind: str, data: dict) -> dict:
    if kind == "key_number":
        return {"label": data["label"].strip()[:200], "value": float(data["value"]), "unit": data["unit"],
                "as_of": data.get("as_of") or None, "is_estimate": bool(data.get("is_estimate"))}
    if kind == "timeline_event":
        return {"date": data["date"], "body": (data.get("body") or "").strip()[:120] or None}
    return {}


def save(conn, town_slug: str, item: dict, *, author: str) -> dict:
    """Add (no id) or change (id) one addition. Raises ValueError with every problem at once."""
    if not author.strip():
        raise ValueError("author is required")
    tid = resolve(alias_map(conn, town_slug), str(item.get("topic_id") or ""))
    if not conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, tid)).fetchone():
        raise ValueError(f"no topic {item.get('topic_id')}")
    if problems := check(conn, town_slug, item):
        raise ValueError("; ".join(problems))
    kind = item["kind"]
    vals = ((item.get("title") or "").strip()[:200] or None, (item.get("body") or "").strip()[:20000] or None,
            Jsonb(_clean_data(kind, item.get("data") or {})), Jsonb(item["citations"]), bool(item.get("feeds_ai", True)))
    if item.get("id"):
        row = conn.execute(
            """UPDATE editor_content SET title=%s, body=%s, data=%s, citations=%s, feeds_ai=%s, updated_by=%s, updated_at=now()
                WHERE town_slug=%s AND id=%s AND topic_id=%s AND kind=%s AND archived_at IS NULL RETURNING id""",
            (*vals, author, town_slug, int(item["id"]), tid, kind)).fetchone()
        if row is None:
            raise ValueError(f"no editor item {item['id']} on {tid}")
    else:
        row = conn.execute(
            """INSERT INTO editor_content (title, body, data, citations, feeds_ai, author, town_slug, topic_id, kind, position)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,
                       (SELECT coalesce(max(position), 0) + 1 FROM editor_content WHERE town_slug=%s AND topic_id=%s))
               RETURNING id""", (*vals, author, town_slug, tid, kind, town_slug, tid)).fetchone()
    conn.commit()
    return {"id": row["id"], "topic_id": tid, "kind": kind}


def archive(conn, town_slug: str, item_id: int, *, by: str) -> dict:
    row = conn.execute("""UPDATE editor_content SET archived_at=now(), updated_by=%s
                           WHERE town_slug=%s AND id=%s AND archived_at IS NULL RETURNING topic_id""",
                       (by, town_slug, item_id)).fetchone()
    if row is None:
        raise ValueError(f"no editor item {item_id}")
    conn.commit()
    return {"archived": item_id, "topic_id": row["topic_id"]}


def live(conn, town_slug: str, topic_id: str, *, for_ai: bool = False) -> list[dict]:
    return conn.execute(
        f"""SELECT id, kind, title, body, data, citations, feeds_ai, author, created_at, updated_at FROM editor_content
             WHERE town_slug=%s AND topic_id=%s AND archived_at IS NULL {'AND feeds_ai' if for_ai else ''}
             ORDER BY position, id""", (town_slug, topic_id)).fetchall()


def prompt_block(items: list[dict]) -> str:
    """EDITOR ADDITIONS for the topic writer: established facts it builds on and does not repeat."""
    lines = []
    for it in items:
        src = "; ".join(_name(c) for c in it["citations"]) or "the editor"
        d = it["data"] or {}
        if it["kind"] == "key_number":
            lines.append(f"- key number (shown already, do not repeat): {d['label']} = {figure(d['value'])} {d['unit']}"
                         f"{' (estimate)' if d.get('is_estimate') else ''}{', as of ' + d['as_of'] if d.get('as_of') else ''} [{src}]")
        elif it["kind"] == "timeline_event":
            lines.append(f"- timeline event (shown already, do not repeat): {d['date']} {d.get('body') or ''}: {it['body']} [{src}]")
        else:
            label = "editor summary" if it["kind"] == "summary" else "editor's note (their analysis)"
            lines.append(f"- {label}{': ' + it['title'] if it['title'] else ''} [{src}]\n  " + (it["body"] or "").replace("\n", "\n  "))
    return "\n".join(lines) or "nothing"
