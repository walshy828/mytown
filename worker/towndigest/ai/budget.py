"""AI work budget: what every AI pass has waiting, what it would cost in tokens, and what it is worth.

No AI here. Each waiting item gets an impact tier from rules (what the site does with it: connect it to a topic that
residents are following, a meeting coming up, a recent decision) and a token estimate from the text the model would
actually read (after clean.py). The snapshot is stored as app_settings key `ai_budget` and drawn on Admin → Pipeline.

Tiers:
  high    feeds the Five / top topics, an upcoming meeting, or a recent high-value document: do these first
  medium  feeds a topic or is recent: worth doing when the high tier is clear
  low     catch-up: old, unlinked, or a small change to a page; do only with tokens to spare
  skip    no value for the site (property and assessment listings, no readable text, marked not worth reading);
          never exported unless asked for by id

The same rules order `cards --export` (high first) and its `--tier` filter, and gate topic-page rewrites
(`dossier_gate`): a page is rewritten when its new evidence is material, not on every passing mention.

Run: `towndigest budget --town X` (also the enrichment step `budget`, in NIGHTLY).
"""
from __future__ import annotations

import json
import re
import tempfile
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from psycopg.types.json import Jsonb

from .usage import CHARS_PER_TOKEN

TIERS = ("high", "medium", "low", "skip")
TIER_RANK = {t: i for i, t in enumerate(TIERS)}
TOP_TOPICS = 15          # rank at or above this counts as a top topic
FIVE = 5

# Property, assessment and tax listings: lists of residents and parcels, no value for the site's topics (and
# personal data). Excluded from AI work as a rule (decided 2026-12-16).
LISTING = re.compile(
    r"\b(real estate|property|personal property)\s+(tax\s+)?(assessments?|valuations?|values)\b|"
    r"\bassessor'?s?\s+(list|roll|database|data)\b|\btax\s+(roll|list|title list)\b|\babutters?'?\s+list\b|"
    r"\bcommitment\s+(book|list)\b|\bstreet\s+list(ing)?\b|\bproperty\s+list(ing)?\b|\bparcel\s+list\b",
    re.I)
MIN_TEXT = 400           # cleaned characters below this: nothing to read (scan without OCR text)

TYPE_WEIGHT = {"budget": 3, "warrant": 3, "audit": 3, "plan": 3, "report": 3,
               "minutes": 2, "decision": 2, "contract": 2, "study": 2,
               "policy": 1, "bid": 1, "other": 1,
               "map": 0, "legal_notice": 0, "agenda": 0, "packet": 0}

# Fixed cost of one agent task besides its text: the task header, KNOWN TOPICS lines, the validator run and its
# reply. The shared instructions are read once per agent (~5 tasks), so a share of them is included.
TASK_OVERHEAD = {"cards": 1500, "summaries": 2000, "previews": 1500, "judge": 600, "dossiers": 2500,
                 "roadmaps": 1500, "triage": 0, "headlines": 100, "discussion": 1500, "stories": 2500, "latest": 1000,
                 "school_posts": 1500, "boards": 1500}
# Output tokens per item when there is no history to go by.
OUT_DEFAULT = {"cards": 2500, "summaries": 2500, "previews": 2000, "judge": 70, "dossiers": 3500,
               "roadmaps": 900, "triage": 25, "headlines": 40, "discussion": 1200, "stories": 3000, "latest": 800,
               "school_posts": 1200, "boards": 1800}
MODEL = {"cards": "Haiku (Claude Code)", "summaries": "API nightly (last 3 weeks); Haiku for older",
         "previews": "API nightly", "judge": "Haiku (Claude Code) or API", "dossiers": "Sonnet (Claude Code)",
         "roadmaps": "Sonnet (Claude Code)", "triage": "Haiku (Claude Code)", "headlines": "API nightly",
         "discussion": "Haiku (Claude Code)", "stories": "Sonnet (Claude Code)", "latest": "Haiku (Claude Code)",
         "school_posts": "Haiku (Claude Code)", "boards": "Sonnet and Haiku (Claude Code)"}
