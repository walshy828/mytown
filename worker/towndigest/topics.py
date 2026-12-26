"""Topics: evidence (topic_mentions), aliases, the review queue, and the admin operations behind the Topics tab.

Evidence is copied from where it is written:
  meeting summaries  -> one mention per item              (ref mi:<meeting>:<item index>)
  document cards     -> one mention per section initiative (ref card:<doc>:<part>:<section>:<n>)
Ids are resolved through topic_aliases. A meeting item with an id that isn't a topic yet creates a `discovered` topic
(as the weekly digest always has); a card initiative with an unknown id goes to topic_proposals instead, because card
ids are noisier. Rows found_by 'human' are never overwritten.

See docs/enrichment-design.md §2 and §4.
"""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from difflib import SequenceMatcher

from psycopg.types.json import Jsonb

TOPIC_ID = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
BOOST_LEVELS = {0: "none", 10: "nudge", 20: "raise", 35: "priority"}
DEFAULT_BOOST_DAYS = 30
MERGE_SUGGEST_AT = 0.72     # suggestion score at which a card id is proposed as a merge rather than a new topic


def slugify(title: str) -> str:
    return "-".join(re.findall(r"[a-z0-9]+", title.lower()))[:60].strip("-")


# ---------------- aliases ----------------

def alias_map(conn, town_slug: str) -> dict[str, str]:
    return {r["alias_id"]: r["topic_id"] for r in conn.execute(
        "SELECT alias_id, topic_id FROM topic_aliases WHERE town_slug=%s", (town_slug,))}


def resolve(aliases: dict[str, str], topic_id: str) -> str:
    seen = set()
    while topic_id in aliases and topic_id not in seen:
        seen.add(topic_id)
        topic_id = aliases[topic_id]
    return topic_id


# ---------------- evidence sync ----------------

TITLE_DATE = re.compile(r"(?<!\d)(20\d{2})[.\-_ ](\d{1,2})[.\-_ ](\d{1,2})(?!\d)")


def title_date(title: str | None) -> date | None:
    """A date written into a document's title, e.g. '2026.10.27 21 Coslin (Costco)-Traffic...'."""
    if m := TITLE_DATE.search(title or ""):
        try:
            return date(int(m[1]), int(m[2]), int(m[3]))
        except ValueError:
            return None
    return None


def _parse_doc_date(*candidates) -> date | None:
    """First usable date. A bare month counts as the 28th; a bare year as July 1 — never later than today, so an
    undated document from this year doesn't count as newer than everything else."""
    for c in candidates:
        if not c:
            continue
        if isinstance(c, date):
            return c
        s = str(c)
        if m := re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", s):
            try:
                return date(int(m[1]), int(m[2]), int(m[3]))
            except ValueError:
                continue
        # "2023-24" is a school year, not a month: it falls through to the bare-year rule
        if (m := re.fullmatch(r"(\d{4})-(\d{2})", s)) and 1 <= int(m[2]) <= 12:
            return min(date(int(m[1]), int(m[2]), 28), date.today())
        if m := re.search(r"\b(19|20)(\d{2})\b", s):
            return min(date(int(m[1] + m[2]), 7, 1), date.today())
    return None


# What a mention says, for deciding whether a re-sync changed it (docs/freshness-and-connections-design.md §5).
# Item numbers can shift when a meeting is re-summarized, so the ref is not part of it. Nor is a card passage's amount:
# which of the section's amounts is this topic's is our reading (initiative_usd), not something the document changed.
_SAME_SQL = """lower(regexp_replace(coalesce(title, ''), '\\s+', ' ', 'g')) || '|' || coalesce(category, '') || '|'
               || coalesce(tax_level, '') || '|' || CASE WHEN source='card' THEN '' ELSE coalesce(max_usd::text, '') END || '|' || coalesce(page::text, '')
               || '|' || coalesce(decision, '') || '|' || coalesce(decide_by, '')"""


# A document's card lists a section's amounts and its topics side by side. An amount belongs to a topic only when it says so:
# the topic's quote prints it, or its label is about the topic. Otherwise the largest one (a whole town budget in Town
# Meeting minutes) would be stamped on every article in the section.
_GENERIC = {"article", "request", "requests", "total", "department", "annual", "meeting", "plan", "new", "general", "from",
            "with", "by", "at", "its", "including", "use", "funds", "fund", "cost", "costs", "work", "update", "updates",
            "capital", "system", "systems", "upgrade", "upgrades", "replacement", "improvement", "improvements"}


def _subject(s: str | None) -> set[str]:
    return {w[:-1] if len(w) > 3 and w.endswith("s") else w for w in _tokens((s or "").replace("-", " "))
            if w not in _GENERIC and not re.fullmatch(r"(fy)?\d+", w)}


def initiative_usd(section: dict, ini: dict) -> float | None:
    """The largest amount in a card section that is about this initiative, or None."""
    from .ai.number_sources import printed

    quote = (ini.get("source") or {}).get("quote") or ""
    names = [w for w in (_subject(ini.get("topic")), _subject(ini.get("topic_id"))) if w]
    hits = []
    for m in section.get("money") or []:
        v = m.get("amount_usd")
        if v is None:
            continue
        label = _subject(m.get("label"))
        if printed(v, "usd", quote) or any(len(n & label) >= 2 or n <= label for n in names):
            hits.append(v)
    return max(hits) if hits else None


