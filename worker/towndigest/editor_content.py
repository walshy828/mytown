"""What an editor adds to a topic page (docs/admin-curation-design.md, build step 4).

Each kind is checked against the record before it is saved:

  summary         text written from sources: at least one cite, and every dollar figure in it printed on a cited page
  note            the editor's own note or analysis: shown as such; cites optional
  key_number      label, value, unit, as_of, is_estimate: the figure must be printed on a cited page (or meeting summary)
  timeline_event  date, board, what happened: one cite (the meeting, or the document page)
  slides          pages of one stored PDF to show as pictures, each with a caption (at most MAX_SLIDES); the pages
                  become the cites, and page_images renders them when saved
  chart           rows pasted from a table (label, value[, value]) drawn as bars, a before/after comparison or a
                  line; every value must be printed on a cited page (no totals or changes worked out by hand)
  image           a picture the editor uploads (uploads.py: PNG, JPEG or WebP, 5 MB): alt text, caption and a credit line
                  are required; cites are optional; its contents can't be checked, so it is shown as the editor's graphic

also_on puts an item on the Schools or Money page too (ALSO_ON), linked back to its topic.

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

KINDS = ("summary", "note", "key_number", "timeline_event", "slides", "chart", "image")
ALSO_ON = ("page:schools", "page:budget")
MAX_SLIDES = 12
CHART_FORMS = {"bars": 1, "compare": 2, "line": 1}     # form -> how many value columns
CHART_UNITS = ("usd", "pct", "count")
MAX_CHART_ROWS = 24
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


_SLIDE_LINE = re.compile(r"^\s*(?:p(?:age)?\.?\s*)?(\d{1,4})\s*[:.)\-–—|]?\s*(.*)$", re.I)


def parse_doc(raw) -> int:
    """A document id from a number or a link to it on this site (/documents/154?page=3)."""
    m = re.search(r"/documents/(\d+)", str(raw or "")) or re.fullmatch(r"\s*(?:doc(?:ument)?\s*#?)?(\d+)\s*", str(raw or ""), re.I)
    if not m:
        raise ValueError("give the document: paste its link from this site, or its number")
    return int(m.group(1))


def parse_slides(raw) -> list[dict]:
    """[{page, caption}] from a list, or from lines like '12 Enrollment by grade' / 'p. 4: Budget drivers'."""
    if isinstance(raw, list):
        out = [{"page": int(x["page"]), "caption": str(x.get("caption") or "").strip()[:300]} for x in raw]
    else:
        out = []
        for line in str(raw or "").splitlines():
            if not line.strip():
                continue
            m = _SLIDE_LINE.match(line)
            if not m:
                raise ValueError(f"start each line with a page number: '{line[:60]}'")
            out.append({"page": int(m.group(1)), "caption": m.group(2).strip()[:300]})
    if len({x["page"] for x in out}) != len(out):
        raise ValueError("a page is listed twice")
    return out


def _cells(line: str) -> list[str]:
    """Cells of one pasted row: tabs (from a spreadsheet), pipes, or commas that aren't thousands separators."""
    line = line.strip().strip("|")
    if "\t" in line:
        return [c.strip() for c in line.split("\t")]
    if "|" in line:
        return [c.strip() for c in line.split("|")]
    # Commas: "School lines, $1,234,567, 12" -> split only on a comma not followed by exactly three digits.
    return [c.strip() for c in re.split(r",(?!\d{3}(?:\D|$))", line)]


def parse_amount(cell: str) -> float | None:
    """$1,234,567 / 12.5% / (1,000) / -3.2 / $2.61M -> a number; None when the cell isn't one."""
    c = cell.strip().replace("\u2212", "-")
    neg = c.startswith("(") and c.endswith(")")
    c = c.strip("()").replace("$", "").replace(",", "").replace("%", "").strip()
    m = re.fullmatch(r"(-?\d+(?:\.\d+)?)\s*([kmb])?", c, re.I)
    if not m:
        return None
    v = float(m.group(1)) * {"k": 1e3, "m": 1e6, "b": 1e9}.get((m.group(2) or "").lower(), 1)
    return -v if neg else v


