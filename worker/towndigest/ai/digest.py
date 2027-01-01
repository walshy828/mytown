"""Weekly digest: roll up the week's meeting summaries, upcoming meetings, vacancies and news into a
WeeklyDigest, update the running topic pages, render Markdown, and push a short ntfy message."""
from __future__ import annotations

import json
import logging
from datetime import date, timedelta

from psycopg.types.json import Jsonb

from .. import notify
from ..config import Settings, Town
from .prompts import DIGEST_SYSTEM
from .providers import Provider
from .schemas import WeeklyDigest

log = logging.getLogger(__name__)


def week_label(d: date) -> str:
    y, w, _ = d.isocalendar()
    return f"{y}-W{w:02d}"


def week_range(end: date) -> tuple[date, date]:
    return end - timedelta(days=6), end


def gather(conn, town_slug: str, start: date, end: date) -> dict:
    summaries = conn.execute(
        """SELECT m.id AS meeting_id, to_char(m.meeting_date,'YYYY-MM-DD') AS date, b.name AS board, b.priority,
                  s.summary
             FROM meeting_summaries s JOIN meetings m ON m.id=s.meeting_id JOIN boards b ON b.id=m.board_id
            WHERE m.town_slug=%s AND (m.meeting_date BETWEEN %s AND %s
                  OR (s.created_at::date BETWEEN %s AND %s AND m.meeting_date >= %s::date - 45))
            ORDER BY b.priority, m.meeting_date""",
        (town_slug, start, end, start, end, start),
    ).fetchall()
    upcoming = conn.execute(
        """SELECT m.id AS meeting_id, to_char(m.meeting_date,'YYYY-MM-DD') AS date, b.name AS board, m.status,
                  left((SELECT d.body FROM documents d WHERE d.meeting_id=m.id AND d.kind='agenda' LIMIT 1), 1500) AS agenda
             FROM meetings m JOIN boards b ON b.id=m.board_id
            WHERE m.town_slug=%s AND m.meeting_date > %s AND m.meeting_date <= %s::date + 21
            ORDER BY m.meeting_date, b.priority""",
        (town_slug, end, end),
    ).fetchall()
    unread = conn.execute(
        """SELECT to_char(m.meeting_date,'YYYY-MM-DD') AS date, b.name AS board FROM meetings m
             JOIN boards b ON b.id=m.board_id LEFT JOIN meeting_summaries s ON s.meeting_id=m.id
            WHERE m.town_slug=%s AND m.status='held' AND m.meeting_date BETWEEN %s AND %s AND s.meeting_id IS NULL
            ORDER BY m.meeting_date""",
        (town_slug, start, end),
    ).fetchall()
    no_captions = conn.execute(
        """SELECT value->>'title' AS title FROM source_state
            WHERE town_slug=%s AND value->>'status'='no_captions' AND (value->>'meeting_date')::date BETWEEN %s AND %s""",
        (town_slug, start, end),
    ).fetchall()
    vac = conn.execute(
        """SELECT total_open, to_char(as_of,'YYYY-MM-DD') AS as_of, captured_at::date >= %s AS changed_this_week,
                  (SELECT json_agg(json_build_object('board', board_name, 'open', open_seats) ORDER BY open_seats DESC)
                     FROM vacancies v WHERE v.snapshot_id=s.id) AS boards
             FROM vacancy_snapshots s WHERE town_slug=%s ORDER BY captured_at DESC LIMIT 1""",
        (start, town_slug),
    ).fetchone()
    news = conn.execute(
        """SELECT title, to_char(published_at,'YYYY-MM-DD') AS date, left(body, 600) AS excerpt FROM documents
            WHERE town_slug=%s AND kind='news' AND published_at::date BETWEEN %s AND %s ORDER BY published_at""",
        (town_slug, start, end),
    ).fetchall()
    topics = conn.execute(
        "SELECT topic_id, title, status, data FROM topics WHERE town_slug=%s AND status<>'closed' AND NOT hidden ORDER BY updated_at DESC LIMIT 60",
        (town_slug,),
    ).fetchall()
    return {"summaries": summaries, "upcoming": upcoming, "unread": unread, "no_captions": no_captions,
            "vacancies": vac, "news": news, "topics": topics}