# in running order, which is the order Admin → Pipeline lists them
LABEL = {"triage": "Sort titles", "summaries": "Meeting summaries", "headlines": "Meeting headlines",
         "previews": "Meeting previews", "judge": "Judge topic matches", "cards": "Document cards",
         "school_posts": "School newsletters", "discussion": "Discussion notes", "dossiers": "Topic pages",
         "roadmaps": "Decision paths", "stories": "Topic stories", "latest": "Latest-only updates",
         "boards": "Board profiles and charters"}


def tok(chars: int) -> int:
    return round(chars / CHARS_PER_TOKEN)


def tier_of(score: int, hi: int, mid: int) -> str:
    return "high" if score >= hi else "medium" if score >= mid else "low"


def topic_ranks(conn, town_slug: str) -> dict[str, int]:
    rows = conn.execute(
        """SELECT topic_id, rank FROM topic_score_history WHERE town_slug=%s
            AND day = (SELECT max(day) FROM topic_score_history WHERE town_slug=%s)""", (town_slug, town_slug)).fetchall()
    out = {r["topic_id"]: r["rank"] for r in rows}
    for r in conn.execute("SELECT topic_id FROM topics WHERE town_slug=%s AND featured", (town_slug,)).fetchall():
        out[r["topic_id"]] = min(out.get(r["topic_id"], FIVE), FIVE)
    return out


# ---------------- documents (cards) ----------------

def _doc_links(conn, town_slug: str) -> dict[int, set[str]]:
    """Topics each document is already connected to (evidence or passages waiting to be judged)."""
    links: dict[int, set[str]] = defaultdict(set)
    for r in conn.execute(
            """SELECT document_id, topic_id FROM topic_mentions WHERE town_slug=%s AND document_id IS NOT NULL
                 AND status IN ('accepted', 'proposed')
               UNION SELECT document_id, topic_id FROM topic_candidates WHERE town_slug=%s AND status IN ('pending', 'accepted')""",
            (town_slug, town_slug)).fetchall():
        links[r["document_id"]].add(r["topic_id"])
    return links


def doc_impact(doc: dict, links: set[str], ranks: dict[str, int], *, today: date, clean_chars: int | None = None
               ) -> tuple[str, int, list[str]]:
    """(tier, score, reasons) for carding one document."""
    title = doc.get("title") or ""
    if doc.get("keep") is False:
        return "skip", 0, ["marked not worth reading in the catalog"]
    if doc.get("search_only"):
        return "skip", 0, ["search only: no AI unless asked by id"]
    if LISTING.search(title):
        return "skip", 0, ["property or assessment listing"]
    if clean_chars is not None and clean_chars < MIN_TEXT:
        return "skip", 0, ["no readable text (needs OCR)"]
    score, why = 0, []
    w = TYPE_WEIGHT.get(doc.get("doc_type") or "other", 1)
    score += w
    why.append(f"{doc.get('doc_type') or 'untyped'} (+{w})")
    if doc.get("high_value"):
        score += 2
        why.append("high value (+2)")
    year = doc.get("year")
    if not year and doc.get("published_at"):
        year = doc["published_at"].year
    if year:
        if year >= today.year - 1:
            score += 3
            why.append(f"{year} (+3)")
        elif year >= today.year - 3:
            score += 1
            why.append(f"{year} (+1)")
        else:
            why.append(f"{year}, older")
    else:
        score += 1
        why.append("year unknown (+1)")
    if links:
        best = min((ranks.get(t, 999) for t in links), default=999)
        if best <= TOP_TOPICS:
            score += 3
            why.append(f"feeds a top-{TOP_TOPICS} topic (+3)")
        else:
            score += 2
            why.append(f"feeds {len(links)} topic{'s' if len(links) > 1 else ''} (+2)")
    return tier_of(score, 7, 4), score, why