def parse_rows(raw, columns: int) -> tuple[list[str], list[dict]]:
    """(series names, [{label, values}]) from pasted lines. A first line whose value cells aren't numbers is the header."""
    if isinstance(raw, dict):
        return list(raw.get("series") or []), [{"label": r["label"], "values": [float(v) for v in r["values"]]} for r in raw["rows"]]
    lines = [ln for ln in str(raw or "").splitlines() if ln.strip()]
    series: list[str] = []
    rows = []
    for i, line in enumerate(lines):
        cells = _cells(line)
        if len(cells) != columns + 1:
            raise ValueError(f"each row needs a label and {columns} value{'s' if columns > 1 else ''}: '{line[:60]}'")
        vals = [parse_amount(c) for c in cells[1:]]
        if i == 0 and all(v is None for v in vals):
            series = cells[1:]
            continue
        if any(v is None for v in vals):
            raise ValueError(f"not a number in '{line[:60]}'")
        if not cells[0]:
            raise ValueError(f"a row has no label: '{line[:60]}'")
        rows.append({"label": cells[0][:80], "values": vals})
    if len({r["label"] for r in rows}) != len(rows):
        raise ValueError("two rows have the same label")
    return [x[:40] for x in series], rows


def _name(c: dict) -> str:
    return f"document {c['doc']} page {c['page']}" if "doc" in c else f"meeting {c['meeting']}"


def check(conn, town_slug: str, item: dict) -> list[str]:
    """Problems with one addition (empty = OK to save). Fills item['citations'] with the parsed cites."""
    kind = item.get("kind")
    if kind not in KINDS:
        return [f"kind must be one of {', '.join(KINDS)}"]
    problems = []
    also = list(item.get("also_on") or [])
    if bad := [a for a in also if a not in ALSO_ON]:
        return [f"also_on can only be {', '.join(ALSO_ON)}, not {', '.join(bad)}"]
    if kind == "slides":
        try:
            data = item.get("data") or {}
            doc = parse_doc(data.get("doc"))
            slides = parse_slides(data.get("pages"))
        except ValueError as e:
            return [str(e)]
        if not slides:
            return ["list at least one page"]
        if len(slides) > MAX_SLIDES:
            return [f"at most {MAX_SLIDES} slides in one block"]
        item["data"] = {"doc": doc, "pages": slides}
        item["citations"] = [{"doc": doc, "page": x["page"]} for x in slides]
    if kind == "chart":
        data = item.get("data") or {}
        form, unit = data.get("form"), data.get("unit")
        if form not in CHART_FORMS:
            return [f"chart form must be one of {', '.join(CHART_FORMS)}"]
        if unit not in CHART_UNITS:
            return [f"chart unit must be one of {', '.join(CHART_UNITS)}"]
        try:
            series, rows = parse_rows(data.get("rows"), CHART_FORMS[form])
        except ValueError as e:
            return [str(e)]
        if not 2 <= len(rows) <= MAX_CHART_ROWS:
            return [f"a chart needs 2 to {MAX_CHART_ROWS} rows"]
        if form == "compare" and len(series) != 2:
            return ["a before/after chart needs a header row naming its two columns, e.g. 'Line, FY27, FY28'"]
        item["data"] = {"form": form, "unit": unit, "series": series, "rows": rows}
    if kind == "image":
        from . import uploads

        data = item.get("data") or {}
        if item.get("upload"):
            try:
                item["_image"] = uploads.decode(item["upload"])
            except ValueError as e:
                return [str(e)]
        elif not data.get("upload_id") or not conn.execute(
                "SELECT 1 FROM uploads WHERE town_slug=%s AND id=%s", (town_slug, int(data["upload_id"]))).fetchone():
            return ["choose a picture to upload"]
        clean = {k: (str(data.get(k) or "")).strip() for k in ("alt", "caption", "credit")}
        if len(clean["alt"]) < 10:
            problems.append("describe the picture for people who can't see it (alt text, at least a sentence)")
        if not clean["caption"]:
            problems.append("write a caption")
        if not clean["credit"]:
            problems.append("say where it comes from (e.g. 'Made by the editor from the FY28 budget book')")
        item["data"] = {"upload_id": data.get("upload_id"), **clean}
    try:
        cites = parse_citations(item.get("citations"))
        texts = source_texts(conn, town_slug, cites)
    except ValueError as e:
        return [str(e)]
    item["citations"] = cites
    body, data = (item.get("body") or "").strip(), item.get("data") or {}
    if kind in ("summary", "note") and not body:
        problems.append("write the text")
    if kind in ("summary", "key_number", "timeline_event", "chart") and not cites:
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
    if kind == "chart":
        if not (item.get("title") or "").strip():
            problems.append("give the chart a title")
        if texts:
            missing = [f"{r['label']}: {figure(v)}" for r in item["data"]["rows"] for v in r["values"]
                       if not any(number_in_quote(v, t) for _, t in texts)]
            if missing:
                problems.append("not printed on the cited pages: " + "; ".join(missing[:6])
                                + (f" (and {len(missing) - 6} more)" if len(missing) > 6 else "")
                                + ". Cite the pages that print them; charts show only printed figures")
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
    if kind == "slides":
        return {"doc": data["doc"], "pages": data["pages"]}
    if kind == "chart":
        return {k: data[k] for k in ("form", "unit", "series", "rows")}
    if kind == "image":
        return {"upload_id": int(data["upload_id"]), "alt": data["alt"][:1000], "caption": data["caption"][:500],
                "credit": data["credit"][:300]}
    return {}


