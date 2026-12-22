"""List every file in a CivicPlus Document Center and Archive Center into doc_catalog, from titles alone.

Document Center: GET /DocumentCenter/View/<id> answers 301 with the file's title in the Location
(/DocumentCenter/View/6039/FY27-Select-Board-Goalspdf), or 404 when the ID was deleted. IDs are numbered in order.
Each run:
  0. folders: every `folder_walk_days` days, walk the Document Center's folders through the JSON its public page loads
     (catalog.FOLDER_TREE_PATH, FOLDER_DOCS_PATH). That gives each filed document its display name, description,
     folder (which names the board), size and date. `folders_per_run` folders a run; an unfinished walk resumes.
     If the site stops answering those endpoints with JSON, the run notes the error and goes on with the ID probe.
  1. new files: walk up from the highest ID seen until `new_gap` IDs in a row are missing;
  2. backfill: walk down from the first ID seen, `backfill_per_run` IDs a run, until `min_id` (default 1);
  3. recheck: re-ask `recheck_per_run` of the longest-unchecked live IDs, to notice deletions and renames.
Archive Center: the list picker on /Archive.aspx gives the lists; each list page gives (ADID, title).

Listing downloads nothing. Rules triage the titles on insert (catalog.triage_title); the rest wait for a model.

Then, download: up to `fetch_per_run` rows marked keep (must-read first, newest first), at the site's pace, into the
read queue (ocrqueue, fetch_status 'queued'). OCR workers (`towndigest ocr-worker`, the `ocr` service) read them in
parallel and store each as a document (kind `catalog_doc`), linked from doc_catalog.document_id. Must-read rows keep
every scanned page image and the original PDF. A file another source already stored (same URL or same bytes) is
linked, not stored twice. Word and PowerPoint files are turned into PDFs by the reader (office.py); spreadsheets and
pictures are skipped, without a download when the listing gives their type (UNREADABLE_EXT). Files a News Flash post links to go first, and earlier uploads of the same file are left out
(catalog.link_from_post). With `ocr_inline: true` (no OCR service running), each
file is read right after its download instead.

Options (towns/<slug>.yaml):
  base_url, folder_walk (true), folder_walk_days (7), folders_per_run (150), highest_known_id (where to start the first time), new_gap (30), backfill_per_run (300),
  recheck_per_run (50), archive (true), min_id (1: lowest ID to backfill to; lower it later to go further back),
  fetch_per_run (0: how many keep rows to download a run), max_file_mb (80), ocr_inline (false)
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from .. import catalog, db, ocrqueue
from ..config import Source
from ..http import FetchError
from ..office import is_readable
from ..runctx import RunContext
from ..textutil import sha256

MAX_FETCH_TRIES = 3
# Types the reader can't use (office.py): not worth a download just to find that out.
UNREADABLE_EXT = {"xls", "xlsx", "xlsm", "csv", "msg", "zip", "mp3", "mp4", "htm", "html", "jpg", "jpeg", "png", "gif", "tif", "tiff"}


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

    def __init__(self, conn, slug: str, source_id: str, ctx: RunContext | None = None):
        self.conn, self.slug, self.source_id, self.ctx = conn, slug, source_id, ctx
        self.step: str = "starting"
        self.info: dict = {}
        self.checks: list[dict] = []

    def stage(self, step: str, **info) -> None:
        self.step, self.info = step, info
        if self.ctx:
            self.ctx.step(f"Document catalog: {step}")
        _stage(self.conn, self.slug, self.source_id, step)
        self.save()
        self.conn.commit()

    def log(self, item: int | str, result: str, title: str | None = None, **info) -> None:
        self.info.update(info)
        self.checks = [{"id": item, "result": result, "title": title, "step": self.step,
                        "at": datetime.now(timezone.utc).isoformat()}, *self.checks][: self.FEED_SIZE]
        if self.ctx:
            self.ctx.step(f"Document catalog: {self.step} · {item} {result}" + (f" ({title})" if title else ""))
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
        feed = self.feed = Feed(conn, slug, source.id, ctx)
        self.ctx = ctx

        def check(item_id: int) -> str:
            if self._stop(conn, slug, source.id):
                raise Stopped
            r, title = catalog.probe(conn, ctx.http, slug, base, item_id)
            if r in ("new", "renamed"):
                ctx.item(source_id=source.id, kind="catalog", status=r, title=title,
                         url=f"{base}/DocumentCenter/View/{item_id}")
            stats[r] += 1
            feed.log(item_id, r, title)
            return r

        if o.get("folder_walk", True):
            try:
                self._walk_folders(ctx, source, base, stats)
            except FetchError as e:
                if "not JSON" not in str(e) and "HTTP 4" not in str(e):
                    conn.commit()
                    raise   # the site is refusing: the runner reports it and pauses the source
                conn.rollback()
                ctx.error(source.id, f"Document Center folder listing failed, using the ID probe only: {e}")

        top = conn.execute("SELECT max(item_id) m, min(item_id) lo FROM doc_catalog WHERE town_slug=%s AND source='documentcenter'",
                           (slug,)).fetchone()
        # Where the scan for new files got to. Not simply the highest ID on record: the folder listing and News Flash
        # links add rows further up, and the files in between would never be looked at.
        scanned = db.get_state(conn, slug, source.id, "scan_top")
        highest = max(scanned if scanned is not None else top["m"] or 0, int(o.get("highest_known_id", 0)))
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
                if not gap:
                    db.set_state(conn, slug, source.id, "scan_top", i)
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
            self._fetch(ctx, source, int(o["fetch_per_run"]), stats)
        db.set_state(conn, slug, source.id, "last_stats", stats)
        _stage(conn, slug, source.id, "idle")

    def _stop(self, conn, slug: str, source_id: str) -> bool:
        """The catalog's own Stop button, or Stop on the collection run it is part of."""
        return stop_requested(conn, slug, source_id) or bool(getattr(self, "ctx", None) and self.ctx.should_stop())

    def _walk_folders(self, ctx: RunContext, source: Source, base: str, stats: dict) -> None:
        """List filed documents folder by folder (breadth first). Progress is kept in source_state 'folder_walk'
        after each folder, so a Stop, an error or the per-run limit resumes where it left off."""
        conn, slug, o = ctx.conn, ctx.town.slug, source.options
        walk = db.get_state(conn, slug, source.id, "folder_walk")
        if walk is None:
            last = db.get_state(conn, slug, source.id, "folder_walk_done")
            every = timedelta(days=float(o.get("folder_walk_days", 7)))
            if last and datetime.fromisoformat(last) > datetime.now(timezone.utc) - every:
                return
            walk = {"queue": [[catalog.ROOT_FOLDER, "", True]], "seen": [], "folders": 0, "files": 0}
        limit = int(o.get("folders_per_run", 150))
        self.feed.stage("folders", queued=len(walk["queue"]), folders=walk["folders"], files=walk["files"])
        done = 0
        while walk["queue"] and done < limit:
            if self._stop(conn, slug, source.id):
                raise Stopped
            folder_id, path, has_children = walk["queue"][0]
            kids = []
            if has_children:
                kids = catalog.parse_folder_children(
                    ctx.http.post_json(base + catalog.FOLDER_TREE_PATH, catalog.folder_tree_request(folder_id)))
            listed, added, page = 0, 0, 1
            while True:
                docs, total = catalog.parse_folder_documents(
                    ctx.http.post_json(base + catalog.FOLDER_DOCS_PATH, catalog.folder_docs_request(folder_id, page)))
                for d in docs:
                    url = f"{base}/DocumentCenter/View/{d.item_id}" + (f"/{d.slug}" if d.slug else "")
                    r = catalog.upsert_listed(conn, slug, d, url=url, folder_id=folder_id, folder_path=path)
                    stats[f"listed:{r}"] = stats.get(f"listed:{r}", 0) + 1
                    added += r == "new"
                    if r in ("new", "renamed"):
                        ctx.item(source_id=source.id, kind="catalog", status=r, title=d.title, url=url)
                listed += len(docs)
                if not docs or listed >= total:
                    break
                page += 1
            seen = set(walk["seen"]) | {folder_id}
            walk["queue"] = walk["queue"][1:] + [
                [k, f"{path}{catalog.FOLDER_SEP}{name}" if path else name, sub] for k, name, sub in kids if k not in seen]
            walk["seen"] = sorted(seen)
            walk["folders"] += 1
            walk["files"] += listed
            done += 1
            db.set_state(conn, slug, source.id, "folder_walk", walk)
            self.feed.log(f"folder {folder_id}", f"{listed} files, {added} new", path or "(top level)",
                          queued=len(walk["queue"]), folders=walk["folders"], files=walk["files"])
            conn.commit()   # each folder as it is done
        if not walk["queue"]:
            db.set_state(conn, slug, source.id, "folder_walk", None)
            db.set_state(conn, slug, source.id, "folder_walk_done", datetime.now(timezone.utc).isoformat())
            db.set_state(conn, slug, source.id, "folder_walk_last", {k: walk[k] for k in ("folders", "files")})
        conn.commit()

    @staticmethod
    def _to_fetch(conn, slug: str, limit: int, *, linked_only: bool = False) -> list[dict]:
        """Kept files with no document yet: ones the town linked from a News Flash post first, then must-reads."""
        return conn.execute(
            """SELECT source, item_id, url, title, doc_type, board, year, collection, high_value, linked_at, file_ext
                 FROM doc_catalog
                WHERE town_slug=%s AND keep AND status='live' AND document_id IS NULL AND superseded_by IS NULL
                  AND (linked_at IS NOT NULL OR NOT %s)
                  AND (fetch_status IS NULL OR (fetch_status='error' AND fetch_tries < %s))
                ORDER BY linked_at DESC NULLS LAST, search_only, high_value IS TRUE DESC, year DESC NULLS LAST, item_id DESC LIMIT %s""",
            (slug, linked_only, MAX_FETCH_TRIES, limit)).fetchall()

    def fetch_linked(self, ctx: RunContext, source: Source, limit: int) -> dict[str, int]:
        """Download files that News Flash posts link to (adapters/civicplus_newsflash.py) without waiting for the
        catalog's own turn. `source` is the catalog source. Returns counts by result."""
        out: dict[str, int] = {}
        for r in self._to_fetch(ctx.conn, ctx.town.slug, limit, linked_only=True):
            if ctx.should_stop():
                break
            ctx.step(f"File linked from News Flash: {r['title']}")
            status = self._fetch_row(ctx, source, r)
            ctx.conn.commit()
            out[status] = out.get(status, 0) + 1
        return out

    def _fetch(self, ctx: RunContext, source: Source, limit: int, stats: dict) -> None:
        """Download catalog rows marked keep that have no document yet, into the read queue."""
        conn, slug = ctx.conn, ctx.town.slug
        rows = self._to_fetch(conn, slug, limit)
        if rows:
            self.feed.stage("downloading", total=len(rows), done=0)
        for n, r in enumerate(rows):
            if self._stop(conn, slug, source.id):
                raise Stopped
            self.feed.note(current=r["title"], done=n)
            conn.commit()
            status = self._fetch_row(ctx, source, r)
            self.feed.log(r["item_id"] if r["source"] == "documentcenter" else "archive", status, r["title"], done=n + 1, current=None)
            conn.commit()
            stats[f"fetch:{status}"] = stats.get(f"fetch:{status}", 0) + 1

    def _fetch_row(self, ctx: RunContext, source: Source, r: dict) -> str:
        """Download one row and record how it went. Raises only when the site may be refusing us."""
        conn, slug, o = ctx.conn, ctx.town.slug, source.options
        base = o.get("base_url", "https://southboroughma.gov").rstrip("/")
        ext = (r.get("file_ext") or "").lower()
        if ext in UNREADABLE_EXT:
            _set_fetch(conn, slug, r, "skipped", f"not downloaded: the reader can't use .{ext} files")
            return "skipped"
        try:
            return self._fetch_one(ctx, source, base, r, int(o.get("max_file_mb", 80)) * 1024 * 1024)
        except FetchError as e:
            msg = str(e)
            if "HTTP 404" in msg or "HTTP 410" in msg:
                catalog.mark_gone(conn, slug, r["source"], r["item_id"])
                return "gone"
            if "too large" in msg or "HTTP 4" in msg:
                _set_fetch(conn, slug, r, "skipped", msg)
                return "skipped"
            _set_fetch(conn, slug, r, "error", msg)
            conn.commit()
            raise   # the site may be refusing: let the runner report it and pause the source
        except Exception as e:  # noqa: BLE001 - a broken file must not stop the rest
            conn.rollback()
            _set_fetch(conn, slug, r, "error", f"{type(e).__name__}: {e}"[:500])
            ctx.error(source.id, f"could not read {r['title']}: {e}", r["url"])
            return "error"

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
        if not is_readable(f.content_type, f.content):
            _set_fetch(conn, slug, r, "skipped", f"not a PDF, Word or PowerPoint file ({f.content_type or 'unknown type'})")
            ctx.item(source_id=source.id, kind="catalog_doc", status="skipped", title=r["title"], url=r["url"])
            return "skipped"
        h = sha256(f.content)
        prev = conn.execute("SELECT id FROM documents WHERE town_slug=%s AND content_hash=%s ORDER BY id LIMIT 1",
                            (slug, h)).fetchone()
        if prev:
            return _link(conn, slug, r, prev["id"], "same file already stored by another source")

        catalog_meta = {k: r[k] for k in ("doc_type", "board", "year", "collection") if r[k] is not None}
        job = ocrqueue.enqueue(conn, ctx.data_dir, slug, source_id=source.id, ref_source=r["source"],
                               ref_item_id=r["item_id"], data=f.content, content_hash=h, url=f.url or r["url"],
                               content_type=f.content_type, title=r["title"], high_value=bool(r["high_value"]),
                               meta=catalog_meta, first=bool(r.get("linked_at")))
        ctx.item(source_id=source.id, kind="catalog_doc", status="queued", title=r["title"], url=r["url"],
                 chars=None)
        if source.options.get("ocr_inline"):
            # No OCR service: read it here, now (slower; the download step waits for it).
            conn.commit()
            got = ocrqueue.claim(conn, f"inline:{source.id}")
            if got and got["id"] == job:
                return ocrqueue.process(conn, ctx.data_dir, got)
            if got:
                ocrqueue.release(conn, f"inline:{source.id}")
        return "queued"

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
    if r["source"] == "documentcenter":
        catalog.settle_copies(conn, slug, r["item_id"])
    return "linked"
