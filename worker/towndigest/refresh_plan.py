"""The master refresh plan: which hand-kept pages are due for another look, and why (docs/refresh-plan-design.md).

towns/<slug>/refresh.yaml lists every page or list a person or Claude Code keeps by hand. An entry is due when it is older than it
should get (`every`), when a yearly event should be on record by now (`expect`), or when the record itself says something newer
(`watch`: meeting items, document titles, new topics). No AI. The nightly `freshness` step stores the result in `app_settings`
(`refresh_plan`) for Admin -> Refresh plan and sends one alert when something becomes due.

    towndigest refresh-plan --town X [--json] | --check | --done ID [--on DATE]
"""
from __future__ import annotations

import logging
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import yaml
from psycopg.types.json import Jsonb

log = logging.getLogger(__name__)

REST_DAYS = 14        # after a check, how long before new items in the record can make it due again
SOON_DAYS = 30        # an expected date this close is shown as coming up
EFFORT = ("small", "medium", "large")
KEYS = {"id", "title", "pages", "files", "checked", "every", "expect", "watch", "rest", "effort", "steps", "never"}
AS_OF = re.compile(r"^as_of:\s*['\"]?(\d{4}-\d\d-\d\d)", re.M)


def path(towns_dir: Path, slug: str) -> Path:
    return Path(towns_dir) / slug / "refresh.yaml"


def load(towns_dir: Path, slug: str) -> list[dict[str, Any]]:
    p = path(towns_dir, slug)
    return (yaml.safe_load(p.read_text()) or {}).get("entries") or [] if p.exists() else []


def check(entries: list[dict[str, Any]]) -> list[str]:
    errs, ids = [], [e.get("id") for e in entries]
    errs += [f"{i} is listed twice" for i in sorted({i for i in ids if ids.count(i) > 1}, key=str)]
    for e in entries:
        w = e.get("id") or "(no id)"
        errs += [f"{w}: unknown field {k}" for k in sorted(set(e) - KEYS)]
        errs += [f"{w}: needs {k}" for k in ("id", "title", "files", "checked") if not e.get(k)]
        if not isinstance(e.get("checked"), date):
            errs.append(f"{w}: checked must be a date (YYYY-MM-DD)")
        if e.get("never"):
            continue
        errs += [f"{w}: needs {k}" for k in ("every", "steps") if not e.get(k)]
        if e.get("effort") not in EFFORT:
            errs.append(f"{w}: effort must be one of {', '.join(EFFORT)}")
        for x in e.get("expect") or []:
            try:
                _on(2027, x["by"])
            except (KeyError, ValueError):
                errs.append(f"{w}: expect needs by: \"MM-DD\"")
            if not x.get("what"):
                errs.append(f"{w}: expect needs what")
        for x in e.get("watch") or []:
            if len({"items", "documents", "topics"} & set(x)) != 1:
                errs.append(f"{w}: each watch has one of items, documents, topics")
            for k in ("items", "documents"):
                try:
                    re.compile(x.get(k) or "")
                except re.error as err:
                    errs.append(f"{w}: {k} pattern: {err}")
    return errs


def unclaimed(entries: list[dict[str, Any]], repo: Path, slug: str) -> list[str]:
    """Hand-kept files no entry lists: a new feature that didn't join the plan."""
    have = {p for e in entries for g in e["files"] for p in repo.glob(g)}
    every = [*(repo / "towns" / slug).rglob("*.yaml"), *(p for p in (repo / "web" / "content").rglob("*") if p.is_file() and not p.name.startswith("."))]
    return sorted(str(p.relative_to(repo)) for p in every if p not in have)


def _on(year: int, mmdd: str) -> date:
    m, d = (int(x) for x in mmdd.split("-"))
    return date(year, m, d)


def _add_months(d: date, n: int) -> date:
    y, m = divmod(d.year * 12 + d.month - 1 + n, 12)
    return date(y, m + 1, min(d.day, 28))