def _old_dates(conn, town_slug: str, where: str, params: tuple) -> dict[tuple[str, str], object]:
    """created_at of the mentions a re-sync is about to replace, keyed by (topic, what it says)."""
    out: dict[tuple[str, str], object] = {}
    for r in conn.execute(f"SELECT topic_id, {_SAME_SQL} AS same, created_at FROM topic_mentions "
                          f"WHERE town_slug=%s AND {where}", (town_slug, *params)).fetchall():
        k = (r["topic_id"], r["same"])
        out[k] = min(out[k], r["created_at"]) if k in out else r["created_at"]
    return out


def _keep_dates(conn, town_slug: str, where: str, params: tuple, old: dict) -> int:
    """Give re-added mentions that say the same thing as before their old created_at, so a re-summary (enhanced
    transcript, prompt change) doesn't make every topic it touches look like it has new evidence. Returns how many."""
    n = 0
    for r in conn.execute(f"SELECT id, topic_id, {_SAME_SQL} AS same FROM topic_mentions "
                          f"WHERE town_slug=%s AND {where}", (town_slug, *params)).fetchall():
        if (when := old.get((r["topic_id"], r["same"]))) is not None:
            conn.execute("UPDATE topic_mentions SET created_at=%s WHERE id=%s", (when, r["id"]))
            n += 1
    return n


def sync_meeting(conn, town_slug: str, meeting_id: int, aliases: dict[str, str] | None = None) -> int:
    """Rebuild the meeting-item mentions of one meeting from its stored summary; create discovered topics."""
    aliases = alias_map(conn, town_slug) if aliases is None else aliases
    mine = "meeting_id=%s AND source='meeting_item' AND found_by <> 'human'"
    old = _old_dates(conn, town_slug, mine, (meeting_id,))
    conn.execute(f"DELETE FROM topic_mentions WHERE town_slug=%s AND {mine}", (town_slug, meeting_id))
    row = conn.execute(
        """SELECT s.summary, m.meeting_date, b.name AS board, b.priority FROM meeting_summaries s
             JOIN meetings m ON m.id=s.meeting_id JOIN boards b ON b.id=m.board_id
            WHERE s.meeting_id=%s AND s.town_slug=%s""", (meeting_id, town_slug)).fetchone()
    if row is None:
        return 0
    n = 0
    for i, it in enumerate(row["summary"].get("items") or []):
        raw = (it.get("topic_id") or "").strip()
        if not raw or it.get("editor_removed"):   # an editor said this item is wrong (corrections.py)
            continue
        tid = resolve(aliases, raw)
        conn.execute(
            """INSERT INTO topics (town_slug, topic_id, title, status, origin, first_seen)
               VALUES (%s,%s,%s,'open','discovered',%s) ON CONFLICT DO NOTHING""",
            (town_slug, tid, it.get("topic") or it.get("title") or tid, row["meeting_date"]))
        amounts = [a.get("amount_usd") for a in it.get("amounts") or [] if a.get("amount_usd") is not None]
        conn.execute(
            """INSERT INTO topic_mentions (town_slug, ref, topic_id, raw_topic_id, source, meeting_id, event_date, title,
                                           board, board_priority, category, tax_level, max_usd, goal_ids, found_by,
                                           decision, decide_by)
               VALUES (%s,%s,%s,%s,'meeting_item',%s,%s,%s,%s,%s,%s,%s,%s,%s,'summary',%s,%s)
               ON CONFLICT (town_slug, ref) DO NOTHING""",
            (town_slug, f"mi:{meeting_id}:{i}", tid, raw, meeting_id, row["meeting_date"], it.get("title"),
             row["board"], row["priority"], it.get("category") or "nice", (it.get("tax_impact") or {}).get("level"),
             max(amounts) if amounts else None, list(it.get("goal_ids") or []),
             (it.get("decision") or {}).get("status") or None, (it.get("decision") or {}).get("decide_by") or None))
        n += 1
    if old and row is not None:
        _keep_dates(conn, town_slug, mine, (meeting_id,), old)
    return n


def sync_document(conn, town_slug: str, document_id: int, aliases: dict[str, str] | None = None) -> int:
    """Rebuild the card mentions of one document from its stored cards; propose unknown ids."""
    aliases = alias_map(conn, town_slug) if aliases is None else aliases
    mine = "document_id=%s AND source='card' AND found_by <> 'human'"
    old = _old_dates(conn, town_slug, mine, (document_id,))
    conn.execute(f"DELETE FROM topic_mentions WHERE town_slug=%s AND {mine}", (town_slug, document_id))
    doc = conn.execute(
        """SELECT d.published_at, d.title, c.year FROM documents d LEFT JOIN doc_catalog c ON c.document_id=d.id
            WHERE d.id=%s""", (document_id,)).fetchone()
    n = 0
    for card in conn.execute("SELECT part, card FROM document_cards WHERE document_id=%s AND town_slug=%s ORDER BY part",
                             (document_id, town_slug)).fetchall():
        c = card["card"]
        when = _parse_doc_date(c.get("date"), doc and title_date(doc["title"]),
                               doc and doc["published_at"] and doc["published_at"].date(),
                               c.get("period"), doc and doc["year"])
        importance = c.get("importance")
        for si, s in enumerate(c.get("sections") or []):
            for ii, ini in enumerate(s.get("initiatives") or []):
                raw = (ini.get("topic_id") or "").strip()
                if not raw:
                    continue
                src = ini.get("source") or {}
                conn.execute(
                    """INSERT INTO topic_mentions (town_slug, ref, topic_id, raw_topic_id, source, document_id, page,
                                                   event_date, title, quote, board, category, max_usd, goal_ids, found_by)
                       VALUES (%s,%s,%s,%s,'card',%s,%s,%s,%s,%s,%s,%s,%s,%s,'card') ON CONFLICT (town_slug, ref) DO NOTHING""",
                    (town_slug, f"card:{document_id}:{card['part']}:{si}:{ii}", resolve(aliases, raw), raw, document_id,
                     src.get("page"), when, ini.get("topic"), src.get("quote"), s.get("body") or s.get("name"),
                     "must_know" if importance == "high" else "nice", initiative_usd(s, ini),
                     list(s.get("goal_ids") or [])))
                n += 1
    if old:
        _keep_dates(conn, town_slug, mine, (document_id,), old)
    return n


