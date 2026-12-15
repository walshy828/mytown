"""Pass A: document cards. One structured card per part of a document (schemas.DocumentCard), cached by input hash.

A short document is one part. A long one (an annual report, 400-600K characters) is split at its
"--- page N ---" markers into parts of about PART_CHARS, so a small model reads each part whole.

Hand-off to Claude agents (the town-reader agent, on Haiku), like the catalog triage:
  towndigest cards --town X --export DIR [--doc ID ...] [--doc-type report] [--high-value] [--limit N]
      writes, per part, card-in-<doc>-<part>.md (instructions + input), the JSON schema, and cards-manifest.json
  the agent writes card-out-<doc>-<part>.json (the card only) and checks it with
  towndigest cards --validate DIR/card-out-<doc>-<part>.json
      schema, page ranges, and that every quote is really on the page it cites
  towndigest cards --town X --import DIR/card-out-*.json
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from psycopg.types.json import Jsonb
from pydantic import ValidationError

from ..goals import goal_lines
from ..textutil import sha256
from .clean import clean_pages, dedupe_pages
from .prompts import CARD_SYSTEM
from .schemas import CARD_PROMPT_VERSION, DocumentCard, strict_schema
from ..topics import propose_unknown, sync_document, topic_lines
from .summarize import known_topics

PART_CHARS = 60_000
PAGE_RE = re.compile(r"^--- page (\d+)(?: \([^)\n]*\))? ---[ \t]*$", re.M)   # "--- page 7 (scanned; text read by OCR) ---" too
MANIFEST = "cards-manifest.json"
SHARED = "cards-shared.md"   # instructions and TOWN GOALS, read once per agent instead of in every task file


# ---------------- parts ----------------

def split_pages(body: str) -> dict[int, str]:
    """Page number -> text, from the '--- page N ---' markers. Text without markers is page 1."""
    marks = list(PAGE_RE.finditer(body or ""))
    if not marks:
        return {1: body or ""}
    pages: dict[int, str] = {}
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(body)
        n = int(m.group(1))
        pages[n] = pages.get(n, "") + body[m.end():end]
    return pages


def split_parts(body: str, max_chars: int | None = None) -> list[tuple[int, int]]:
    """(first page, last page) of each part; whole pages only, each part about max_chars or less
    (a single page longer than that is a part of its own)."""
    max_chars = max_chars or PART_CHARS
    pages = split_pages(body)
    parts: list[tuple[int, int]] = []
    start, size = None, 0
    for n, text in pages.items():
        if start is not None and size + len(text) > max_chars:
            parts.append((start, prev))
            start, size = None, 0
        if start is None:
            start = n
        size += len(text)
        prev = n
    if start is not None:
        parts.append((start, prev))
    return parts


def part_text(pages: dict[int, str], first: int, last: int) -> str:
    return "".join(f"--- page {n} ---{t}" for n, t in pages.items() if first <= n <= last)


def part_hash(pages: dict[int, str], first: int, last: int) -> str:
    """Hash of one part's own text: re-reading a document (OCR) only redoes the parts whose pages changed."""
    text = " ".join(part_text(pages, first, last).split())   # spacing differs between PDF text extractors
    return sha256(f"{CARD_PROMPT_VERSION}|{first}-{last}|" + sha256(text))


def doc_parts(body: str, stored: list[tuple[int, int]], max_chars: int | None = None) -> list[tuple[int, int]]:
    """The parts to card: page ranges that already have a card are kept as they are (so a re-read only redoes the
    parts whose text changed), and the pages between them are split afresh. Stored ranges that no longer fit the
    document (pages gone, overlaps) are dropped."""
    pages = split_pages(body)
    order = sorted(pages)
    at = {n: i for i, n in enumerate(order)}
    keep: list[tuple[int, int]] = []
    for f, l in sorted(stored):
        if f in at and l in at and at[f] <= at[l] and (not keep or at[f] > at[keep[-1][1]]):
            keep.append((f, l))
    out: list[tuple[int, int]] = []
    gap: list[int] = []

    def flush():
        if gap:
            out.extend(split_parts("".join(f"--- page {n} ---{pages[n]}" for n in gap), max_chars))
            gap.clear()

    k = 0
    i = 0
    while i < len(order):
        n = order[i]
        if k < len(keep) and n == keep[k][0]:
            flush()
            out.append(keep[k])
            i = at[keep[k][1]] + 1
            k += 1
        else:
            gap.append(n)
            i += 1
    flush()
    return out