def checked_on(e: dict[str, Any], repo: Path) -> date:
    """The later of the entry's own date and the `as_of` its yaml carries (a file edited by its own process counts)."""
    dates = [e["checked"]]
    for f in e["files"]:
        if f.startswith("towns/") and f.endswith(".yaml") and "*" not in f and (repo / f).exists():
            m = AS_OF.search((repo / f).read_text())
            if m:
                dates.append(date.fromisoformat(m.group(1)))
    return max(dates)


def _found(conn: Any, slug: str, w: dict[str, Any], since: date) -> tuple[str, list[dict[str, Any]]]:
    """What a `watch` finds after `since`: the word for it, and one row per hit (`id`, `label`, `href`, `d`)."""
    if "items" in w:
        rows = conn.execute(
            """SELECT m.id, m.meeting_date AS d, b.name AS board, x.it->>'title' AS title, x.i - 1 AS i
                 FROM meeting_summaries s JOIN meetings m ON m.id=s.meeting_id JOIN boards b ON b.id=m.board_id,
                      jsonb_array_elements(s.summary->'items') WITH ORDINALITY x(it, i)
                WHERE m.town_slug=%s AND m.meeting_date > %s AND (%s::text[] IS NULL OR b.slug = ANY(%s))
                  AND NOT COALESCE((x.it->>'editor_removed')::boolean, false)
                  AND concat_ws(' ', x.it->>'title', x.it->>'summary') ~* %s
                ORDER BY m.meeting_date DESC, x.i""", (slug, since, w.get("boards"), w.get("boards"), w["items"])).fetchall()
        return "meeting", [{"id": r["id"], "d": r["d"], "label": f"{r['board']}, {r['d']:%b} {r['d'].day}: {r['title']}",
                            "href": f"/meetings/{r['id']}?item={r['i']}#item-{r['i']}"} for r in rows]
    if "documents" in w:
        rows = conn.execute(
            """SELECT d.id, d.title, COALESCE(d.published_at, c.modified_on, d.fetched_at)::date AS d
                 FROM documents d LEFT JOIN doc_catalog c ON c.document_id=d.id
                WHERE d.town_slug=%s AND d.title ~* %s AND d.kind NOT IN ('news', 'school_post', 'transcript', 'agenda')
                  AND COALESCE(d.published_at, c.modified_on, d.fetched_at)::date > %s""", (slug, w["documents"], since)).fetchall()
        # An old report collected late is not news: its title names an old year.
        rows = [r for r in rows if max((int(y) for y in re.findall(r"20\d\d", r["title"])), default=since.year) >= since.year - 1]
        word, href = "new document", "/documents/{}"
    else:
        rows = conn.execute("""SELECT topic_id AS id, title, created_at::date AS d FROM topics WHERE town_slug=%s AND area_id=%s
                                  AND created_at::date > %s AND NOT hidden""", (slug, w["topics"], since)).fetchall()
        word, href = "new topic", "/topics/{}"
    return word, [{"id": r["id"], "d": r["d"], "label": r["title"], "href": href.format(r["id"])} for r in rows]