def propose_unknown(conn, town_slug: str) -> dict:
    """Queue every card-mention id that is neither a topic nor an alias (and was never decided) for review,
    with a suggested existing topic when one looks like the same thing."""
    topics = conn.execute("SELECT topic_id, title FROM topics WHERE town_slug=%s", (town_slug,)).fetchall()
    aliases = alias_map(conn, town_slug)
    rows = conn.execute(
        """SELECT m.topic_id, array_agg(m.title) AS titles, count(*)::int AS n,
                  count(DISTINCT m.document_id)::int AS docs, max(m.event_date) AS last
             FROM topic_mentions m
            WHERE m.town_slug=%s AND m.source='card' AND m.status='accepted'
              AND NOT EXISTS (SELECT 1 FROM topics t WHERE t.town_slug=m.town_slug AND t.topic_id=m.topic_id)
              AND NOT EXISTS (SELECT 1 FROM topic_proposals p WHERE p.town_slug=m.town_slug AND p.topic_id=m.topic_id
                                AND p.status <> 'pending')
            GROUP BY m.topic_id""", (town_slug,)).fetchall()
    made = Counter()
    for r in rows:
        if r["topic_id"] in aliases:
            continue
        title = Counter(t for t in r["titles"] if t).most_common(1)[0][0] if any(r["titles"]) else r["topic_id"]
        best, score = suggest(r["topic_id"], title, topics, aliases)
        kind = "merge" if best and score >= MERGE_SUGGEST_AT else "new_topic"
        payload = {"mentions": r["n"], "documents": r["docs"], "last": str(r["last"]) if r["last"] else None,
                   "suggested": best, "suggested_score": round(score, 2)}
        conn.execute(
            """INSERT INTO topic_proposals (town_slug, kind, topic_id, target_id, title, payload, proposed_by)
               VALUES (%s,%s,%s,%s,%s,%s,'rule:card-ids')
               ON CONFLICT (town_slug, topic_id) WHERE status='pending'
               DO UPDATE SET kind=EXCLUDED.kind, target_id=EXCLUDED.target_id, title=EXCLUDED.title, payload=EXCLUDED.payload""",
            (town_slug, kind, r["topic_id"], best if kind == "merge" else None, title, Jsonb(payload)))
        made[kind] += 1
    return dict(made)


def _tokens(s: str) -> set[str]:
    stop = {"the", "and", "of", "for", "a", "to", "in", "on", "project", "program", "town", "southborough"}
    return {w for w in re.findall(r"[a-z0-9]+", s.lower()) if w not in stop and len(w) > 1}


def suggest(topic_id: str, title: str, topics: list[dict], aliases: dict[str, str] | None = None) -> tuple[str | None, float]:
    """The existing topic that most looks like this id/title, and how much (0-1)."""
    names: dict[str, list[str]] = defaultdict(list)
    for t in topics:
        names[t["topic_id"]] += [t["topic_id"].replace("-", " "), t["title"]]
    for a, t in (aliases or {}).items():
        if t in names:
            names[t].append(a.replace("-", " "))
    mine = [topic_id.replace("-", " "), title]
    best, score = None, 0.0
    for tid, theirs in names.items():
        for x in mine:
            for y in theirs:
                tx, ty = _tokens(x), _tokens(y)
                jac = len(tx & ty) / len(tx | ty) if tx and ty else 0.0
                s = max(SequenceMatcher(None, x.lower(), y.lower()).ratio() * 0.8, jac)
                nx, ny = _numbered(tx), _numbered(ty)
                if nx and ny and not nx & ny:
                    s *= 0.3            # FY17 budget is not the FY28 budget; 2019 report is not 2025's
                if s > score:
                    best, score = tid, s
    return best, score


def _numbered(tokens: set[str]) -> set[str]:
    return {t for t in tokens if any(c.isdigit() for c in t)}


def sync_all(conn, town_slug: str) -> dict:
    aliases = alias_map(conn, town_slug)
    meetings = [r["meeting_id"] for r in conn.execute(
        "SELECT meeting_id FROM meeting_summaries WHERE town_slug=%s", (town_slug,))]
    docs = [r["document_id"] for r in conn.execute(
        "SELECT DISTINCT document_id FROM document_cards WHERE town_slug=%s", (town_slug,))]
    out = {"meeting_items": sum(sync_meeting(conn, town_slug, m, aliases) for m in meetings),
           "card_initiatives": sum(sync_document(conn, town_slug, d, aliases) for d in docs)}
    out["proposals"] = propose_unknown(conn, town_slug)
    out.update(propose_areas(conn, town_slug))
    conn.commit()
    return out


# ---------------- what the models are told ----------------

def known_topics(conn, town_slug: str, limit: int = 80) -> list[dict]:
    """Topics to offer the model, most relevant first: every admin, featured or boosted topic, then by evidence in
    the last 120 days, then recently updated. Hidden and closed topics are left out."""
    return conn.execute(
        """SELECT t.topic_id, t.title, t.brief, t.search_terms, t.origin
             FROM topics t
             LEFT JOIN LATERAL (SELECT count(*) AS n FROM topic_mentions m
                                 WHERE m.town_slug=t.town_slug AND m.topic_id=t.topic_id AND m.status='accepted'
                                   AND m.event_date >= current_date - 120) r ON true
            WHERE t.town_slug=%s AND t.status <> 'closed' AND NOT t.hidden
            ORDER BY (t.origin='admin' OR t.featured OR t.boost > 0) DESC, r.n DESC, t.updated_at DESC
            LIMIT %s""", (town_slug, limit)).fetchall()