def build_digest_prompt(town: Town, start: date, end: date, g: dict) -> str:
    def j(x):
        return json.dumps(x, default=str, ensure_ascii=False)

    topic_lines = [f"- {t['topic_id']}: {t['title']} [{t['status']}] — {(t['data'] or {}).get('what_it_is', '')}"
                   f" | key numbers: {j((t['data'] or {}).get('key_numbers', []))}"
                   f" | next deadline: {j((t['data'] or {}).get('next_deadline'))}" for t in g["topics"]]
    return "\n\n".join([
        f"TOWN: {town.name}, {town.state}",
        f"WEEK: {start:%A %B %-d} – {end:%A %B %-d, %Y}",
        "KNOWN TOPICS:\n" + ("\n".join(topic_lines) or "none yet"),
        "THIS WEEK'S MEETING SUMMARIES (priority 1 = most important board):\n" + "\n".join(
            j({"meeting_id": s["meeting_id"], "date": s["date"], "board": s["board"], "priority": s["priority"],
               **s["summary"]}) for s in g["summaries"]) if g["summaries"] else "THIS WEEK'S MEETING SUMMARIES: none",
        "UPCOMING MEETINGS (next 3 weeks):\n" + ("\n".join(
            j({k: u[k] for k in ("meeting_id", "date", "board", "status", "agenda")}) for u in g["upcoming"]) or "none posted"),
        "COMMITTEE VACANCIES: " + j(g["vacancies"]),
        "LOCAL NEWS THIS WEEK (headline + excerpt, from a local blog):\n" + ("\n".join(j(n) for n in g["news"]) or "none"),
    ])


def run_digest(conn, settings: Settings, town: Town, provider: Provider, *, end: date, notify_push: bool = True) -> dict:
    start, end = week_range(end)
    week = week_label(end)
    g = gather(conn, town.slug, start, end)
    if not g["summaries"]:
        log.info("%s %s: no meeting summaries this week; digest skipped", town.slug, week)
        return {"week": week, "skipped": "no meeting summaries in range"}
    res = provider.generate(DIGEST_SYSTEM, build_digest_prompt(town, start, end, g), WeeklyDigest, max_output_tokens=16000)
    store_digest(conn, settings, town, res.data, week=week, start=start, end=end, gather_result=g,
                 source="api", provider=res.provider, model=res.model, usage=res.usage, notify_push=notify_push)
    from .usage import record
    record(conn, town.slug, "digest", week, source="api", model=res.model, usage=res.usage)
    conn.commit()
    return {"week": week, "headlines": res.data.headlines, "usage": res.usage,
            "topics_updated": [t.topic_id for t in res.data.topic_updates]}


def store_digest(conn, settings: Settings, town: Town, digest: WeeklyDigest, *, week: str, start: date, end: date,
                 gather_result: dict | None, source: str, provider: str, model: str | None, usage: dict | None = None,
                 notify_push: bool = True) -> None:
    g = gather_result or gather(conn, town.slug, start, end)
    coverage = {
        "read": [f"{s['board']} {s['date']}" for s in g["summaries"]],
        "not_read": [f"{u['board']} {u['date']}" for u in g["unread"]],
        "no_captions": [n["title"] for n in g["no_captions"]],
    }
    full = {**digest.model_dump(mode="json"), "town": town.slug, "week": week,
            "range": {"start": start.isoformat(), "end": end.isoformat()}, "coverage": coverage}
    md = render_markdown(town, full)
    conn.execute(
        """INSERT INTO digests (town_slug, week, range_start, range_end, source, provider, model, digest, markdown, usage)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (town_slug, week) DO UPDATE SET range_start=EXCLUDED.range_start, range_end=EXCLUDED.range_end,
             source=EXCLUDED.source, provider=EXCLUDED.provider, model=EXCLUDED.model, digest=EXCLUDED.digest,
             markdown=EXCLUDED.markdown, usage=EXCLUDED.usage, created_at=now()""",
        (town.slug, week, start, end, source, provider, model, Jsonb(full), md, Jsonb(usage or {})),
    )
    apply_topic_updates(conn, town.slug, week, digest)
    out = settings.data_dir / town.slug / "digest" / "weekly"
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{week}.json").write_text(json.dumps(full, indent=2, ensure_ascii=False))
    (out / f"{week}.md").write_text(md)
    conn.commit()
    if notify_push and push_digest(settings, town, full):
        conn.execute("UPDATE digests SET notified_at=now() WHERE town_slug=%s AND week=%s", (town.slug, week))
        conn.commit()