def status(conn: Any, slug: str, entries: list[dict[str, Any]], repo: Path, *, today: date) -> list[dict[str, Any]]:
    """One row per entry: due, soon or ok, the reasons, and the next date it is expected to need a look. Most pressing first."""
    out = []
    for e in entries:
        if e.get("never"):
            continue
        last, why, links = checked_on(e, repo), [], []
        nexts: list[tuple[date, str]] = [(_add_months(last, e["every"]), f"{e['every']} months after the last check")]
        if nexts[0][0] <= today:
            why.append(f"Not checked for {e['every']} months")
        for x in e.get("expect") or []:
            past = max(d for d in (_on(today.year, x["by"]), _on(today.year - 1, x["by"])) if d <= today)
            if past > last:
                why.append(f"Expected by {past:%B} {past.day}: {x['what']}")
            nexts.append((_on(past.year + 1, x["by"]), x["what"]))
        if (today - last).days >= e.get("rest", REST_DAYS):
            hits: dict[str, set] = {}
            for w in e.get("watch") or []:
                word, rows = _found(conn, slug, w, last)
                hits.setdefault(word, set()).update(r["id"] for r in rows)
                links += rows
            why += [f"{len(ids)} {word}{'s' if len(ids) != 1 else ''} since the last check" for word, ids in hits.items() if ids]
        when, what = min((n for n in nexts if n[0] > today), default=(None, None))
        state = "due" if why else "soon" if when and when - today <= timedelta(days=SOON_DAYS) else "ok"
        out.append({"id": e["id"], "title": e["title"], "pages": e.get("pages") or [], "files": e["files"], "checked": last.isoformat(),
                    "state": state, "why": why, "links": [{"label": x["label"], "href": x["href"]} for x in sorted(links, key=lambda x: x["d"], reverse=True)[:4]], "next": when.isoformat() if when else None, "next_what": what,
                    "effort": e["effort"], "steps": e["steps"]})
    order = {"due": 0, "soon": 1, "ok": 2}
    return sorted(out, key=lambda r: (order[r["state"]], r["checked"] if r["state"] == "due" else r["next"] or ""))


def snapshot(conn: Any, slug: str, towns_dir: Path, *, today: date | None = None) -> list[dict[str, Any]]:
    """Work it out and store it for the admin page."""
    rows = status(conn, slug, load(towns_dir, slug), Path(towns_dir).resolve().parent, today=today or date.today())
    _store(conn, slug, "refresh_plan", {"at": datetime.now(timezone.utc).isoformat(), "entries": rows})
    return rows


def alert(settings: Any, town: Any, conn: Any, rows: list[dict[str, Any]]) -> bool:
    """One message when an entry becomes due; none while the same ones wait, or when some are done."""
    from . import notify

    due = {r["id"]: r for r in rows if r["state"] == "due"}
    prev = conn.execute("SELECT value FROM app_settings WHERE town_slug=%s AND key='refresh_plan_alert'", (town.slug,)).fetchone()
    new = [i for i in due if i not in ((prev and prev["value"].get("ids")) or [])]
    _store(conn, town.slug, "refresh_plan_alert", {"ids": sorted(due)})
    if not new:
        return False
    notify.send(settings, settings.ntfy_topic_logs, "\n".join(f"- {due[i]['title']}: {'; '.join(due[i]['why'])}" for i in new)
                + "\n\nAdmin → Refresh plan has the prompt for each.",
                title=f"{town.name}: {len(new)} hand-kept page{'s' if len(new) != 1 else ''} due for a refresh", tags=["calendar"])
    return True


def _store(conn: Any, slug: str, key: str, value: dict[str, Any]) -> None:
    conn.execute("""INSERT INTO app_settings (town_slug, key, value) VALUES (%s, %s, %s)
                    ON CONFLICT (town_slug, key) DO UPDATE SET value=EXCLUDED.value""", (slug, key, Jsonb(value)))
    conn.commit()


def done(text: str, entry_id: str, on: date) -> str:
    """refresh.yaml with one entry's `checked` date moved; everything else, comments included, stays as it is."""
    out, n = re.subn(rf"(^  - id: {re.escape(entry_id)}\n(?:(?!  - id: ).*\n)*?    checked: )\S+", rf"\g<1>{on.isoformat()}", text, count=1, flags=re.M)
    if not n:
        raise ValueError(f"no entry '{entry_id}' in the refresh plan")
    return out


def report(rows: list[dict[str, Any]]) -> str:
    lines = []
    for r in rows:
        lines.append(f"{r['state']:4} {r['id']:17} checked {r['checked']}  {r['effort']:6} "
                     + ("; ".join(r["why"]) if r["why"] else f"next {r['next']}: {r['next_what']}"))
        lines += [f"       {x['label']}  {x['href']}" for x in r["links"]]
    return "\n".join(lines)