@dataclass(frozen=True)
class Term:
    """One search term as an editor writes it:
    - `Coslin Drive`                      the phrase, any case (Postgres full text, so plurals match too)
    - `"PILOT"`                           in double quotes: the phrase with exactly this case (PILOT, not pilot)
    - `Encompass + prevention | coalition` the phrase, only in a passage that also has one of the words after `+`
    The two combine: `"PILOT" + payment | tax-exempt`."""
    phrase: str
    case_sensitive: bool = False
    context: tuple[str, ...] = ()


def parse_term(raw: str) -> Term:
    head, _, ctx = raw.partition("+")
    head = head.strip()
    cs = len(head) > 2 and head[0] == head[-1] == '"'
    phrase = head.strip('"').strip()
    context = tuple(c.strip().strip('"') for c in ctx.split("|") if c.strip().strip('"')) if ctx else ()
    return Term(phrase, cs, context)


def term_in_text(term: Term, text: str, low: str | None = None) -> bool:
    """A plain-text check of the same rule (for prompts and tests; matching itself runs in Postgres)."""
    low = low if low is not None else text.lower()
    hay, needle = (text, term.phrase) if term.case_sensitive else (low, term.phrase.lower())
    if not needle or not re.search(rf"(?<!\w){re.escape(needle)}", hay):
        return False
    return not term.context or any(re.search(rf"(?<!\w){re.escape(c.lower())}", low) for c in term.context)


def _title_phrase(title: str) -> str:
    return re.split(r"[(:]", title or "")[0].strip()


def topic_in_text(t: dict, text: str, low: str | None = None) -> bool:
    """Does the text name this topic: its title (before any ':' or '('), or one of its search terms?"""
    low = low if low is not None else text.lower()
    title = _title_phrase(t.get("title") or "")
    if len(title) >= 6 and re.search(rf"(?<!\w){re.escape(title.lower())}(?!\w)", low):
        return True
    return any(term_in_text(parse_term(s), text, low) for s in (t.get("search_terms") or []) if s.strip())


def topic_lines(topics: list[dict], text: str | None = None) -> str:
    """KNOWN TOPICS, one per line: id (title), plus the brief and search terms when the topic has them.

    With `text` (the document or meeting the model is reading), only topics the text names get their brief and
    terms; the rest are listed by id and title, enough to reuse the id. That keeps ~80 briefs out of every prompt."""
    if not topics:
        return "none yet"

    def full(t: dict) -> str:
        s = f"- {t['topic_id']} ({t['title']})"
        if t.get("brief"):
            s += f": {t['brief']}"
        if t.get("search_terms"):
            s += f" [look for: {', '.join(parse_term(x).phrase for x in t['search_terms'])}]"
        return s

    if text is None:
        return "\n" + "\n".join(full(t) for t in topics)
    low = text.lower()
    named = [t for t in topics if topic_in_text(t, text, low)]
    rest = [t for t in topics if t not in named]
    lines = ["Named in this text (with what each covers):"] + ([full(t) for t in named] or ["- none"])
    if rest:
        lines += ["Other topics (id and title only; reuse the id if the text is about one of them):"]
        lines += [f"- {t['topic_id']} ({t['title']})" for t in rest]
    return "\n" + "\n".join(lines)


# ---------------- admin operations ----------------

class TopicError(ValueError):
    pass


def _clean_terms(v) -> list[str]:
    if isinstance(v, str):
        v = re.split(r"[,\n]", v)
    return [t.strip() for t in (v or []) if t and t.strip()][:30]


def _boost_fields(data: dict, today: date) -> dict:
    out = {}
    if "boost" in data:
        b = int(data["boost"] or 0)
        if not 0 <= b <= 50:
            raise TopicError("boost must be 0-50 points")
        out["boost"] = b
        if b and not data.get("boost_until"):
            out["boost_until"] = today + timedelta(days=DEFAULT_BOOST_DAYS)
        if not b:
            out["boost_until"], out["boost_reason"] = None, None
    if data.get("boost_until"):
        out["boost_until"] = date.fromisoformat(str(data["boost_until"]))
    if "boost_reason" in data and out.get("boost", 1):
        out["boost_reason"] = (data["boost_reason"] or "").strip()[:300] or None
    return out


EDITABLE = {"title", "brief", "search_terms", "exclude_terms", "parent_topic_id", "status", "featured", "hidden",
            "area_id", "also_area_ids", "usd_ignore"}
GROUPING = {"area_id", "also_area_ids", "parent_topic_id"}


def _fields(data: dict, today: date) -> dict:
    out = {}
    for k in EDITABLE & data.keys():
        v = data[k]
        if k in ("search_terms", "exclude_terms", "also_area_ids"):
            v = _clean_terms(v)
        elif k == "usd_ignore":
            v = [x.strip()[:200] for x in (v or []) if isinstance(x, str) and x.strip()][:50]
        elif k in ("featured", "hidden"):
            v = bool(v)
        elif k == "status" and v not in ("open", "watching", "closed"):
            raise TopicError("status must be open, watching or closed")
        elif isinstance(v, str):
            v = v.strip() or None
        out[k] = v
    if "title" in out and not out["title"]:
        raise TopicError("a topic needs a title")
    out.update(_boost_fields(data, today))
    return out


