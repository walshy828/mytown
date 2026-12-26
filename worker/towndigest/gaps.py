"""Information gaps: what matters that the record doesn't answer yet.

A gap says what the question is (`what`), what the record does say (`known`, each line cited), what it doesn't
(`missing`), who could answer (`who`, a department or board id as the government pages use it), and a short neutral
question to put to them (`ask`). The site shows open gaps as "Questions the record doesn't answer yet" on the topic,
the board and the page they belong to. It never sends the question anywhere: residents and editors do that.

Sources, loaded by `towndigest gaps --town X --load` (rows an editor added or answered are never overwritten):
  towns/<slug>/gaps.yaml       hand-kept gaps (capital planning, ...): origin 'yaml'
  towns/<slug>/assets.yaml     each department's `gaps:` (what isn't listed yet): origin 'assets'
  towns/<slug>/schools.yaml    `algonquin.gaps` (plain sentences): origin 'schools'
Editors add or answer gaps with the MCP tools (`add_gap`, `answer_gap`) or this module.

Rules: every `known` line cites a document page, a meeting or a web page; the cited page must exist and print every
dollar figure the line gives. Design: docs/blind-spots-design.md (B. Information gaps).
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import yaml
from psycopg.types.json import Jsonb

from .editor_content import dollar_figures, source_texts

GAP_KEY = re.compile(r"^[a-z0-9-]+(?::[a-z0-9-]+)+$")
PAGES = ("capital", "assets", "algonquin", "schools", "budget", "development")
FIELDS = ("what", "missing", "known", "who", "who_label", "ask", "fill", "topic_id", "page")
LOADED = ("yaml", "assets", "schools")


class GapError(ValueError):
    pass


# Town spreadsheets often print the sign after the number ("95,000$"); editor_content.dollar_figures reads "$95,000".
_TRAILING = re.compile(r"(?<![\d,.])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?\$")


def printed_dollars(text: str) -> set[float]:
    return set(dollar_figures(text)) | {float(w.replace(",", "") + (f or "")) for w, f in _TRAILING.findall(text or "")}


def slug(s: str, n: int = 48) -> str:
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s.lower())).strip("-")[:n].rstrip("-")


# ---------------- checks ----------------

def check(conn, town_slug: str, gap: dict) -> list[str]:
    """Problems with one gap (empty = fine)."""
    errs = []
    key = gap.get("gap_key") or ""
    if not GAP_KEY.match(key):
        errs.append(f"gap_key '{key}': lowercase words joined by ':' and '-', e.g. capital:ten-year-plan")
    if not (gap.get("what") or "").strip():
        errs.append(f"{key}: give `what`, the question in plain words")
    if gap.get("page") and gap["page"] not in PAGES:
        errs.append(f"{key}: page must be one of {', '.join(PAGES)}")
    if gap.get("topic_id") and not conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s",
                                                (town_slug, gap["topic_id"])).fetchone():
        errs.append(f"{key}: no topic {gap['topic_id']}")
    for i, k in enumerate(gap.get("known") or []):
        where = f"{key} known[{i}]"
        if not isinstance(k, dict) or not (k.get("text") or "").strip():
            errs.append(f"{where}: needs text")
            continue
        c = k.get("cite")
        if not isinstance(c, dict) or len([x for x in ("doc", "meeting", "url") if x in c]) != 1:
            errs.append(f"{where}: cite needs exactly one of {{doc, page}}, {{meeting}}, {{url, label}}")
            continue
        if "url" in c:
            continue
        try:
            [(_, text)] = source_texts(conn, town_slug, [c])
        except (ValueError, KeyError) as e:
            errs.append(f"{where}: {e}")
            continue
        printed = printed_dollars(text)
        for v in dollar_figures(k["text"]):
            if v not in printed:
                errs.append(f"{where}: ${v:,.0f} is not printed on the cited page")
    return errs


# ---------------- sources ----------------

def from_yaml(data: dict | None) -> list[dict]:
    out = []
    for g in (data or {}).get("gaps") or []:
        out.append({**{k: g.get(k) for k in FIELDS}, "gap_key": g.get("key")})
    return out


# assets.yaml department slugs -> the government page id (/departments/<id>) where they differ
GOV_ID = {"facilities": "facilities-management", "school-committee": "schools"}


def from_assets(data: dict | None) -> list[dict]:
    """Each department's gaps: the kinds of asset it has but the site can't list yet."""
    out = []
    for d in (data or {}).get("departments") or []:
        for g in d.get("gaps") or []:
            what = (g.get("what") or "").strip()
            if not what:
                continue
            thing = what[0].lower() + what[1:]
            out.append({
                "gap_key": f"assets:{slug(d['id'])}:{slug(g.get('kind') or 'other')}-{slug(what, 24)}",
                "what": f"{d['name']}: {what}",
                "missing": "No list of these (with year and what each is) in the records the site has collected.",
                "known": [{"text": k["text"], "cite": k["cite"]} for k in g.get("known") or [] if k.get("cite")],
                "who": GOV_ID.get(d.get("slug") or d["id"], d.get("slug") or d["id"]), "who_label": d["name"],
                "ask": f"Could the {d['name']} share a list of its {thing}, with the year and condition of each?",
                "fill": list(g.get("fill") or []), "topic_id": None, "page": "assets",
            })
    return out


def from_schools(data: dict | None) -> list[dict]:
    """Algonquin's `gaps` are plain sentences: what no source gives."""
    out = []
    for s in ((data or {}).get("algonquin") or {}).get("gaps") or []:
        s = str(s).strip()
        out.append({"gap_key": f"algonquin:{slug(s)}", "what": s, "missing": None, "known": [],
                    "who": "regional-school-committee", "who_label": "Regional School Committee",
                    "ask": None, "fill": [], "topic_id": None, "page": "algonquin"})
    return out