def card_docs(conn, town_slug: str, *, today: date | None = None, only_pending: bool = True,
              year: int | None = None) -> list[dict]:
    """Kept documents that would be carded, each with tier, score, reasons, parts and token estimates."""
    from .cards import doc_parts, split_pages
    from .clean import clean_pages

    today = today or date.today()
    ranks = topic_ranks(conn, town_slug)
    links = _doc_links(conn, town_slug)
    where = ["d.town_slug=%s", "length(coalesce(d.body,'')) > 200", "d.kind IN ('catalog_doc', 'town_doc')",
             "NOT (d.meta ? 'superseded_by')"]   # an earlier upload of a file the town linked
    args: list = [town_slug]
    if only_pending:
        where.append("NOT EXISTS (SELECT 1 FROM document_cards k WHERE k.document_id=d.id)")
    if year:
        where.append("(c.year = %s OR (c.year IS NULL AND extract(year FROM d.published_at) = %s))")
        args += [year, year]
    rows = conn.execute(
        f"""SELECT DISTINCT ON (d.id) d.id, d.title, d.body, d.published_at, c.doc_type, c.year, c.keep, c.search_only,
                   coalesce(c.high_value, (d.meta->>'high_value')::boolean, false) AS high_value
              FROM documents d LEFT JOIN doc_catalog c ON c.document_id=d.id
             WHERE {' AND '.join(where)} ORDER BY d.id""", args).fetchall()
    out = []
    for r in rows:
        cleaned = clean_pages(split_pages(r["body"]))
        body = "".join(f"--- page {n} ---{t}" for n, t in cleaned.items())
        chars = sum(len(t) for t in cleaned.values())
        tier, score, why = doc_impact(r, links.get(r["id"], set()), ranks, today=today, clean_chars=chars)
        parts = len(doc_parts(body, [])) if tier != "skip" else 0
        out.append({"id": r["id"], "title": r["title"], "tier": tier, "score": score, "why": why, "parts": parts,
                    "in_tokens": tok(chars) + parts * TASK_OVERHEAD["cards"] if parts else 0,
                    "raw_tokens": tok(len(r["body"]))})
    return out


def doc_order(conn, town_slug: str) -> dict[int, tuple[str, int]]:
    """document id -> (tier, score), for ordering and filtering the cards export. Cheap: no text cleaning."""
    today = date.today()
    ranks = topic_ranks(conn, town_slug)
    links = _doc_links(conn, town_slug)
    rows = conn.execute(
        """SELECT DISTINCT ON (d.id) d.id, d.title, d.published_at, c.doc_type, c.year, c.keep, c.search_only,
                  coalesce(c.high_value, (d.meta->>'high_value')::boolean, false) AS high_value
             FROM documents d LEFT JOIN doc_catalog c ON c.document_id=d.id WHERE d.town_slug=%s ORDER BY d.id""",
        (town_slug,)).fetchall()
    out = {}
    for r in rows:
        tier, score, _ = doc_impact(r, links.get(r["id"], set()), ranks, today=today)
        out[r["id"]] = (tier, score)
    return out


# ---------------- topic pages ----------------