def create_topic(conn, town_slug: str, data: dict, *, today: date | None = None) -> dict:
    today = today or date.today()
    title = (data.get("title") or "").strip()
    tid = (data.get("topic_id") or "").strip() or slugify(title)
    if not title or not TOPIC_ID.match(tid):
        raise TopicError("give a title and a lowercase kebab-case id (letters, numbers, dashes)")
    if conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, tid)).fetchone():
        raise TopicError(f"topic {tid} already exists")
    if (a := alias_map(conn, town_slug).get(tid)):
        raise TopicError(f"{tid} is already another name for {a}")
    f = _fields({"status": "watching", **data, "title": title}, today)
    _check_parent(conn, town_slug, tid, f.get("parent_topic_id"))
    _check_areas(conn, town_slug, f)
    if GROUPING & f.keys() and (f.get("area_id") or f.get("parent_topic_id")):
        f["grouping_by"] = "human"
    cols = ["town_slug", "topic_id", "origin", "first_seen"] + list(f)
    conn.execute(f"INSERT INTO topics ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})",
                 [town_slug, tid, "admin", today] + list(f.values()))
    _settle_proposal(conn, town_slug, tid, "approved")
    conn.commit()
    return get_topic_admin(conn, town_slug, tid)


def update_topic(conn, town_slug: str, topic_id: str, data: dict, *, today: date | None = None) -> dict:
    f = _fields(data, today or date.today())
    if not f:
        raise TopicError("nothing to change")
    cur = conn.execute("SELECT area_id, also_area_ids, parent_topic_id FROM topics WHERE town_slug=%s AND topic_id=%s",
                       (town_slug, topic_id)).fetchone()
    if not cur:
        raise TopicError(f"no topic {topic_id}")
    if "parent_topic_id" in f:
        _check_parent(conn, town_slug, topic_id, f["parent_topic_id"])
    _check_areas(conn, town_slug, f)
    # Changing the area, the other areas or the parent makes the grouping yours; saving other fields leaves it as it was.
    if any(k in f and f[k] != cur[k] for k in GROUPING):
        f["grouping_by"] = "human"
    if f.get("featured"):   # one featured topic at a time
        conn.execute("UPDATE topics SET featured=false WHERE town_slug=%s AND topic_id<>%s", (town_slug, topic_id))
    sets = ", ".join(f"{k}=%s" for k in f)
    conn.execute(f"UPDATE topics SET {sets}, updated_at=now() WHERE town_slug=%s AND topic_id=%s",
                 list(f.values()) + [town_slug, topic_id])
    conn.commit()
    return get_topic_admin(conn, town_slug, topic_id)


def _check_parent(conn, town_slug: str, topic_id: str, parent: str | None) -> None:
    if not parent:
        return
    if parent == topic_id:
        raise TopicError("a topic can't be its own parent")
    if not conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, parent)).fetchone():
        raise TopicError(f"no parent topic {parent}")


def _check_areas(conn, town_slug: str, f: dict) -> None:
    known = {r["area_id"] for r in conn.execute("SELECT area_id FROM topic_areas WHERE town_slug=%s", (town_slug,))}
    if f.get("area_id") and f["area_id"] not in known:
        raise TopicError(f"no area {f['area_id']}")
    if "also_area_ids" in f:
        if bad := [a for a in f["also_area_ids"] if a not in known]:
            raise TopicError(f"no area {', '.join(bad)}")
        f["also_area_ids"] = [a for a in dict.fromkeys(f["also_area_ids"]) if a != f.get("area_id")]