def _read(path: Path) -> dict | None:
    return yaml.safe_load(path.read_text()) if path.is_file() else None


def load(conn, town_slug: str, towns_dir: Path, *, check_only: bool = False) -> dict:
    """Bring the loaded gaps in step with the YAML files. Gaps an editor answered or dropped keep that decision;
    editor-made gaps are never touched. A loaded gap that disappears from its file is marked dropped."""
    base = towns_dir / town_slug
    found = ([(g, "yaml") for g in from_yaml(_read(base / "gaps.yaml"))]
             + [(g, "assets") for g in from_assets(_read(base / "assets.yaml"))]
             + [(g, "schools") for g in from_schools(_read(base / "schools.yaml"))])
    errors = [e for g, _ in found for e in check(conn, town_slug, g)]
    keys = [g["gap_key"] for g, _ in found]
    if dup := {k for k in keys if keys.count(k) > 1}:
        errors.append(f"duplicate gap keys: {', '.join(sorted(dup))}")
    if errors or check_only:
        return {"errors": errors, "gaps": len(found)}
    existing = {r["gap_key"]: r for r in conn.execute(
        "SELECT gap_key, origin, status FROM gaps WHERE town_slug=%s", (town_slug,))}
    added = updated = 0
    for g, origin in found:
        old = existing.get(g["gap_key"])
        if old and old["origin"] == "editor":
            continue
        vals = [g.get(k) for k in FIELDS]
        vals[FIELDS.index("known")] = Jsonb(g.get("known") or [])
        vals[FIELDS.index("fill")] = list(g.get("fill") or [])
        if old:
            conn.execute(f"""UPDATE gaps SET {', '.join(f'{k}=%s' for k in FIELDS)}, origin=%s, updated_at=now()
                             WHERE town_slug=%s AND gap_key=%s""", vals + [origin, town_slug, g["gap_key"]])
            updated += 1
        else:
            conn.execute(f"""INSERT INTO gaps (town_slug, gap_key, {', '.join(FIELDS)}, origin, created_by)
                             VALUES (%s,%s,{', '.join(['%s'] * len(FIELDS))},%s,'loader')""",
                         [town_slug, g["gap_key"]] + vals + [origin])
            added += 1
    gone = [k for k, r in existing.items() if r["origin"] in LOADED and r["status"] == "open" and k not in set(keys)]
    if gone:
        conn.execute("""UPDATE gaps SET status='dropped', decided_by='loader', decided_at=now(), updated_at=now()
                         WHERE town_slug=%s AND gap_key = ANY(%s)""", (town_slug, gone))
    conn.commit()
    return {"errors": [], "added": added, "updated": updated, "dropped": len(gone)}