def dossier_gate(conn, town_slug: str, topic_ids: list[str] | None = None) -> dict[str, dict]:
    """Topics whose page is older than its evidence, each with tier and whether a rewrite is due now.
    Only material evidence counts (topic_mentions.material, migration 0052: votes, scheduled decisions, dollar figures,
    decide-by dates, must-know / money / attention items; passages judged "about"). Due: top topics on any material
    evidence; others once there is enough of it (3+ about passages, or a meeting item, or anything an editor added). Not due = wait: the next material evidence brings the page up to date in one pass."""
    from .topic_passes import topics_needing_dossier

    ranks = topic_ranks(conn, town_slug)
    closed = {r["topic_id"] for r in conn.execute(
        "SELECT topic_id FROM topics WHERE town_slug=%s AND status='closed'", (town_slug,)).fetchall()}
    out = {}
    for t in topics_needing_dossier(conn, town_slug, topic_ids):
        tid = t["topic_id"]
        new = conn.execute(
            """SELECT count(*)::int AS n, count(*) FILTER (WHERE relevance='about')::int AS about,
                      count(*) FILTER (WHERE source='meeting_item')::int AS items
                 FROM topic_mentions WHERE town_slug=%s AND topic_id=%s AND status='accepted' AND material
                  AND created_at > coalesce(%s, '-infinity'::timestamptz)""", (town_slug, tid, t["dossier_at"])).fetchone()
        editor = conn.execute(
            """SELECT count(*)::int AS n FROM editor_content WHERE town_slug=%s AND topic_id=%s AND feeds_ai
                 AND greatest(updated_at, archived_at) > coalesce(%s, '-infinity'::timestamptz)""",
            (town_slug, tid, t["dossier_at"])).fetchone()["n"]
        rank = ranks.get(tid, 999)
        never = t["dossier_at"] is None
        why = [f"{new['n']} new evidence ({new['about']} about, {new['items']} meeting items)"]
        if rank <= FIVE:
            tier = "high"
            why.append(f"in the Five (rank {rank})")
        elif rank <= TOP_TOPICS or never or editor or new["items"] >= 2 or new["about"] >= 5:
            tier = "medium"
            why.append(f"rank {rank}" if rank <= TOP_TOPICS else "no page yet" if never
                       else "editor additions" if editor else "material new evidence")
        else:
            tier = "low"
            why.append(f"rank {rank if rank < 999 else 'unranked'}")
        due = tier == "high" or never or bool(editor) or new["about"] >= 3 or new["items"] >= 1
        if not due:
            why.append("waits for more evidence")
        if tid in closed and not editor:   # optional: nobody is waiting on a closed topic's page
            tier = "low"
            why.append("topic closed")
        out[tid] = {"tier": tier, "due": due, "rank": rank, "why": why, "new": dict(new), "editor": editor, "never": never}
    return out


# ---------------- the snapshot ----------------

def _avg_out(conn, town_slug: str, pass_: str) -> int:
    r = conn.execute(
        """SELECT avg(output_tokens)::int AS a, count(*)::int AS n FROM ai_usage
            WHERE town_slug=%s AND pass=%s AND output_tokens IS NOT NULL AND created_at > now() - interval '60 days'""",
        (town_slug, pass_)).fetchone()
    return r["a"] if r and r["n"] >= 10 else OUT_DEFAULT[pass_]


def _add(acc: dict, tier: str, n: int, inp: int, out: int) -> None:
    b = acc.setdefault(tier, {"items": 0, "in_tokens": 0, "out_tokens": 0})
    b["items"] += n
    b["in_tokens"] += inp
    b["out_tokens"] += out


def _age_tier(day: date, today: date) -> str:
    age = (today - day).days
    return "high" if age <= 60 else "medium" if age <= 365 else "low"


def _more_passes(conn, town_slug: str, ranks: dict[str, int], towns_dir: Path | None, today: date, avg) -> dict:
    """The smaller passes, sized the same way: what each would export now (nothing is kept). Also how many meetings
    are left out of the discussion notes because they wait for an enhanced transcript."""
    from .. import board_profiles, school_posts
    from . import discussion, headlines, latest, story

    out: dict[str, dict] = {p: {} for p in ("headlines", "school_posts", "discussion", "stories", "latest", "boards")}

    def add(pass_: str, tier: str, chars: int) -> None:
        _add(out[pass_], tier, 1, tok(chars) + TASK_OVERHEAD[pass_], avg(pass_))

    for h in headlines.pending(conn, town_slug):
        add("headlines", _age_tier(date.fromisoformat(h["date"]), today), len(json.dumps(h, default=str)))
    flagged = {r["meeting_id"] for r in conn.execute(
        "SELECT meeting_id FROM transcription_flags WHERE town_slug=%s AND done_at IS NULL", (town_slug,)).fetchall()}
    on_mac = 0
    for mid, only in discussion.select_meetings(conn, town_slug):
        task = discussion.meeting_task(conn, mid, item_filter=only)
        if not task:
            continue
        have = discussion._stored(conn, mid)
        chars = sum(len(it["slice"]) for it in task["items"] if have.get(it["item"]) != it["input_hash"])
        if chars and mid in flagged:   # the new transcript would make these notes due again
            on_mac += 1
        elif chars:
            add("discussion", _age_tier(date.fromisoformat(task["date"]), today), chars)

    def topic_tier(tid: str) -> str:
        r = ranks.get(tid, 999)
        return "high" if r <= FIVE else "medium" if r <= TOP_TOPICS else "low"

    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for w in story.export_stories(conn, town_slug, root / "story"):
            add("stories", topic_tier(w["topic_id"]), w["chars"])
        for w in latest.export_latest(conn, town_slug, root / "latest"):
            add("latest", topic_tier(w["topic_id"]), w["chars"])
        school_posts.export_posts(conn, town_slug, root / "posts")
        for f in (root / "posts").glob("post-in-*.md"):
            add("school_posts", "high", len(f.read_text()))
        if towns_dir is not None:
            for name in board_profiles.export(conn, town_slug, towns_dir, root / "boards", None, "both", only_due=True):
                add("boards", "medium", len((root / "boards" / name).read_text()))
    return out, on_mac