def merge_topics(conn, town_slug: str, alias_id: str, into: str, *, by: str = "human") -> dict:
    """Make alias_id another name for `into`: its evidence, timeline and children move over; nothing is lost."""
    aliases = alias_map(conn, town_slug)
    into = resolve(aliases, into)
    if alias_id == into:
        raise TopicError("can't merge a topic into itself")
    if not conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, into)).fetchone():
        raise TopicError(f"no topic {into}")
    old = conn.execute("SELECT first_seen FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, alias_id)).fetchone()
    if old:
        conn.execute(
            """INSERT INTO topic_events (town_slug, topic_id, event_date, body, entry, meeting_id, week, created_at)
               SELECT town_slug, %s, event_date, body, entry, meeting_id, week, created_at FROM topic_events
                WHERE town_slug=%s AND topic_id=%s ON CONFLICT DO NOTHING""", (into, town_slug, alias_id))
        conn.execute("""UPDATE topics SET first_seen=LEAST(first_seen, %s), updated_at=now()
                         WHERE town_slug=%s AND topic_id=%s""", (old["first_seen"], town_slug, into))
        conn.execute("UPDATE topics SET parent_topic_id=%s WHERE town_slug=%s AND parent_topic_id=%s",
                     (into, town_slug, alias_id))
        conn.execute("UPDATE topic_aliases SET topic_id=%s WHERE town_slug=%s AND topic_id=%s", (into, town_slug, alias_id))
        if conn.execute("SELECT to_regclass('topic_candidates') IS NOT NULL AS ok").fetchone()["ok"]:
            conn.execute("""DELETE FROM topic_candidates a WHERE a.town_slug=%s AND a.topic_id=%s AND EXISTS (
                              SELECT 1 FROM topic_candidates b WHERE b.topic_id=%s AND b.chunk_id=a.chunk_id)""",
                         (town_slug, alias_id, into))
            conn.execute("UPDATE topic_candidates SET topic_id=%s WHERE town_slug=%s AND topic_id=%s", (into, town_slug, alias_id))
        if conn.execute("SELECT to_regclass('topic_views_daily') IS NOT NULL AS ok").fetchone()["ok"]:
            # Readers of the merged topic count for the topic it joins (an upper bound: one reader may have read both).
            conn.execute("""INSERT INTO topic_views_daily (town_slug, topic_id, day, uniques)
                            SELECT town_slug, %s, day, uniques FROM topic_views_daily WHERE town_slug=%s AND topic_id=%s
                            ON CONFLICT (town_slug, topic_id, day) DO UPDATE
                              SET uniques = topic_views_daily.uniques + EXCLUDED.uniques""", (into, town_slug, alias_id))
        if conn.execute("SELECT to_regclass('topic_pictures') IS NOT NULL AS ok").fetchone()["ok"]:
            from . import topic_pictures

            topic_pictures.move(conn, town_slug, alias_id, into)
        conn.execute("DELETE FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, alias_id))
    conn.execute(
        """INSERT INTO topic_aliases (town_slug, alias_id, topic_id, decided_by) VALUES (%s,%s,%s,%s)
           ON CONFLICT (town_slug, alias_id) DO UPDATE SET topic_id=EXCLUDED.topic_id, decided_by=EXCLUDED.decided_by,
             decided_at=now()""", (town_slug, alias_id, into, by))
    n = conn.execute("UPDATE topic_mentions SET topic_id=%s WHERE town_slug=%s AND topic_id=%s",
                     (into, town_slug, alias_id)).rowcount
    _settle_proposal(conn, town_slug, alias_id, "approved", by=by)
    conn.commit()
    return {"merged": alias_id, "into": into, "mentions_moved": n}


def move_mentions(conn, town_slug: str, refs: list[str], to_topic: str, *, from_topic: str | None = None) -> dict:
    """Move pieces of evidence (topic_mentions refs) to another topic, e.g. when a project is split out of a policy
    topic. Moved rows are marked found_by='human', so sync_meeting / sync_document keep them where they were put."""
    to_topic = resolve(alias_map(conn, town_slug), to_topic)
    if not conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, to_topic)).fetchone():
        raise TopicError(f"no topic {to_topic}")
    if not refs:
        raise TopicError("give the evidence refs to move")
    sql = "UPDATE topic_mentions SET topic_id=%s, found_by='human' WHERE town_slug=%s AND ref = ANY(%s)"
    args: list = [to_topic, town_slug, list(refs)]
    if from_topic:
        sql += " AND topic_id=%s"
        args.append(from_topic)
    n = conn.execute(sql, args).rowcount
    missing = len(set(refs)) - n
    if missing:
        conn.rollback()
        raise TopicError(f"{missing} of the refs are not evidence" + (f" of {from_topic}" if from_topic else ""))
    conn.commit()
    return {"moved": n, "to": to_topic}


def _settle_proposal(conn, town_slug: str, topic_id: str, status: str, by: str = "human") -> None:
    conn.execute("""UPDATE topic_proposals SET status=%s, decided_by=%s, decided_at=now()
                     WHERE town_slug=%s AND topic_id=%s AND status='pending'""", (status, by, town_slug, topic_id))


def decide_proposal(conn, town_slug: str, proposal_id: int, action: str, *, target: str | None = None,
                    title: str | None = None) -> dict:
    """action: merge (into target, or the suggested topic), create (a new discovered topic), reject."""
    p = conn.execute("SELECT * FROM topic_proposals WHERE id=%s AND town_slug=%s AND status='pending'",
                     (proposal_id, town_slug)).fetchone()
    if p is None:
        raise TopicError("no pending proposal with that id")
    project = (p["payload"] or {}).get("project")   # from projects.propose: an address before a land-use board
    if action == "merge":
        into = target or p["target_id"] or (p["payload"] or {}).get("suggested")
        if not into:
            raise TopicError("choose the topic to merge into")
        if project:   # the topic it joins learns the address, so its sweeps find the project's documents
            conn.execute("""UPDATE topics SET search_terms = ARRAY(SELECT DISTINCT unnest(search_terms || %s::text[]))
                             WHERE town_slug=%s AND topic_id=%s""", (project.get("search_terms") or [], town_slug,
                                                                     resolve(alias_map(conn, town_slug), into)))
        return merge_topics(conn, town_slug, p["topic_id"], into)
    if action == "create" and project:
        from . import projects, sweep
        fields = projects.topic_fields(project, title)
        if not conn.execute("SELECT 1 FROM topic_areas WHERE town_slug=%s AND area_id=%s",
                            (town_slug, fields["area_id"])).fetchone():
            fields.pop("area_id")   # areas not loaded yet (topic_areas.yaml): propose_areas fills it in later
        create_topic(conn, town_slug, {"topic_id": p["topic_id"], **fields})
        m = sweep.match_topics(conn, town_slug, topic_ids=[p["topic_id"]])
        conn.commit()
        return {"created": p["topic_id"], "new_candidates": m.get("new_candidates", 0)}
    if action == "create":
        first = conn.execute("SELECT min(event_date) AS d FROM topic_mentions WHERE town_slug=%s AND topic_id=%s",
                             (town_slug, p["topic_id"])).fetchone()["d"]
        conn.execute("""INSERT INTO topics (town_slug, topic_id, title, status, origin, first_seen)
                        VALUES (%s,%s,%s,'open','discovered',%s) ON CONFLICT DO NOTHING""",
                     (town_slug, p["topic_id"], (title or p["title"] or p["topic_id"]).strip(), first))
        _settle_proposal(conn, town_slug, p["topic_id"], "approved")
        propose_unknown(conn, town_slug)   # other card ids may now look like the new topic
        propose_areas(conn, town_slug)
        conn.commit()
        return {"created": p["topic_id"]}
    if action == "reject":
        _settle_proposal(conn, town_slug, p["topic_id"], "rejected")
        conn.commit()
        return {"rejected": p["topic_id"]}
    raise TopicError("action must be merge, create or reject")