def renumber(conn, document_id: int, parts: list[tuple[int, int]]) -> None:
    """Give stored cards the part numbers of the current split; drop cards whose range is no longer a part."""
    conn.execute("UPDATE document_cards SET part = -part WHERE document_id=%s", (document_id,))
    for i, (f, l) in enumerate(parts, 1):
        conn.execute("UPDATE document_cards SET part=%s, parts=%s WHERE document_id=%s AND part < 0 AND page_from=%s AND page_to=%s",
                     (i, len(parts), document_id, f, l))
    conn.execute("DELETE FROM document_cards WHERE document_id=%s AND part < 0", (document_id,))
    conn.commit()


def stored_ranges(conn, document_id: int) -> list[tuple[int, int]]:
    return [(r["page_from"], r["page_to"]) for r in conn.execute(
        "SELECT page_from, page_to FROM document_cards WHERE document_id=%s ORDER BY part", (document_id,))]


# ---------------- prompt ----------------

def low_conf_pages(meta: dict, first: int, last: int) -> list[int]:
    return [p for p in (meta.get("low_confidence_pages") or []) if first <= p <= last]


def build_card_input(doc: dict, part: int, parts: int, first: int, last: int, text: str, *,
                     town_name: str, topics: list[dict], goals: list[str] | None) -> str:
    """The model's input for one part. `text` should already be cleaned (clean.clean_pages). With goals=None the
    TOWN GOALS list is in the folder's shared file instead (agent hand-off); KNOWN TOPICS gives briefs only for
    topics this part names."""
    meta = doc.get("meta") or {}
    cat = meta.get("catalog") or {}
    head = [
        f"TOWN: {town_name}",
        f"DOCUMENT: {doc['title'] or '(untitled)'}  (document id {doc['id']})",
        f"SOURCE URL: {doc['url']}",
        f"CATALOG: type {cat.get('doc_type') or '?'}, board {cat.get('board') or '?'}, year {cat.get('year') or '?'}",
        f"PART: {part} of {parts}, pages {first}-{last}",
    ]
    if meta.get("text_method") in ("ocr", "mixed"):
        low = low_conf_pages(meta, first, last)
        ocr = [p for p in (meta.get("ocr_pages") or []) if first <= p <= last]
        if ocr or meta.get("text_method") == "ocr":
            head.append("SCANNED: " + (f"pages {', '.join(map(str, ocr))} of this part were" if ocr else "this document was")
                        + " read by OCR, so names and numbers there may contain reading errors."
                        + (f" Low-confidence pages: {', '.join(map(str, low))}." if low else ""))
    head.append("KNOWN TOPICS: " + topic_lines(topics, text))
    head.append(f"TOWN GOALS: listed in {SHARED} in this folder (use those ids in goal_ids)." if goals is None else
                "TOWN GOALS (adopted by the Select Board; use these ids in goal_ids):\n" + ("\n".join(goals) or "none"))
    return "\n".join(head) + f"\n\n===== TEXT (pages {first}-{last}) =====\n{text}"


# ---------------- checks ----------------

def _norm(s: str) -> str:
    return " ".join(re.sub(r"[^0-9a-z]+", " ", s.lower()).split())


_WORDS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen " \
         "seventeen eighteen nineteen twenty".split()
_ORDINALS = "first second third fourth fifth sixth seventh eighth ninth tenth".split()
_SCALE = {"billion": 1e9, "million": 1e6, "mg": 1e6, "k": 1e3, "thousand": 1e3}