def apply_topic_updates(conn, town_slug: str, week: str, digest: WeeklyDigest) -> None:
    from ..topics import alias_map, resolve

    aliases = alias_map(conn, town_slug)
    known = {r["topic_id"] for r in conn.execute("SELECT topic_id FROM topics WHERE town_slug=%s", (town_slug,))}
    for t in digest.topic_updates:
        t.topic_id = resolve(aliases, t.topic_id)   # a merged id updates the topic it was merged into
        if t.topic_id not in known:   # the digest never makes a topic: an editor does (docs/topic-promotion-design.md)
            log.info("digest %s: %s is not a topic yet, left out of the topic updates", week, t.topic_id)
            continue
        data = t.model_dump(mode="json", exclude={"topic_id", "title", "status", "timeline"})
        first = min((e.date for e in t.timeline), default=None)
        conn.execute(
            """UPDATE topics SET title=%s, status=CASE WHEN status='closed' OR %s='closed' THEN status ELSE %s END, data=data || %s, first_seen=LEAST(first_seen, %s), updated_at=now()
                WHERE town_slug=%s AND topic_id=%s""", (t.title, t.status, t.status, Jsonb(data), first, town_slug, t.topic_id))
        for e in t.timeline:
            mid = e.meeting_id
            if mid is not None and not conn.execute("SELECT 1 FROM meetings WHERE id=%s", (mid,)).fetchone():
                mid = None   # model referenced an id that isn't a real meeting
            conn.execute(
                """INSERT INTO topic_events (town_slug, topic_id, event_date, body, entry, meeting_id, week)
                   VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
                (town_slug, t.topic_id, e.date, e.body, e.entry, mid, week),
            )


def render_markdown(town: Town, d: dict) -> str:
    L = [f"# {town.branding.site_title}: week of {d['range']['start']} – {d['range']['end']}", ""]
    L += [f"{i}. **{h}**" for i, h in enumerate(d["headlines"], 1)] + ["", d["basics"], ""]
    names = {"must_know": "Must know", "money": "Money", "attention": "Getting attention", "nice": "Good to know"}
    for sec, title in names.items():
        items = [i for i in d["items"] if i["section"] == sec]
        if not items:
            continue
        L += [f"## {title}", ""]
        for i in items:
            where = " · ".join(x for x in (i.get("board"), i.get("meeting_date")) if x)
            L.append(f"- **{i['title']}** — {i['summary']}" + (f" _({where})_" if where else ""))
            dec = i["decision"]
            if dec["status"] != "none" and (dec.get("next_step") or dec.get("decide_by")):
                L.append(f"  - Next: {dec.get('next_step') or ''} {('by ' + dec['decide_by']) if dec.get('decide_by') else ''}".rstrip())
        L.append("")
    if d["coming_up"]:
        L += ["## Coming up", ""] + [f"- **{c['date']}** {c['body']}: {c['what']}" for c in d["coming_up"]] + [""]
    if d["risks"]:
        L += ["## Risks", ""] + [f"- {r}" for r in d["risks"]] + [""]
    if d["opportunities"]:
        L += ["## Opportunities", ""] + [f"- {o}" for o in d["opportunities"]] + [""]
    if d.get("volunteer"):
        L += ["## Get involved", "", d["volunteer"], ""]
    cov = d["coverage"]
    L += ["## What this is based on", "", f"Read: {', '.join(cov['read']) or 'nothing'}."]
    if cov["not_read"]:
        L.append(f"Not summarized yet: {', '.join(cov['not_read'])}.")
    if cov["no_captions"]:
        L.append(f"No captions available: {', '.join(cov['no_captions'])}.")
    L += ["", f"_{town.branding.disclaimer}_", ""]
    return "\n".join(L)


def push_digest(settings: Settings, town: Town, d: dict) -> bool:
    next_up = next((c for c in d["coming_up"] if c.get("date")), None)
    msg = "\n".join(f"• {h}" for h in d["headlines"][:3])
    if next_up:
        msg += f"\nNext: {next_up['date']} {next_up['body']}: {next_up['what']}"
    return notify.send(settings, settings.ntfy_topic_digest, msg[:400],
                       title=f"{town.name} this week", tags=["classical_building"],
                       click=(settings.web_url.rstrip("/") + "/") if settings.web_url else None)