def get_topic_admin(conn, town_slug: str, topic_id: str) -> dict:
    t = conn.execute(
        """SELECT topic_id, title, status, origin, brief, search_terms, exclude_terms, parent_topic_id, boost,
                  boost_reason, boost_until, featured, hidden, area_id, also_area_ids, grouping_by, usd_ignore
             FROM topics WHERE town_slug=%s AND topic_id=%s""",
        (town_slug, topic_id)).fetchone()
    return dict(t) if t else {}


# ---------------- areas (grouping) ----------------

def areas_path(towns_dir, slug: str):
    return towns_dir / slug / "topic_areas.yaml"


def load_areas(conn, town_slug: str, data: dict) -> dict:
    """Add the starter areas (titles edited in admin are kept) and propose each listed topic's grouping.
    A topic grouped by hand (grouping_by='human') is never changed."""
    aliases = alias_map(conn, town_slug)
    topics = {r["topic_id"]: r["grouping_by"] for r in conn.execute(
        "SELECT topic_id, grouping_by FROM topics WHERE town_slug=%s", (town_slug,))}
    out = Counter()
    unknown = []
    area_ids = [a["id"] for a in data.get("areas") or []]
    for i, a in enumerate(data.get("areas") or []):
        out["areas_added"] += conn.execute(
            """INSERT INTO topic_areas (town_slug, area_id, title, blurb, sort, icon, tint) VALUES (%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT DO NOTHING""",
            (town_slug, a["id"], a["title"], a.get("blurb"), (i + 1) * 10, a.get("icon"), a.get("tint"))).rowcount
        # Icon and tint fill in only where empty, so a later admin choice is kept.
        conn.execute("""UPDATE topic_areas SET icon=coalesce(icon, %s), tint=coalesce(tint, %s)
                        WHERE town_slug=%s AND area_id=%s""", (a.get("icon"), a.get("tint"), town_slug, a["id"]))
    for a in data.get("areas") or []:
        for t in a.get("topics") or []:
            t = {"id": t} if isinstance(t, str) else t
            tid = resolve(aliases, t["id"])
            if tid not in topics:
                unknown.append(t["id"])
                continue
            if topics[tid] == "human":
                out["kept_human"] += 1
                continue
            also = [x for x in t.get("also") or [] if x != a["id"]]
            if bad := [x for x in also if x not in area_ids]:
                raise TopicError(f"{t['id']}: unknown areas {bad}")
            parent = resolve(aliases, t["parent"]) if t.get("parent") else None
            if parent and parent not in topics:
                unknown.append(t["parent"])
                parent = None
            conn.execute(
                """UPDATE topics SET area_id=%s, also_area_ids=%s, parent_topic_id=coalesce(%s, parent_topic_id),
                          grouping_by='proposed', updated_at=now() WHERE town_slug=%s AND topic_id=%s""",
                (a["id"], also, parent, town_slug, tid))
            out["proposed"] += 1
    out.update(propose_areas(conn, town_slug))
    conn.commit()
    return {**dict(out), "unknown_topics": unknown}


def propose_areas(conn, town_slug: str) -> dict:
    """Give every topic with no area a proposed one: the home area most common among topics whose evidence sits on
    the same pages or in the same meetings. No AI; the admin confirms or moves it."""
    rows = conn.execute(
        """WITH loose AS (SELECT topic_id FROM topics WHERE town_slug=%(t)s AND area_id IS NULL AND grouping_by IS NULL),
                near AS (
                  SELECT l.topic_id, o.area_id, count(*) AS n
                    FROM loose l
                    JOIN topic_mentions a ON a.town_slug=%(t)s AND a.topic_id=l.topic_id AND a.status='accepted'
                    JOIN topic_mentions b ON b.town_slug=%(t)s AND b.status='accepted' AND b.topic_id <> a.topic_id
                         AND ((a.meeting_id IS NOT NULL AND b.meeting_id = a.meeting_id)
                           OR (a.document_id IS NOT NULL AND b.document_id = a.document_id
                               AND (a.page IS NULL OR b.page IS NULL OR abs(a.page - b.page) <= 1)))
                    JOIN topics o ON o.town_slug=%(t)s AND o.topic_id=b.topic_id AND o.area_id IS NOT NULL
                   GROUP BY 1, 2)
           SELECT DISTINCT ON (topic_id) topic_id, area_id FROM near ORDER BY topic_id, n DESC, area_id""",
        {"t": town_slug}).fetchall()
    for r in rows:
        conn.execute("""UPDATE topics SET area_id=%s, grouping_by='proposed' WHERE town_slug=%s AND topic_id=%s
                         AND area_id IS NULL AND grouping_by IS NULL""", (r["area_id"], town_slug, r["topic_id"]))
    return {"areas_guessed": len(rows)}


def save_area(conn, town_slug: str, data: dict) -> dict:
    """Create or edit an area (title, blurb, sort)."""
    title = (data.get("title") or "").strip()
    aid = (data.get("area_id") or "").strip() or slugify(title)
    if not title or not TOPIC_ID.match(aid):
        raise TopicError("give the area a title")
    sort = int(data.get("sort") or 0) or None
    conn.execute(
        """INSERT INTO topic_areas (town_slug, area_id, title, blurb, sort)
           VALUES (%s,%s,%s,%s, coalesce(%s, (SELECT coalesce(max(sort),0) + 10 FROM topic_areas WHERE town_slug=%s)))
           ON CONFLICT (town_slug, area_id) DO UPDATE SET title=EXCLUDED.title, blurb=EXCLUDED.blurb,
             sort=coalesce(%s, topic_areas.sort), updated_at=now()""",
        (town_slug, aid, title, (data.get("blurb") or "").strip() or None, sort, town_slug, sort))
    conn.commit()
    return {"area_id": aid}