def number_in_quote(value: float, quote: str) -> bool:
    """Does the quote print this number? Separators are ignored (OCR prints 2,498,035 as 2.498.035), and
    "seven", "fifth", "$3.788 billion", "327 MG", "$241k" count."""
    q = quote.lower()
    flat = re.sub(r"[,.$\s']", "", q)
    v = abs(float(value))  # a loss prints as "(1,234)" or "-1,234": match the digits
    iv = int(round(v))
    if v == iv and str(iv) in flat:
        return True
    if v != iv and (re.sub(r"\D", "", f"{v:g}") in flat or re.sub(r"\D", "", f"{v:.2f}") in flat):
        return True
    if 0 < v < 1 and re.search(rf"(?<!\d)\.{f'{v:.2f}'[2:]}(?!\d)", q):
        return True  # "$.50/hour" prints 0.50 without its leading zero
    if iv == 1 or (v == iv and iv < len(_WORDS) and re.search(rf"\b{_WORDS[iv]}\b", q)):
        return True
    if v == iv and 1 <= iv <= len(_ORDINALS) and re.search(rf"\b{_ORDINALS[iv - 1]}\b", q):
        return True
    for x, unit in re.findall(r"(\d[\d,]*(?:\.\d+)?)\s*(billion|million|thousand|mg|k)\b", q):
        if abs(float(x.replace(",", "")) * _SCALE[unit] - v) <= _SCALE[unit] * 0.006:
            return True
    return False


def _numbers(card: DocumentCard):
    for s in card.sections:
        for it in s.metrics:
            yield f"{s.name} / metric '{it.label}'", it.value, it.source
        for it in s.money:
            yield f"{s.name} / money '{it.label}'", it.amount_usd, it.source


def _cites(card: DocumentCard):
    for s in card.sections:
        for kind, items in (("metric", s.metrics), ("money", s.money), ("commitment", s.commitments),
                            ("initiative", s.initiatives)):
            for it in items:
                yield f"{s.name} / {kind} '{getattr(it, 'label', None) or getattr(it, 'what', None) or it.topic}'", it.source


def check_card(card: DocumentCard, pages: dict[int, str], first: int, last: int,
               goal_ids: set[str] | None = None) -> list[str]:
    """Problems that make a card unusable: a cited page outside the part, a quote not found on its page
    (or the page next to it, since a quote may run across a page break), section pages out of range, unknown goal ids."""
    problems: list[str] = []
    normed = {n: _norm(t) for n, t in pages.items()}
    # the model read cleaned text (running headers dropped): a quote across a page break is found there
    tidy = {n: _norm(t) for n, t in clean_pages(pages).items()}
    for where, c in _cites(card):
        if c.page is None or not first <= c.page <= last:
            problems.append(f"{where}: page {c.page} is outside this part (pages {first}-{last})")
            continue
        frags = [_norm(f) for f in re.split(r"\.\.\.|…", c.quote) if _norm(f)]
        if not frags:
            problems.append(f"{where}: empty quote")
            continue
        near = " ".join(normed.get(n, "") for n in (c.page - 1, c.page, c.page + 1))
        near_tidy = " ".join(tidy.get(n, "") for n in (c.page - 1, c.page, c.page + 1))
        if not (all(f in near for f in frags) or all(f in near_tidy for f in frags)):
            problems.append(f"{where}: quote not found on page {c.page}: {c.quote[:80]!r}")
    for where, value, c in _numbers(card):
        if c.read_from == "text" and not number_in_quote(value, c.quote):
            problems.append(f"{where}: {value:g} is not in its quote {c.quote[:60]!r} (quote the line that prints it; "
                            "use read_from page_image only for a number read from the page image)")
    for s in card.sections:
        if s.pages and not all(first <= p <= last for p in s.pages):
            problems.append(f"section {s.name!r}: pages {s.pages} outside this part ({first}-{last})")
        if goal_ids is not None:
            bad = [g for g in s.goal_ids if g not in goal_ids]
            if bad:
                problems.append(f"section {s.name!r}: unknown goal ids {bad}")
    return problems


# ---------------- export / validate / import ----------------

def _docs(conn, town_slug: str, *, doc_ids: list[int] | None, doc_type: str | None, high_value: bool,
          limit: int | None) -> list[dict]:
    where, args = ["d.town_slug=%s", "d.body IS NOT NULL", "length(d.body) > 200"], [town_slug]
    if doc_ids:
        where.append("d.id = ANY(%s)")
        args.append(doc_ids)
    if doc_type:
        where.append("c.doc_type=%s")
        args.append(doc_type)
    if high_value:
        where.append("(c.high_value OR (d.meta->>'high_value')::boolean)")
    if not doc_ids:
        where.append("d.kind IN ('catalog_doc', 'town_doc')")
    sql = f"""SELECT d.id, d.title, d.url, d.content_hash, d.body, d.meta FROM documents d
                LEFT JOIN doc_catalog c ON c.document_id=d.id
               WHERE {' AND '.join(where)} ORDER BY d.id""" + (" LIMIT %s" if limit else "")
    return conn.execute(sql, args + ([limit] if limit else [])).fetchall()