def snapshot(conn, town_slug: str, town_name: str, *, towns_dir: Path | None = None, today: date | None = None) -> dict:
    from . import preview, roadmap, topic_passes
    from .. import sweep
    from .summarize import build_meeting_prompt, meetings_needing_summary

    today = today or date.today()
    ranks = topic_ranks(conn, town_slug)
    passes: dict[str, dict] = {}
    top: dict[str, list] = {}

    def has_usage() -> bool:
        return conn.execute("SELECT to_regclass('ai_usage') IS NOT NULL AS ok").fetchone()["ok"]
    usage_ok = has_usage()
    avg = (lambda p: _avg_out(conn, town_slug, p)) if usage_ok else (lambda p: OUT_DEFAULT[p])

    # Cards
    docs = card_docs(conn, town_slug, today=today)
    acc: dict = {}
    o = avg("cards")
    for d in docs:
        _add(acc, d["tier"], d["parts"] if d["tier"] != "skip" else 1, d["in_tokens"], d["parts"] * o)
        if d["tier"] == "skip":
            acc["skip"]["raw_tokens"] = acc["skip"].get("raw_tokens", 0) + d["raw_tokens"]
    passes["cards"] = acc
    top["cards"] = [{k: d[k] for k in ("id", "title", "tier", "score", "why", "parts", "in_tokens")}
                    for d in sorted(docs, key=lambda d: (TIER_RANK[d["tier"]], -d["score"], d["in_tokens"]))
                    if d["tier"] != "skip"][:12]
    top["cards_skip"] = [{k: d[k] for k in ("id", "title", "why", "raw_tokens")}
                         for d in sorted(docs, key=lambda d: -d["raw_tokens"]) if d["tier"] == "skip"][:8]

    # Meeting summaries (any age: older ones are agent catch-up)
    acc = {}
    o = avg("summaries")
    todo = meetings_needing_summary(conn, town_slug, date(2000, 1, 1), today, "")
    for m in todo:
        prompt, _ = build_meeting_prompt(conn, m["id"], town_name, [])
        age = (today - m["meeting_date"]).days
        tier = "high" if age <= 60 and m["priority"] <= 2 else "medium" if age <= 365 else "low"
        _add(acc, tier, 1, tok(len(prompt)) + TASK_OVERHEAD["summaries"], o)
    passes["summaries"] = acc

    # Previews: all upcoming, so all high
    acc = {}
    o = avg("previews")
    for mid in preview.pending(conn, town_slug, today=today):
        built = preview.build_input(conn, town_slug, town_name, mid)
        if built:
            _add(acc, "high", 1, tok(len(built[0])) + TASK_OVERHEAD["previews"], o)
    passes["previews"] = acc

    # Judge
    acc = {}
    o = avg("judge") if usage_ok else OUT_DEFAULT["judge"]
    for t in sweep.judge_tasks(conn, town_slug):
        r = ranks.get(t["topic"]["topic_id"], 999)
        tier = "high" if r <= TOP_TOPICS else "medium" if r <= 40 else "low"
        n = len(t["candidates"])
        # judge usage rows are per batch; per-verdict output when the history is per batch
        per = o if o < 500 else max(OUT_DEFAULT["judge"], o // 25)
        _add(acc, tier, n, tok(len(json.dumps(t, ensure_ascii=False))) + TASK_OVERHEAD["judge"], n * per)
    passes["judge"] = acc

    # Topic pages and roadmaps (sizes from a dry export into a scratch folder)
    gate = dossier_gate(conn, town_slug)
    with tempfile.TemporaryDirectory() as tmp:
        written = {w["topic_id"]: w for w in topic_passes.export_dossiers(conn, town_slug, Path(tmp) / "d", gate=False)}
        rm_written = {w["topic_id"]: w for w in roadmap.export_roadmaps(conn, town_slug, Path(tmp) / "r")}
    acc = {}
    o = avg("dossiers")
    for tid, g in gate.items():
        if tid in written:
            _add(acc, g["tier"] if g["due"] else "low", 1, tok(written[tid]["chars"]) + TASK_OVERHEAD["dossiers"], o)
    passes["dossiers"] = acc
    top["dossiers"] = sorted(({"topic_id": tid, **g, "in_tokens": tok(written[tid]["chars"])}
                              for tid, g in gate.items() if tid in written),
                             key=lambda x: (not x["due"], TIER_RANK[x["tier"]], x["rank"]))[:12]
    acc = {}
    o = avg("roadmaps")
    for tid, w in rm_written.items():
        r = ranks.get(tid, 999)
        _add(acc, "high" if r <= FIVE else "medium" if r <= TOP_TOPICS else "low", 1,
             tok(w["chars"]) + TASK_OVERHEAD["roadmaps"], o)
    passes["roadmaps"] = acc

    # Sorting titles
    n = conn.execute("SELECT count(*)::int AS n FROM doc_catalog WHERE town_slug=%s AND doc_type IS NULL AND gone_since IS NULL",
                     (town_slug,)).fetchone()["n"]
    passes["triage"] = {"medium": {"items": n, "in_tokens": n * 40, "out_tokens": n * OUT_DEFAULT["triage"]}} if n else {}

    more, on_mac = _more_passes(conn, town_slug, ranks, towns_dir, today, avg)
    passes.update(more)

    # What new arrivals cost per week (last 28 days / 4): the running cost once the backlog is clear
    weekly: dict[str, dict] = {}
    # Documents: this year's documents (by catalog year) per week so far this year. Download dates would count the
    # catalog backfill, which is catch-up, not new work.
    weeks = max(4, (today - date(today.year, 1, 1)).days / 7)
    new_docs = [d for d in card_docs(conn, town_slug, today=today, only_pending=False, year=today.year) if d["tier"] != "skip"]
    weekly["cards"] = {"items": round(sum(d["parts"] for d in new_docs) / weeks),
                       "in_tokens": round(sum(d["in_tokens"] for d in new_docs) / weeks),
                       "out_tokens": round(sum(d["parts"] for d in new_docs) * avg("cards") / weeks)}
    meets = conn.execute(
        """SELECT count(*)::int AS n FROM meetings m WHERE m.town_slug=%s AND m.status='held' AND m.meeting_date >= %s
             AND EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id=m.id AND d.kind IN ('transcript','minutes'))""",
        (town_slug, today - timedelta(days=28))).fetchone()["n"]
    sin = _avg_in(conn, town_slug, "summaries", 25_000)
    weekly["summaries"] = {"items": round(meets / 4), "in_tokens": round(meets * sin / 4),
                           "out_tokens": round(meets * avg("summaries") / 4)}
    pv = conn.execute(
        """SELECT count(*)::int AS n FROM meetings m WHERE m.town_slug=%s AND m.meeting_date BETWEEN %s AND %s
             AND EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id=m.id AND d.kind='agenda')""",
        (town_slug, today - timedelta(days=28), today)).fetchone()["n"]
    weekly["previews"] = {"items": round(pv / 4), "in_tokens": round(pv * _avg_in(conn, town_slug, "previews", 20_000) / 4),
                          "out_tokens": round(pv * avg("previews") / 4)}
    # Passages to judge from this year's documents and the last 4 weeks' meetings
    cands = conn.execute(
        """SELECT count(*) FILTER (WHERE m.meeting_date >= %s)::float / 4
                  + count(*) FILTER (WHERE m.id IS NULL AND c.year = %s)::float / %s AS n
             FROM topic_candidates k JOIN documents d ON d.id=k.document_id LEFT JOIN meetings m ON m.id=d.meeting_id
             LEFT JOIN doc_catalog c ON c.document_id=d.id WHERE k.town_slug=%s""",
        (today - timedelta(days=28), today.year, weeks, town_slug)).fetchone()["n"] or 0
    weekly["judge"] = {"items": round(cands), "in_tokens": round(cands * 900),
                       "out_tokens": round(cands * OUT_DEFAULT["judge"])}
    # Topics with real-world activity (evidence dated in the last 4 weeks), not evidence imported in a catch-up
    moved = conn.execute(
        """SELECT count(DISTINCT topic_id)::int AS n FROM topic_mentions WHERE town_slug=%s AND status='accepted'
             AND event_date >= %s""", (town_slug, today - timedelta(days=28))).fetchone()["n"]
    din = _avg_in(conn, town_slug, "dossiers", 12_000)
    # with the gate, roughly half the topics that move in a month need a rewrite in it
    weekly["dossiers"] = {"items": round(moved / 8), "in_tokens": round(moved * din / 8),
                          "out_tokens": round(moved * avg("dossiers") / 8)}
    weekly["roadmaps"] = {"items": round(moved / 16), "in_tokens": round(moved * 4000 / 16),
                          "out_tokens": round(moved * avg("roadmaps") / 16)}

    spent = []
    if usage_ok:
        spent = [dict(r) for r in conn.execute(
            """SELECT pass, source, count(*)::int AS items, coalesce(sum(input_tokens),0)::bigint AS in_tokens,
                      coalesce(sum(output_tokens),0)::bigint AS out_tokens, bool_or(estimated) AS estimated
                 FROM ai_usage WHERE town_slug=%s AND created_at > now() - interval '30 days'
                GROUP BY 1, 2 ORDER BY 1, 2""", (town_slug,)).fetchall()]
        for s in spent:
            s["in_tokens"], s["out_tokens"] = int(s["in_tokens"]), int(s["out_tokens"])

    snap = {"computed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "passes": [{"id": p, "label": LABEL[p], "model": MODEL[p], "tiers": passes.get(p, {}),
                        "weekly": weekly.get(p), **({"on_mac": on_mac} if p == "discussion" else {})} for p in LABEL],
            "top": top, "spent_30d": spent, "chars_per_token": CHARS_PER_TOKEN}
    conn.execute(
        """INSERT INTO app_settings (town_slug, key, value) VALUES (%s, 'ai_budget', %s)
           ON CONFLICT (town_slug, key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()""", (town_slug, Jsonb(snap)))
    conn.commit()
    return snap