def delete_area(conn, town_slug: str, area_id: str, move_to: str | None = None) -> dict:
    """Remove an area. Its topics move to move_to (or become ungrouped); it is dropped from every 'also' list."""
    if move_to == area_id:
        move_to = None
    if move_to and not conn.execute("SELECT 1 FROM topic_areas WHERE town_slug=%s AND area_id=%s", (town_slug, move_to)).fetchone():
        raise TopicError(f"no area {move_to}")
    n = conn.execute("UPDATE topics SET area_id=%s, grouping_by=CASE WHEN %s::text IS NULL THEN NULL ELSE 'human' END "
                     "WHERE town_slug=%s AND area_id=%s", (move_to, move_to, town_slug, area_id)).rowcount
    conn.execute("UPDATE topics SET also_area_ids=array_remove(also_area_ids, %s) WHERE town_slug=%s", (area_id, town_slug))
    if not conn.execute("DELETE FROM topic_areas WHERE town_slug=%s AND area_id=%s", (town_slug, area_id)).rowcount:
        raise TopicError(f"no area {area_id}")
    conn.commit()
    return {"deleted": area_id, "moved": n, "to": move_to}


def confirm_grouping(conn, town_slug: str, topic_ids: list[str] | None = None, area_id: str | None = None) -> dict:
    """Accept proposed groupings as they are: given topics, or every proposed topic in an area."""
    if not topic_ids and not area_id:
        raise TopicError("give topic ids or an area")
    n = conn.execute(
        """UPDATE topics SET grouping_by='human' WHERE town_slug=%s AND grouping_by='proposed'
             AND (topic_id = ANY(%s) OR area_id = %s)""", (town_slug, topic_ids or [], area_id)).rowcount
    conn.commit()
    return {"confirmed": n}


# ---------------- status ----------------

def status(conn, town_slug: str) -> dict:
    """What's waiting for the refresh process (step 0)."""
    from .sweep import INDEXABLE, STALE     # sweep imports this module

    one = lambda sql, *a: conn.execute(sql, (town_slug, *a)).fetchone()["n"]  # noqa: E731
    return {
        "topics": one("SELECT count(*) AS n FROM topics WHERE town_slug=%s AND NOT hidden"),
        "admin_topics": one("SELECT count(*) AS n FROM topics WHERE town_slug=%s AND origin='admin'"),
        "boosted": one("SELECT count(*) AS n FROM topics WHERE town_slug=%s AND boost>0 AND (boost_until IS NULL OR boost_until >= current_date)"),
        "mentions": one("SELECT count(*) AS n FROM topic_mentions WHERE town_slug=%s AND status='accepted'"),
        "proposals_pending": one("SELECT count(*) AS n FROM topic_proposals WHERE town_slug=%s AND status='pending'"),
        "card_parts": one("SELECT count(*) AS n FROM document_cards WHERE town_slug=%s"),
        "kept_documents_without_cards": one(
            """SELECT count(*) AS n FROM doc_catalog c JOIN documents d ON d.id=c.document_id
                WHERE c.town_slug=%s AND c.keep AND NOT c.search_only AND length(coalesce(d.body,'')) > 200
                  AND NOT EXISTS (SELECT 1 FROM document_cards k WHERE k.document_id=d.id)"""),
        "passages_to_judge": one("SELECT count(*) AS n FROM topic_candidates WHERE town_slug=%s AND status='pending'"),
        "documents_not_chunked": one(
            f"""SELECT count(*) AS n FROM documents d LEFT JOIN doc_chunk_state s ON s.document_id=d.id
                WHERE d.town_slug=%s AND {INDEXABLE} AND {STALE}"""),
        "topics_needing_page": one(
            """SELECT count(*) AS n FROM topics t WHERE t.town_slug=%s AND NOT t.hidden AND EXISTS (
                 SELECT 1 FROM topic_mentions m WHERE m.town_slug=t.town_slug AND m.topic_id=t.topic_id AND m.status='accepted'
                   AND m.created_at > coalesce(t.dossier_at, '-infinity'::timestamptz))"""),
        "proposals_with_ai_recommendation": one(
            "SELECT count(*) AS n FROM topic_proposals WHERE town_slug=%s AND status='pending' AND payload ? 'model'"),
        "meetings_without_summary": one(
            """SELECT count(*) AS n FROM meetings m WHERE m.town_slug=%s AND m.status='held'
                 AND EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id=m.id AND d.kind IN ('transcript','minutes'))
                 AND NOT EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id=m.id)"""),
        # Editors' decisions the AI passes keep to (docs/admin-curation-design.md); report them after a refresh.
        "editor_curations": one("SELECT count(*) AS n FROM curations WHERE town_slug=%s AND revoked_at IS NULL"),
        "editor_additions": one("SELECT count(*) AS n FROM editor_content WHERE town_slug=%s AND archived_at IS NULL"),
        "editor_corrections": one("SELECT count(*) AS n FROM source_corrections WHERE town_slug=%s AND revoked_at IS NULL AND status='live'"),
        "corrections_needing_review": one(
            "SELECT count(*) AS n FROM source_corrections WHERE town_slug=%s AND revoked_at IS NULL AND status='needs_review'"),
    }