def export_cards(conn, town_slug: str, town_name: str, out_dir: Path, *, doc_ids: list[int] | None = None,
                 doc_type: str | None = None, high_value: bool = False, limit: int | None = None,
                 redo: bool = False) -> list[dict]:
    """Write card-in-<doc>-<part>.md for every part without a current card; return the manifest entries."""
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "document_card.schema.json").write_text(json.dumps(strict_schema(DocumentCard), indent=1))
    topics, goals = known_topics(conn, town_slug), goal_lines(conn, town_slug)
    (out_dir / SHARED).write_text(_shared(goals))
    seen: dict = {}   # page fingerprint -> (document, page): a page repeated in another document is sent once
    mpath = out_dir / MANIFEST
    manifest = json.loads(mpath.read_text()) if mpath.exists() else {}
    written = []
    done: set[int] = set()
    for d in _docs(conn, town_slug, doc_ids=doc_ids, doc_type=doc_type, high_value=high_value, limit=limit):
        if d["id"] in done:   # a document listed twice in the catalog comes back twice
            continue
        done.add(d["id"])
        pages = split_pages(d["body"])
        shown = dedupe_pages(clean_pages(pages), d["id"], seen)
        parts = doc_parts(d["body"], stored_ranges(conn, d["id"]))
        renumber(conn, d["id"], parts)
        have = {r["part"]: r["input_hash"] for r in conn.execute(
            "SELECT part, input_hash FROM document_cards WHERE document_id=%s", (d["id"],))}
        for i, (first, last) in enumerate(parts, 1):
            h = part_hash(pages, first, last)
            if not redo and have.get(i) == h:
                continue
            name = f"{d['id']}-{i}"
            text = build_card_input(d, i, len(parts), first, last, part_text(shown, first, last),
                                    town_name=town_name, topics=topics, goals=None)
            (out_dir / f"card-in-{name}.md").write_text(_instructions(name) + text)
            entry = {"document_id": d["id"], "part": i, "parts": len(parts), "page_from": first, "page_to": last,
                     "input_hash": h, "title": d["title"], "chars": len(text)}
            manifest[name] = entry
            written.append(entry)
    mpath.write_text(json.dumps(manifest, indent=1))
    return written


VALIDATE = ("`cd /Users/dpw/Documents/Development/mytown/worker && .venv/bin/python -m towndigest.cli cards --validate "
            "<this folder>/card-out-<doc>-<part>.json`")


def _shared(goals: list[str]) -> str:
    return ("# Document cards: instructions for every task in this folder\n\n"
            "Read this file once, before your first card-in task. Each task file then holds only its document text.\n\n"
            "For each task card-in-<doc>-<part>.md write card-out-<doc>-<part>.json in this folder: one JSON object "
            "matching `document_card.schema.json` (every field present; null or [] when unknown). Check it with\n"
            f"{VALIDATE}\nand fix what it reports with small edits (don't rewrite the whole file) until it prints OK.\n\n"
            "The text has been tidied for reading: running headers and footers appear once, page numbers, dot leaders "
            "and extra spaces are gone, and a page repeated from another document says so. Quote the words as they "
            "appear here.\n\n"
            f"## Instructions\n\n{CARD_SYSTEM}\n\n"
            "## TOWN GOALS (adopted by the Select Board; use these ids in goal_ids)\n\n" + ("\n".join(goals) or "none") + "\n")


def _instructions(name: str) -> str:
    return (f"# Document card task {name}\n\n"
            f"Instructions and TOWN GOALS: `{SHARED}` in this folder (read it once, before your first task).\n"
            f"Write `card-out-{name}.json`, then run {VALIDATE.replace('<doc>-<part>', name)} until it prints OK.\n\n"
            "## Input\n\n")


def _load(path: Path) -> tuple[str, DocumentCard]:
    m = re.fullmatch(r"card-out-(\d+-\d+)\.json", path.name)
    if not m:
        raise ValueError("file name must be card-out-<doc>-<part>.json")
    obj = json.loads(path.read_text())
    if isinstance(obj, dict) and "card" in obj and "headline" not in obj:
        obj = obj["card"]
    return m.group(1), DocumentCard.model_validate(obj)


