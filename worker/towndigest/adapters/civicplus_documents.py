"""List every file in a CivicPlus Document Center and Archive Center into doc_catalog, from titles alone.

Document Center: GET /DocumentCenter/View/<id> answers 301 with the file's title in the Location
(/DocumentCenter/View/6039/FY27-Select-Board-Goalspdf), or 404 when the ID was deleted. IDs are numbered in order.
Each run:
  1. new files: walk up from the highest ID seen until `new_gap` IDs in a row are missing;
  2. backfill: walk down from the first ID seen, `backfill_per_run` IDs a run, until `min_id` (default 1);
  3. recheck: re-ask `recheck_per_run` of the longest-unchecked live IDs, to notice deletions and renames.
Archive Center: the list picker on /Archive.aspx gives the lists; each list page gives (ADID, title).

Listing downloads nothing. Rules triage the titles on insert (catalog.triage_title); the rest wait for a model.

Then, read: download up to `fetch_per_run` rows marked keep (must-read first, newest first), read the text
(OCR for scans), and store each as a document (kind `catalog_doc`), linked from doc_catalog.document_id.
Must-read rows keep every scanned page image and the original PDF. A file another source already stored
(same URL or same bytes) is linked, not stored twice. Non-PDF files are skipped for now.

Options (towns/<slug>.yaml):
  base_url, highest_known_id (where to start the first time), new_gap (30), backfill_per_run (300),
  recheck_per_run (50), archive (true), min_id (1: lowest ID to backfill to; lower it later to go further back),
  fetch_per_run (0: how many keep rows to download and read a run), max_file_mb (80)
"""
from __future__ import annotations

from datetime import datetime, timezone

from .. import catalog, db
from ..config import Source
from ..http import FetchError
from ..runctx import RunContext
from ..textutil import extract_pdf, is_pdf, page_image_dir, sha256, write_raw

MAX_FETCH_TRIES = 3


class Stopped(Exception):
    """Someone asked this source to stop (admin page Stop button: source_state stop_requested)."""


def stop_requested(conn, slug: str, source_id: str) -> bool:
    return bool(db.get_state(conn, slug, source_id, "stop_requested"))


def _lock_key(slug: str, source_id: str) -> str:
    return f"catalog:{slug}:{source_id}"


class Feed:
    """What the source is doing right now, for the admin page: the current step, its numbers, and the last
    FEED_SIZE requests (empty IDs included, which leave no catalog row). Saved as source_state 'activity'
    with each request; the caller's commit after each request makes it visible."""

    FEED_SIZE = 25

    def __init__(self, conn, slug: str, source_id: str):
        self.conn, self.slug, self.source_id = conn, slug, source_id
        self.step: str = "starting"
        self.info: dict = {}
        self.checks: list[dict] = []

    def stage(self, step: str, **info) -> None:
        self.step, self.info = step, info
        _stage(self.conn, self.slug, self.source_id, step)
        self.save()
        self.conn.commit()

    def log(self, item: int | str, result: str, title: str | None = None, **info) -> None:
        self.info.update(info)
        self.checks = [{"id": item, "result": result, "title": title, "step": self.step,
                        "at": datetime.now(timezone.utc).isoformat()}, *self.checks][: self.FEED_SIZE]
        self.save()

    def note(self, **info) -> None:
        self.info.update(info)
        self.save()

    def save(self) -> None:
        db.set_state(self.conn, self.slug, self.source_id, "activity",
                     {"step": self.step, "info": self.info, "checks": self.checks})