# ---------------- editors ----------------

def add(conn, town_slug: str, gap: dict, *, by: str) -> dict:
    """An editor's gap. gap_key defaults to '<topic or who>:<what>'."""
    g = {k: gap.get(k) for k in FIELDS}
    g["gap_key"] = gap.get("gap_key") or f"{slug(g.get('topic_id') or g.get('who') or 'town', 32)}:{slug(g.get('what') or '')}"
    if errs := check(conn, town_slug, g):
        raise GapError("; ".join(errs))
    if conn.execute("SELECT 1 FROM gaps WHERE town_slug=%s AND gap_key=%s", (town_slug, g["gap_key"])).fetchone():
        raise GapError(f"gap {g['gap_key']} already exists")
    vals = [g.get(k) for k in FIELDS]
    vals[FIELDS.index("known")] = Jsonb(g.get("known") or [])
    vals[FIELDS.index("fill")] = list(g.get("fill") or [])
    conn.execute(f"""INSERT INTO gaps (town_slug, gap_key, {', '.join(FIELDS)}, origin, created_by)
                     VALUES (%s,%s,{', '.join(['%s'] * len(FIELDS))},'editor',%s)""",
                 [town_slug, g["gap_key"]] + vals + [by])
    conn.commit()
    return get(conn, town_slug, g["gap_key"])


def answer(conn, town_slug: str, gap_key: str, *, text: str | None, cite: dict | None, by: str,
           drop: bool = False) -> dict:
    """Close a gap: answered (with the cite that answers it) or dropped (no longer worth asking)."""
    if not get(conn, town_slug, gap_key):
        raise GapError(f"no gap {gap_key}")
    ans = None
    if not drop:
        if not (text or "").strip() or not cite:
            raise GapError("an answer needs text and the cite that answers it")
        if errs := check(conn, town_slug, {"gap_key": gap_key, "what": "x", "known": [{"text": text, "cite": cite}]}):
            raise GapError("; ".join(errs))
        ans = Jsonb({"text": text.strip(), "cite": cite})
    conn.execute("""UPDATE gaps SET status=%s, answer=%s, decided_by=%s, decided_at=now(), updated_at=now()
                     WHERE town_slug=%s AND gap_key=%s""",
                 ("dropped" if drop else "answered", ans, by, town_slug, gap_key))
    conn.commit()
    return get(conn, town_slug, gap_key)


def reopen(conn, town_slug: str, gap_key: str, *, by: str) -> dict:
    conn.execute("""UPDATE gaps SET status='open', answer=NULL, decided_by=%s, decided_at=now(), updated_at=now()
                     WHERE town_slug=%s AND gap_key=%s""", (by, town_slug, gap_key))
    conn.commit()
    return get(conn, town_slug, gap_key)


def get(conn, town_slug: str, gap_key: str) -> dict | None:
    r = conn.execute("SELECT * FROM gaps WHERE town_slug=%s AND gap_key=%s", (town_slug, gap_key)).fetchone()
    return _plain(r) if r else None


def listing(conn, town_slug: str, *, topic_id: str | None = None, who: str | None = None, page: str | None = None,
            status: str | None = "open") -> list[dict]:
    where, args = ["town_slug=%s"], [town_slug]
    for col, v in (("topic_id", topic_id), ("who", who), ("page", page), ("status", status)):
        if v:
            where.append(f"{col}=%s")
            args.append(v)
    rows = conn.execute(f"SELECT * FROM gaps WHERE {' AND '.join(where)} ORDER BY origin='editor' DESC, page, gap_key",
                        args).fetchall()
    return [_plain(r) for r in rows]


def _plain(r: Any) -> dict:
    d = dict(r)
    for k in ("created_at", "updated_at", "decided_at"):
        if d.get(k) is not None:
            d[k] = d[k].isoformat()
    d.pop("id", None)
    return d