def validate_file(path: Path) -> list[str]:
    """Check a card-out file against its card-in input (same folder), without the database."""
    try:
        name, card = _load(path)
    except (ValueError, ValidationError, json.JSONDecodeError) as e:
        return [f"{type(e).__name__}: {e}"]
    entry = json.loads((path.parent / MANIFEST).read_text()).get(name)
    src = path.parent / f"card-in-{name}.md"
    if entry is None or not src.exists():
        return [f"no card-in-{name}.md / manifest entry next to it"]
    text = src.read_text().split("===== TEXT (pages", 1)[1].split("=====\n", 1)[1]
    return check_card(card, split_pages(text), entry["page_from"], entry["page_to"])


def import_cards(conn, town_slug: str, paths: list[Path], *, model: str | None = "claude-haiku") -> dict:
    """Store card-out files whose input is still current. A file with problems is rejected whole."""
    goal_ids = {r["goal_id"] for r in conn.execute("SELECT goal_id FROM goals WHERE town_slug=%s", (town_slug,))}
    done, rejected = [], []
    for path in paths:
        try:
            name, card = _load(path)
            entry = json.loads((path.parent / MANIFEST).read_text())[name]
            d = conn.execute("SELECT id, title, url, content_hash, body, meta FROM documents WHERE id=%s AND town_slug=%s",
                             (entry["document_id"], town_slug)).fetchone()
            if d is None:
                raise ValueError("document not found")
            pages = split_pages(d["body"])
            first, last = entry["page_from"], entry["page_to"]
            if part_hash(pages, first, last) != entry["input_hash"]:
                raise ValueError("these pages changed since export; export the document again")
            problems = check_card(card, pages, first, last, goal_ids)
            if problems:
                raise ValueError("; ".join(problems[:10]) + (f" (+{len(problems) - 10} more)" if len(problems) > 10 else ""))
            low = low_conf_pages(d["meta"] or {}, first, last)
            if low:
                card.caveats.append(f"Pages {', '.join(map(str, low))} were scanned and read by OCR with low confidence; "
                                    "names and numbers there may contain reading errors.")
            parts = doc_parts(d["body"], stored_ranges(conn, d["id"]) + [(first, last)])
            if (first, last) not in parts:
                raise ValueError(f"pages {first}-{last} no longer make up one part; export the document again")
            renumber(conn, d["id"], parts)
            store_card(conn, town_slug, entry["document_id"], parts.index((first, last)) + 1, len(parts), first, last, card,
                       source="claude_desktop", provider="claude_desktop", model=model, input_hash=entry["input_hash"])
            conn.commit()
            done.append(name)
        except (KeyError, ValueError, ValidationError, json.JSONDecodeError, FileNotFoundError) as e:
            conn.rollback()
            rejected.append({"file": path.name, "error": f"{type(e).__name__}: {str(e)[:500]}"})
    if done:
        propose_unknown(conn, town_slug)
        conn.commit()
    return {"imported": done, "rejected": rejected}


def store_card(conn, town_slug: str, document_id: int, part: int, parts: int, first: int, last: int,
               card: DocumentCard, *, source: str, provider: str | None, model: str | None, input_hash: str,
               usage: dict | None = None) -> None:
    conn.execute(
        """INSERT INTO document_cards (document_id, part, parts, page_from, page_to, town_slug, source, provider, model,
                                       prompt_version, input_hash, card, usage)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (document_id, part) DO UPDATE SET parts=EXCLUDED.parts, page_from=EXCLUDED.page_from,
             page_to=EXCLUDED.page_to, source=EXCLUDED.source, provider=EXCLUDED.provider, model=EXCLUDED.model,
             prompt_version=EXCLUDED.prompt_version, input_hash=EXCLUDED.input_hash, card=EXCLUDED.card,
             usage=EXCLUDED.usage, card_ai=NULL, created_at=now()""",
        (document_id, part, parts, first, last, town_slug, source, provider, model, CARD_PROMPT_VERSION, input_hash,
         Jsonb(card.model_dump(mode="json")), Jsonb(usage or {})))
    # parts beyond the current split (the document got shorter) are stale
    conn.execute("DELETE FROM document_cards WHERE document_id=%s AND part > %s", (document_id, parts))
    from ..corrections import reapply_document

    reapply_document(conn, document_id)   # an editor's corrections outlive the AI's rewrite
    sync_document(conn, town_slug, document_id)