class CivicPlusDocumentsAdapter:
    type = "civicplus_documents"

    def collect(self, ctx: RunContext, source: Source) -> None:
        conn, slug = ctx.conn, ctx.town.slug
        # One run of this source at a time, across processes (worker, API thread, `docker compose exec`).
        got = conn.execute("SELECT pg_try_advisory_lock(hashtext(%s)) AS ok", (_lock_key(slug, source.id),)).fetchone()["ok"]
        conn.commit()
        if not got:
            ctx.counts[f"{source.id}:busy"] += 1   # another run is working on the catalog; this one leaves it alone
            return
        db.set_state(conn, slug, source.id, "stop_requested", False)   # an old Stop must not end this run
        conn.commit()
        try:
            self._collect(ctx, source)
        except Stopped:
            conn.rollback()
            db.set_state(conn, slug, source.id, "stop_requested", False)
            _stage(conn, slug, source.id, "stopped")
            ctx.counts[f"{source.id}:stopped"] += 1
        finally:
            conn.execute("SELECT pg_advisory_unlock(hashtext(%s))", (_lock_key(slug, source.id),))
            conn.commit()

    def _collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        base = o.get("base_url", "https://southboroughma.gov").rstrip("/")
        slug = ctx.town.slug
        conn = ctx.conn
        stats = {"new": 0, "renamed": 0, "seen": 0, "gone": 0, "missing": 0}
        feed = self.feed = Feed(conn, slug, source.id)

        def check(item_id: int) -> str:
            if stop_requested(conn, slug, source.id):
                raise Stopped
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
            feed.log(item_id, r, title if hit and hit[0] == item_id else None)
            return r

        top = conn.execute("SELECT max(item_id) m, min(item_id) lo FROM doc_catalog WHERE town_slug=%s AND source='documentcenter'",
                           (slug,)).fetchone()
        highest = max(top["m"] or 0, int(o.get("highest_known_id", 0)))
        floor = max(1, int(o.get("min_id", 1)))
        db.set_state(conn, slug, source.id, "backfill_floor", floor)   # for the admin progress panel
        new_gap = int(o.get("new_gap", 30))
        if new_gap:
            feed.stage("new files", highest=highest, new_gap=new_gap, empty_run=0, found=0)
        try:
            # 1. new files above the highest ID seen
            gap, i, found = 0, highest + 1, 0
            while gap < new_gap:
                r = check(i)
                gap = gap + 1 if r in ("missing", "gone") else 0
                found += r == "new"
                feed.note(empty_run=gap, found=found)
                i += 1
                conn.commit()   # each ID as it is done, so the admin page shows live progress

            # 2. backfill downward
            nxt = db.get_state(conn, slug, source.id, "backfill_next")
            if nxt is None:
                nxt = highest
            per_run = int(o.get("backfill_per_run", 300))
            if per_run and nxt >= floor:
                feed.stage("listing", start=nxt, floor=floor, limit=per_run)
            for _ in range(per_run):
                if nxt < floor:
                    break
                try:
                    check(nxt)
                except (FetchError, Stopped):
                    db.set_state(conn, slug, source.id, "backfill_next", nxt)   # resume at this ID
                    raise
                nxt -= 1
                db.set_state(conn, slug, source.id, "backfill_next", nxt)
                conn.commit()   # each ID as it is done (one small write per 3-second request)
            db.set_state(conn, slug, source.id, "backfill_next", nxt)
            conn.commit()

            # 3. recheck the longest-unchecked live IDs
            due = conn.execute(
                    """SELECT item_id FROM doc_catalog WHERE town_slug=%s AND source='documentcenter' AND status='live'
                        AND last_checked < now() - interval '7 days' ORDER BY last_checked LIMIT %s""",
                    (slug, int(o.get("recheck_per_run", 50)))).fetchall()
            if due:
                feed.stage("rechecking", total=len(due))
            for r in due:
                check(r["item_id"])
                conn.commit()
            conn.commit()
        except (FetchError, Stopped):
            conn.commit()   # keep what was listed before the site stopped answering, or before Stop
            raise           # the runner reports it, and pauses the source if the site is refusing connections

        if o.get("archive", True):
            feed.stage("archive center")
            self._archive(ctx, source, base, stats)
        conn.commit()
        if int(o.get("fetch_per_run", 0)) > 0:
            self._fetch(ctx, source, base, int(o["fetch_per_run"]), stats)
        db.set_state(conn, slug, source.id, "last_stats", stats)
        _stage(conn, slug, source.id, "idle")

    def _fetch(self, ctx: RunContext, source: Source, base: str, limit: int, stats: dict) -> None:
        """Download and read catalog rows marked keep that have no document yet."""
        conn, slug = ctx.conn, ctx.town.slug
        max_bytes = int(source.options.get("max_file_mb", 80)) * 1024 * 1024
        rows = conn.execute(
            """SELECT source, item_id, url, title, doc_type, board, year, collection, high_value
                 FROM doc_catalog
                WHERE town_slug=%s AND keep AND status='live' AND document_id IS NULL
                  AND (fetch_status IS NULL OR (fetch_status='error' AND fetch_tries < %s))
                ORDER BY high_value IS TRUE DESC, year DESC NULLS LAST, item_id DESC LIMIT %s""",
            (slug, MAX_FETCH_TRIES, limit)).fetchall()
        if rows:
            self.feed.stage("reading", total=len(rows), done=0)
        for n, r in enumerate(rows):
            if stop_requested(conn, slug, source.id):
                raise Stopped
            self.feed.note(current=r["title"], done=n)
            conn.commit()
            try:
                status = self._fetch_one(ctx, source, base, r, max_bytes)
            except FetchError as e:
                msg = str(e)
                if "HTTP 404" in msg or "HTTP 410" in msg:
                    catalog.mark_gone(conn, slug, r["source"], r["item_id"])
                    status = "gone"
                elif "too large" in msg or "HTTP 4" in msg:
                    _set_fetch(conn, slug, r, "skipped", msg)
                    status = "skipped"
                else:
                    _set_fetch(conn, slug, r, "error", msg)
                    conn.commit()
                    raise   # the site may be refusing: let the runner report it and pause the source
            except Exception as e:  # noqa: BLE001 - a broken file must not stop the rest
                conn.rollback()
                _set_fetch(conn, slug, r, "error", f"{type(e).__name__}: {e}"[:500])
                ctx.error(source.id, f"could not read {r['title']}: {e}", r["url"])
                status = "error"
            self.feed.log(r["item_id"] if r["source"] == "documentcenter" else "archive", status, r["title"], done=n + 1, current=None)
            conn.commit()
            stats[f"fetch:{status}"] = stats.get(f"fetch:{status}", 0) + 1

    def _fetch_one(self, ctx: RunContext, source: Source, base: str, r: dict, max_bytes: int) -> str:
        conn, slug = ctx.conn, ctx.town.slug
        view = f"{base}/DocumentCenter/View/{r['item_id']}"
        if r["source"] == "documentcenter":
            prev = conn.execute(
                "SELECT id FROM documents WHERE town_slug=%s AND (url=%s OR url LIKE %s) ORDER BY id LIMIT 1",
                (slug, view, view + "/%")).fetchone()
            if prev:
                return _link(conn, slug, r, prev["id"], "already stored from the same URL")
        f = ctx.http.get(r["url"], max_bytes=max_bytes)
        if not is_pdf(f.content_type, f.content):
            _set_fetch(conn, slug, r, "skipped", f"not a PDF ({f.content_type or 'unknown type'})")
            ctx.item(source_id=source.id, kind="catalog_doc", status="skipped", title=r["title"], url=r["url"])
            return "skipped"
        h = sha256(f.content)
        prev = conn.execute("SELECT id FROM documents WHERE town_slug=%s AND content_hash=%s ORDER BY id LIMIT 1",
                            (slug, h)).fetchone()
        if prev:
            return _link(conn, slug, r, prev["id"], "same file already stored by another source")

        high = bool(r["high_value"])
        pdf = extract_pdf(f.content, image_dir=page_image_dir(ctx.data_dir, slug, h), high_value=high)
        title = r["title"]
        path = write_raw(ctx.data_dir, slug, f"catalog/{r['source']}/{r['item_id']}_{h[:8]}.txt", pdf.text,
                         {"title": title, "source_url": r["url"], "doc_type": r["doc_type"], "board": r["board"],
                          "year": r["year"], "collection": r["collection"]})
        catalog_meta = {k: r[k] for k in ("doc_type", "board", "year", "collection") if r[k] is not None}
        doc_id, status = db.upsert_document(
            conn, slug, source_id=source.id, kind="catalog_doc", external_key=f"catalog:{r['source']}:{r['item_id']}",
            url=f.url or r["url"], content_hash=h, body=pdf.text, title=title, content_type=f.content_type,
            bytes_=len(f.content), text_path=path,
            meta={"catalog": catalog_meta, "high_value": high, **pdf.meta(ctx.data_dir)})
        conn.execute("""UPDATE doc_catalog SET document_id=%s, fetch_status='read', fetch_note=NULL,
                               fetch_tries=fetch_tries+1, fetched_at=now()
                         WHERE town_slug=%s AND source=%s AND item_id=%s""", (doc_id, slug, r["source"], r["item_id"]))
        ctx.item(source_id=source.id, kind="catalog_doc", status=status, title=title, url=r["url"], path=path,
                 chars=len(pdf.text))
        return "read"

    def _archive(self, ctx: RunContext, source: Source, base: str, stats: dict) -> None:
        try:
            lists = catalog.parse_archive_index(ctx.http.get(f"{base}/Archive.aspx").text)
            self.feed.note(lists=len(lists))
            for n, (amid, name) in enumerate(lists):
                items = catalog.parse_archive_list(ctx.http.get(f"{base}/Archive.aspx?AMID={amid}").text)
                added = 0
                for adid, title in items:
                    clean = title.replace("(PDF)", "").strip()
                    r = catalog.upsert_entry(ctx.conn, ctx.town.slug, source="archive", item_id=adid,
                                             url=f"{base}/Archive.aspx?ADID={adid}", slug=None, title=clean,
                                             ext="pdf" if "(PDF)" in title else None, collection=name)
                    stats[r] = stats.get(r, 0) + 1
                    added += r == "new"
                    if r != "seen":
                        ctx.item(source_id=source.id, kind="catalog", status=r, title=f"{name}: {clean}",
                                 url=f"{base}/Archive.aspx?ADID={adid}")
                self.feed.log("archive", f"{len(items)} files, {added} new", name, lists_done=n + 1)
                ctx.conn.commit()
        except FetchError as e:
            ctx.error(source.id, f"archive listing failed: {e}")


def _stage(conn, slug: str, source_id: str, name: str) -> None:
    """What the source is doing now, for the admin progress panel."""
    db.set_state(conn, slug, source_id, "stage", name)
    conn.commit()


def _set_fetch(conn, slug: str, r: dict, status: str, note: str | None) -> None:
    conn.execute("""UPDATE doc_catalog SET fetch_status=%s, fetch_note=%s, fetch_tries=fetch_tries+1, fetched_at=now()
                     WHERE town_slug=%s AND source=%s AND item_id=%s""", (status, note, slug, r["source"], r["item_id"]))


def _link(conn, slug: str, r: dict, doc_id: int, note: str) -> str:
    conn.execute("""UPDATE doc_catalog SET document_id=%s, fetch_status='linked', fetch_note=%s, fetched_at=now()
                     WHERE town_slug=%s AND source=%s AND item_id=%s""", (doc_id, note, slug, r["source"], r["item_id"]))
    return "linked"