def save(conn, town_slug: str, item: dict, *, author: str, images=None) -> dict:
    """Add (no id) or change (id) one addition. Raises ValueError with every problem at once.
    images(doc_id, pages) draws slide pictures (page_images.ensure); without it slides are saved undrawn (tests)."""
    if not author.strip():
        raise ValueError("author is required")
    tid = resolve(alias_map(conn, town_slug), str(item.get("topic_id") or ""))
    if not conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, tid)).fetchone():
        raise ValueError(f"no topic {item.get('topic_id')}")
    if problems := check(conn, town_slug, item):
        raise ValueError("; ".join(problems))
    kind = item["kind"]
    if kind == "image" and item.get("_image"):
        from . import uploads

        item["data"]["upload_id"] = uploads.store(conn, town_slug, item.pop("_image"),
                                                  filename=(item.get("upload") or {}).get("name"), author=author)
    if kind == "slides" and images:
        images(item["data"]["doc"], [x["page"] for x in item["data"]["pages"]])   # raises if the PDF can't be had
    also = sorted(set(item.get("also_on") or []))
    vals = ((item.get("title") or "").strip()[:200] or None, (item.get("body") or "").strip()[:20000] or None,
            Jsonb(_clean_data(kind, item.get("data") or {})), Jsonb(item["citations"]), bool(item.get("feeds_ai", True)))
    if item.get("id"):
        row = conn.execute(
            """UPDATE editor_content SET title=%s, body=%s, data=%s, citations=%s, feeds_ai=%s, also_on=%s, updated_by=%s,
                      updated_at=now()
                WHERE town_slug=%s AND id=%s AND topic_id=%s AND kind=%s AND archived_at IS NULL RETURNING id""",
            (*vals, also, author, town_slug, int(item["id"]), tid, kind)).fetchone()
        if row is None:
            raise ValueError(f"no editor item {item['id']} on {tid}")
    else:
        row = conn.execute(
            """INSERT INTO editor_content (title, body, data, citations, feeds_ai, also_on, author, town_slug, topic_id, kind,
                                          position)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,
                       (SELECT coalesce(max(position), 0) + 1 FROM editor_content WHERE town_slug=%s AND topic_id=%s))
               RETURNING id""", (*vals, also, author, town_slug, tid, kind, town_slug, tid)).fetchone()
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
        f"""SELECT id, kind, title, body, data, citations, feeds_ai, also_on, author, created_at, updated_at FROM editor_content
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
        elif it["kind"] == "slides":
            pages = "; ".join(f"page {x['page']}" + (f" ({x['caption']})" if x["caption"] else "") for x in d["pages"])
            lines.append(f"- slides shown on the page{': ' + it['title'] if it['title'] else ''}: document {d['doc']}, {pages}"
                         + (f"\n  {it['body']}" if it["body"] else ""))
        elif it["kind"] == "image":
            lines.append(f"- picture shown on the page (the editor's own graphic; its contents are not checked, do not quote "
                         f"figures from it): {d['caption']}. Shows: {d['alt']} ({d['credit']})")
        elif it["kind"] == "chart":
            cols = " / ".join(d["series"]) if d["series"] else d["unit"]
            rows = "; ".join(f"{r['label']} " + " / ".join(figure(v) for v in r["values"]) for r in d["rows"])
            lines.append(f"- chart shown on the page: {it['title']} ({cols}, {d['unit']}): {rows} [{src}]")
        elif it["kind"] == "timeline_event":
            lines.append(f"- timeline event (shown already, do not repeat): {d['date']} {d.get('body') or ''}: {it['body']} [{src}]")
        else:
            label = "editor summary" if it["kind"] == "summary" else "editor's note (their analysis)"
            lines.append(f"- {label}{': ' + it['title'] if it['title'] else ''} [{src}]\n  " + (it["body"] or "").replace("\n", "\n  "))
    return "\n".join(lines) or "nothing"