def _avg_in(conn, town_slug: str, pass_: str, default: int) -> int:
    try:
        r = conn.execute(
            """SELECT avg(input_tokens)::int AS a, count(*)::int AS n FROM ai_usage WHERE town_slug=%s AND pass=%s
                 AND input_tokens IS NOT NULL AND created_at > now() - interval '60 days'""", (town_slug, pass_)).fetchone()
        return r["a"] if r and r["n"] >= 5 else default
    except Exception:  # noqa: BLE001
        conn.rollback()
        return default


def report(snap: dict) -> str:
    """Plain-text table for the CLI."""
    lines = [f"AI work budget ({snap['computed_at']}), tokens in / out, est. at {snap['chars_per_token']} chars per token"]
    for p in snap["passes"]:
        cells = []
        for t in TIERS:
            b = p["tiers"].get(t)
            if b:
                cells.append(f"{t} {b['items']:,} · {b['in_tokens'] / 1e3:,.0f}K / {b['out_tokens'] / 1e3:,.0f}K")
        w = p.get("weekly")
        lines.append(f"- {p['label']} [{p['model']}]: " + ("; ".join(cells) or "nothing waiting")
                     + (f"  | per week ~{w['items']} items, {w['in_tokens'] / 1e3:,.0f}K / {w['out_tokens'] / 1e3:,.0f}K" if w else ""))
    return "\n".join(lines)
