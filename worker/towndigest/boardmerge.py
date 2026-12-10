"""Fold duplicate board records together.

The Agenda Center files school meetings under its own headings, so the same meeting can exist on two boards: one
with the agenda (Agenda Center) and one with minutes, packet and video (district Drive, YouTube). `merge_school_meetings`
re-files each meeting of the source boards by the town's `title_board_rules` (and the board aliases) and, when the target
board already has a meeting on that date, moves everything onto it and drops the empty duplicate.
"""
from __future__ import annotations

from . import db
from .boards import board_from_title_rules, resolve_board, slugify


def _merge_into(conn, src: dict, dst: dict) -> None:
    """Move everything hanging off meeting `src` onto meeting `dst`, then delete `src`."""
    conn.execute("UPDATE documents SET meeting_id=%s WHERE meeting_id=%s", (dst["id"], src["id"]))
    # one summary per meeting: keep the destination's, else adopt the source's
    conn.execute("""UPDATE meeting_summaries SET meeting_id=%s WHERE meeting_id=%s
                    AND NOT EXISTS (SELECT 1 FROM meeting_summaries WHERE meeting_id=%s)""",
                 (dst["id"], src["id"], dst["id"]))
    conn.execute("UPDATE topic_events SET meeting_id=%s WHERE meeting_id=%s", (dst["id"], src["id"]))
    conn.execute("UPDATE topic_mentions SET meeting_id=%s WHERE meeting_id=%s", (dst["id"], src["id"]))
    conn.execute(
        """UPDATE meetings SET
             title = COALESCE(NULLIF(%s,''), title),
             flags = (SELECT coalesce(array_agg(DISTINCT f), '{}') FROM unnest(flags || %s::text[]) f),
             video_urls = (SELECT coalesce(array_agg(DISTINCT v), '{}') FROM unnest(video_urls || %s::text[]) v),
             source_refs = source_refs || %s::jsonb, updated_at = now()
           WHERE id=%s""",
        (src["title"], src["flags"], src["video_urls"], db.dumps(src["source_refs"]), dst["id"]))
    conn.execute("DELETE FROM meetings WHERE id=%s", (src["id"],))


def merge_school_meetings(conn, town, source_id: str, from_slugs: list[str], *, dry_run: bool = False) -> dict:
    """Re-file meetings on `from_slugs` boards using `source_id`'s title_board_rules. Returns counts."""
    rules = town.source(source_id).options.get("title_board_rules")
    rows = conn.execute("SELECT id, slug, name, aliases FROM boards WHERE town_slug=%s", (town.slug,)).fetchall()
    ids = {r["slug"]: r["id"] for r in rows if r["slug"] in from_slugs}
    index: dict[str, int] = {}      # targets only: the duplicates' own names must not resolve to themselves
    for r in rows:
        if r["id"] in ids.values():
            continue
        for n in [r["slug"], r["name"], *r["aliases"]]:
            index[slugify(n)] = r["id"]
    counts = {"moved": 0, "merged": 0, "unchanged": 0}
    detail: list[str] = []
    for slug, bid in ids.items():
        cat = conn.execute("SELECT name, category FROM boards WHERE id=%s", (bid,)).fetchone()
        for m in conn.execute("SELECT * FROM meetings WHERE board_id=%s ORDER BY meeting_date", (bid,)).fetchall():
            heading = cat["category"] or cat["name"]
            target = (board_from_title_rules(rules, heading, m["title"], index)
                      or resolve_board(index, heading))
            if not target or target == bid:
                counts["unchanged"] += 1
                continue
            dst = conn.execute("SELECT * FROM meetings WHERE board_id=%s AND meeting_date=%s",
                               (target, m["meeting_date"])).fetchone()
            tslug = conn.execute("SELECT slug FROM boards WHERE id=%s", (target,)).fetchone()["slug"]
            detail.append(f"{m['meeting_date']} {slug} -> {tslug} ({'merge' if dst else 'move'})")
            if dry_run:
                counts["merged" if dst else "moved"] += 1
                continue
            if dst:
                _merge_into(conn, m, dst)
                counts["merged"] += 1
            else:
                conn.execute("UPDATE meetings SET board_id=%s, updated_at=now() WHERE id=%s", (target, m["id"]))
                counts["moved"] += 1
    if not dry_run:
        for slug, bid in ids.items():      # drop a duplicate board once nothing points at it
            left = conn.execute("""SELECT (SELECT count(*) FROM meetings WHERE board_id=%(b)s)
                   + (SELECT count(*) FROM vacancies WHERE board_id=%(b)s)
                   + (SELECT count(*) FROM board_members WHERE board_id=%(b)s)
                   + (SELECT count(*) FROM roster_entries WHERE board_id=%(b)s) AS n""", {"b": bid}).fetchone()["n"]
            if left == 0:
                conn.execute("DELETE FROM boards WHERE id=%s", (bid,))
                detail.append(f"removed empty board {slug}")
    return {**counts, "detail": detail}
