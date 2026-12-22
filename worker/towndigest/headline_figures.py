"""Hand-kept headline figures: a topic's whole dollar figure when its page writer didn't carry one, and scopes to correct.

`towns/<slug>/headline_figures.yaml`:

    topics:
      fy28-town-budget:
        add:                              # figures the record prints that the page lacks
          - {label: "...", value: 73560137, role: total, stage: proposed, as_of: "2026-12-15", is_estimate: true,
             cite: {doc: 1925, page: 17}}         # or cite: {meeting: 2325, item: 1}
        scope: {2200000: related}         # by value: whole | part | related (headline_number.py)

Merged into `topics.data.key_numbers` by `towndigest topics figures --town X` and again on every dossier import, so a
rewrite keeps them. Each added figure must be printed on the page (or in the meeting item) it cites. A figure an editor
removed stays off. Nothing here pins a number: a newer or further-along whole figure from the record still wins.
"""
from __future__ import annotations

from pathlib import Path

import yaml
from psycopg.types.json import Jsonb

from . import curation
from .ai.cards import split_pages
from .ai.number_sources import _amount_hit, _item_text, _short_date, printed
from .headline_number import ROLE_RANK, STAGE_RANK

SCOPES = {"whole", "part", "related"}


def read(town_slug: str, towns_dir: Path | None = None) -> dict[str, dict]:
    if towns_dir is None:
        from .config import Settings

        towns_dir = Settings.from_env().towns_dir
    path = Path(towns_dir) / town_slug / "headline_figures.yaml"
    return ((yaml.safe_load(path.read_text()) or {}).get("topics") or {}) if path.is_file() else {}


def _source(conn, town_slug: str, f: dict) -> dict | None:
    """The cited place as a key-number `source`, or None when it doesn't print the figure."""
    cite, value = f.get("cite") or {}, float(f["value"])
    if cite.get("doc"):
        d = conn.execute("SELECT title, body FROM documents WHERE id=%s AND town_slug=%s", (cite["doc"], town_slug)).fetchone()
        if not d or not printed(value, "usd", split_pages(d["body"] or "").get(cite.get("page"), "")):
            return None
        return {"kind": "document", "document_id": cite["doc"], "page": cite["page"], "label": d["title"] or "Document",
                "date": f.get("as_of")}
    m = conn.execute(
        """SELECT s.summary, b.name AS board, to_char(mt.meeting_date,'YYYY-MM-DD') AS day FROM meeting_summaries s
             JOIN meetings mt ON mt.id=s.meeting_id JOIN boards b ON b.id=mt.board_id
            WHERE s.meeting_id=%s AND s.town_slug=%s""", (cite.get("meeting"), town_slug)).fetchone()
    items = ((m or {}).get("summary") or {}).get("items") or []
    idx = cite.get("item", 0)
    it = items[idx] if idx < len(items) else None
    if not it or not (_amount_hit(it, value, "usd") or printed(value, "usd", _item_text(it))):
        return None
    return {"kind": "meeting", "meeting_id": cite["meeting"], "item": idx, "date": m["day"],
            "label": f"{m['board']}, {_short_date(m['day'])}: {it.get('title') or 'meeting item'}"}


def check(conn, town_slug: str, entries: dict[str, dict]) -> list[str]:
    problems = []
    for tid, e in entries.items():
        if not conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, tid)).fetchone():
            problems.append(f"{tid}: no such topic")
        for f in e.get("add") or []:
            where = f"{tid} '{f.get('label')}'"
            if not f.get("label") or not f.get("value") or not f.get("as_of"):
                problems.append(f"{where}: needs label, value and as_of")
            elif f.get("role") not in ROLE_RANK or f.get("stage", "unknown") not in STAGE_RANK or f.get("scope", "whole") not in SCOPES:
                problems.append(f"{where}: role, stage or scope is not one of the known words")
            elif not _source(conn, town_slug, f):
                problems.append(f"{where}: {f['value']:,} is not printed at {f.get('cite')}")
        problems += [f"{tid}: scope {v!r} for {k}" for k, v in (e.get("scope") or {}).items() if v not in SCOPES]
    return problems


def apply(conn, town_slug: str, topic_id: str, data: dict, entries: dict[str, dict] | None = None) -> int:
    """Merge one topic's entries into its data (in place). Returns how many key numbers were added or changed."""
    e = (read(town_slug) if entries is None else entries).get(topic_id)
    if not e:
        return 0
    kns = data.setdefault("key_numbers", [])
    gone = {f["key"] for f in curation.removed(conn, town_slug, topic_id)["figures"]}
    n = 0
    for f in e.get("add") or []:
        src = _source(conn, town_slug, f)
        if src is None or curation.figure_key("usd", f["value"]) in gone:
            continue
        new = {"label": f["label"], "value": float(f["value"]), "unit": "usd", "as_of": str(f["as_of"]),
               "is_estimate": bool(f.get("is_estimate")), "role": f["role"], "stage": f.get("stage"),
               "scope": f.get("scope", "whole"), "source": src}
        i = next((i for i, k in enumerate(kns) if k.get("unit") == "usd" and abs(float(k["value"]) - new["value"]) < 0.5), None)
        if i is None:
            kns.insert(0, new)
        elif kns[i] == new:
            continue
        else:
            kns[i] = new
        n += 1
    for value, scope in (e.get("scope") or {}).items():
        for k in kns:
            if k.get("unit") == "usd" and abs(float(k["value"]) - float(value)) < 0.5 and k.get("scope") != scope:
                k["scope"] = scope
                n += 1
    return n


def load(conn, town_slug: str, towns_dir: Path | None = None, *, check_only: bool = False) -> dict:
    entries = read(town_slug, towns_dir)
    problems = check(conn, town_slug, entries)
    if check_only or problems:
        return {"topics": len(entries), "problems": problems}
    out = {}
    for tid in entries:
        row = conn.execute("SELECT data FROM topics WHERE town_slug=%s AND topic_id=%s FOR UPDATE", (town_slug, tid)).fetchone()
        data = row["data"] or {}
        if n := apply(conn, town_slug, tid, data, entries):
            conn.execute("UPDATE topics SET data=%s WHERE town_slug=%s AND topic_id=%s", (Jsonb(data), town_slug, tid))
        out[tid] = n
    conn.commit()
    return {"topics": len(entries), "changed": out, "problems": []}
