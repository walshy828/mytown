"""List every file in a CivicPlus Document Center and Archive Center into doc_catalog, from titles alone.

Document Center: GET /DocumentCenter/View/<id> answers 301 with the file's title in the Location
(/DocumentCenter/View/6039/FY27-Select-Board-Goalspdf), or 404 when the ID was deleted. IDs are numbered in order.
Each run:
  1. new files: walk up from the highest ID seen until `new_gap` IDs in a row are missing;
  2. backfill: walk down from the first ID seen, `backfill_per_run` IDs a run, until `min_id` (default 1);
  3. recheck: re-ask `recheck_per_run` of the longest-unchecked live IDs, to notice deletions and renames.
Archive Center: the list picker on /Archive.aspx gives the lists; each list page gives (ADID, title).

Nothing is downloaded. Rules triage the titles on insert (catalog.triage_title); the rest wait for a model.

Options (towns/<slug>.yaml):
  base_url, highest_known_id (where to start the first time), new_gap (30), backfill_per_run (300),
  recheck_per_run (50), archive (true), min_id (1: lowest ID to backfill to; lower it later to go further back)
"""
from __future__ import annotations

from .. import catalog, db
from ..config import Source
from ..http import FetchError
from ..runctx import RunContext


class CivicPlusDocumentsAdapter:
    type = "civicplus_documents"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        base = o.get("base_url", "https://southboroughma.gov").rstrip("/")
        slug = ctx.town.slug
        conn = ctx.conn
        stats = {"new": 0, "renamed": 0, "seen": 0, "gone": 0, "missing": 0}

        def check(item_id: int) -> str:
            url = f"{base}/DocumentCenter/View/{item_id}"
            status, loc = ctx.http.peek(url)
            hit = catalog.parse_view_location(loc) if status in (301, 302) else None
            if hit and hit[0] == item_id:
                title, ext = catalog.clean_title(hit[1])
                r = catalog.upsert_entry(conn, slug, source="documentcenter", item_id=item_id,
                                         url=f"{base}/DocumentCenter/View/{item_id}/{hit[1]}", slug=hit[1],
                                         title=title, ext=ext)
                if r != "seen":
                    ctx.item(source_id=source.id, kind="catalog", status=r, title=title, url=url)
            elif status == 404:
                r = "gone" if catalog.mark_gone(conn, slug, "documentcenter", item_id) else "missing"
            else:
                raise FetchError(f"unexpected answer {status} {loc!r}")
            stats[r] += 1
            return r

        top = conn.execute("SELECT max(item_id) m, min(item_id) lo FROM doc_catalog WHERE town_slug=%s AND source='documentcenter'",
                           (slug,)).fetchone()
        highest = max(top["m"] or 0, int(o.get("highest_known_id", 0)))
        try:
            # 1. new files above the highest ID seen
            gap, i = 0, highest + 1
            while gap < int(o.get("new_gap", 30)):
                gap = gap + 1 if check(i) in ("missing", "gone") else 0
                i += 1
            conn.commit()

            # 2. backfill downward
            nxt = db.get_state(conn, slug, source.id, "backfill_next")
            if nxt is None:
                nxt = highest
            floor = max(1, int(o.get("min_id", 1)))
            for _ in range(int(o.get("backfill_per_run", 300))):
                if nxt < floor:
                    break
                check(nxt)
                nxt -= 1
                if nxt % 25 == 0:
                    db.set_state(conn, slug, source.id, "backfill_next", nxt)
                    conn.commit()
            db.set_state(conn, slug, source.id, "backfill_next", nxt)
            conn.commit()

            # 3. recheck the longest-unchecked live IDs
            for r in conn.execute(
                    """SELECT item_id FROM doc_catalog WHERE town_slug=%s AND source='documentcenter' AND status='live'
                        AND last_checked < now() - interval '7 days' ORDER BY last_checked LIMIT %s""",
                    (slug, int(o.get("recheck_per_run", 50)))).fetchall():
                check(r["item_id"])
            conn.commit()
        except FetchError:
            conn.commit()   # keep what was listed before the site stopped answering
            raise           # the runner reports it, and pauses the source if the site is refusing connections

        if o.get("archive", True):
            self._archive(ctx, source, base, stats)
        conn.commit()
        db.set_state(conn, slug, source.id, "last_stats", stats)
        conn.commit()

    def _archive(self, ctx: RunContext, source: Source, base: str, stats: dict) -> None:
        try:
            lists = catalog.parse_archive_index(ctx.http.get(f"{base}/Archive.aspx").text)
            for amid, name in lists:
                for adid, title in catalog.parse_archive_list(ctx.http.get(f"{base}/Archive.aspx?AMID={amid}").text):
                    clean = title.replace("(PDF)", "").strip()
                    r = catalog.upsert_entry(ctx.conn, ctx.town.slug, source="archive", item_id=adid,
                                             url=f"{base}/Archive.aspx?ADID={adid}", slug=None, title=clean,
                                             ext="pdf" if "(PDF)" in title else None, collection=name)
                    stats[r] = stats.get(r, 0) + 1
                    if r != "seen":
                        ctx.item(source_id=source.id, kind="catalog", status=r, title=f"{name}: {clean}",
                                 url=f"{base}/Archive.aspx?ADID={adid}")
        except FetchError as e:
            ctx.error(source.id, f"archive listing failed: {e}")
