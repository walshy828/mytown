"""Tiny HTTP API for the web app's admin page (Run now / Backfill) and health checks.

  GET  /health                         -> {"ok": true, "next_runs": {...}}
  GET  /page-image?town=<slug>&doc=<id>&page=<n>   a picture of one document page for the site's reader (JPEG)
  GET  /page-image/info?town=<slug>&doc=<id>       -> {"all": bool, "pages": [...]}: which pages have one
       (both need x-api-token; they never fetch from the town site, see page_images.reader_page)
  POST /run?town=<slug>&since_days=&ahead_days=&sources=a,b&trigger=manual|backfill|custom
  POST /run?town=<slug>&since=YYYY-MM-DD&until=YYYY-MM-DD&sources=a,b&label=...   a custom run: exactly those dates
  POST /run/stop?town=<slug>[&run=<id>]   ask running collection runs to stop (they end after the current step)
  GET  /schedules?town=<slug>          -> the timed jobs (collect, enrich, digest), this instance and next times
  POST /schedules?town=<slug>          body: the whole settings object (towndigest.schedules) -> the saved status
       (both need x-api-token)
  GET  /youtube?town=<slug>            -> the YouTube queue, pause, pace and recent answers (towndigest.youtube_queue)
  POST /youtube?town=<slug>            body {"action": "first"|"retry"|"skip", "source_id", "video_id"} or {"action": "resume"}
       (both need x-api-token)
  POST /enrich?town=<slug>&steps=summaries,match,judge,rank[&topic=<id>]   start an enrichment run (default: nightly steps)
  POST /ai?town=<slug>&task=summarize|digest
  POST /catalog?town=<slug>&list=<IDs to list>&read=<files to read>   run the document catalog source alone
  POST /catalog?town=<slug>&new_only=1      only look for new files (new IDs, recheck, Archive Center lists)
  POST /catalog/stop?town=<slug>                                      ask a catalog run to stop (any process)
  POST /upload?town=<slug>&kind=databank&name=<report>&ext=csv|xlsx   body: the file
  POST /topics?town=<slug>   body JSON {"action": "create"|"update"|"merge"|"decide"|"sync"|"match"|"curate"|"uncurate"|"content_save"|"content_archive", ...}
       admin Topics tab and editor curation (towndigest.curation; the web app sends the signed-in editor as "author")
       header x-api-token: WORKER_API_TOKEN      -> 202 {"started": true}
  GET  /transcribe/candidates?town=<slug>[&board=...&since=YYYY-MM-DD&redo=1]
  GET  /transcribe/job?town=<slug>&meeting=<id>[&redo=1]   -> self-contained v2 job bundle(s) for tools/mac-transcribe
  GET  /transcribe/outputs?town=<slug>                      -> transcribe-out files waiting under data/enhanced-transcripts (review page)
  GET  /transcribe/output?town=<slug>&file=<relative path> -> one file's speakers, hints, names and turns
  POST /transcribe/import?town=<slug>[&summarize=1]        -> store transcribe-out (+ optional names, hints), gzip supported

/upload saves a Municipal Databank export into the town inbox (the web container has no data volume)
and starts a run of the town's ma_databank_import source so it is imported right away.

Runs happen in a background thread; results land in the `runs` table.
"""
from __future__ import annotations

import gzip
import hmac
import json
import logging
import re
import threading
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from .config import Settings, Town
from .runner import AlreadyRunning, _locks, run_town

MAX_UPLOAD = 25 * 1024 * 1024
MAX_TRANSCRIBE_IMPORT = 50 * 1024 * 1024
_UPLOAD_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,80}$")
_UPLOAD_EXT = {"csv", "xlsx", "xlsm"}
from .scheduler import Scheduler

log = logging.getLogger(__name__)


def make_handler(settings: Settings, towns: dict[str, Town], scheduler: Scheduler | None):
    class Handler(BaseHTTPRequestHandler):
        def _json(self, code: int, body: dict) -> None:
            data = json.dumps(body, default=str).encode()
            self.send_response(code)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, fmt, *args):  # route through logging
            log.info("api: " + fmt, *args)

        def do_GET(self):
            u = urlsplit(self.path)
            if u.path in ("/page-image", "/page-image/info"):
                return self._page_image(u)
            if u.path == "/schedules":
                return self._schedules(u, None)
            if u.path == "/youtube":
                return self._youtube(u, None)
            if u.path in ("/transcribe/candidates", "/transcribe/job"):
                return self._transcribe_get(u)
            if u.path in ("/transcribe/outputs", "/transcribe/output"):
                return self._transcribe_review_get(u)
            if u.path == "/health":
                from . import schedules
                self._json(200, {"ok": True, "towns": list(towns), "instance": schedules.instance_name(),
                                 "scheduler": scheduler is not None,
                                 "running": [s for s, lk in _locks.items() if lk.locked()],
                                 "next_runs": scheduler.next_runs() if scheduler else {}})
            else:
                self._json(404, {"error": "not found"})

        def _schedules(self, u, body: bytes | None):
            """Read (GET) or save (POST) the timed jobs' settings: towndigest.schedules."""
            from . import db, schedules

            token = self.headers.get("x-api-token", "")
            if not settings.worker_api_token or not hmac.compare_digest(token, settings.worker_api_token):
                return self._json(401, {"error": "bad or missing x-api-token"})
            town = towns.get({k: v[0] for k, v in parse_qs(u.query).items()}.get("town", ""))
            if town is None:
                return self._json(400, {"error": f"unknown town; one of {list(towns)}"})
            with db.connect(settings.database_url) as conn:
                if body is not None:
                    try:
                        schedules.save(conn, town, json.loads(body))
                    except (ValueError, schedules.ScheduleError) as e:
                        return self._json(400, {"error": str(e)})
                out = schedules.status(conn, town)
            out["scheduler"] = scheduler is not None
            return self._json(200, out)

        def _youtube(self, u, body: bytes | None):
            """The YouTube queue (GET), or an editor's change to it (POST): towndigest.youtube_queue."""
            from . import db, youtube_queue

            token = self.headers.get("x-api-token", "")
            if not settings.worker_api_token or not hmac.compare_digest(token, settings.worker_api_token):
                return self._json(401, {"error": "bad or missing x-api-token"})
            town = towns.get({k: v[0] for k, v in parse_qs(u.query).items()}.get("town", ""))
            if town is None:
                return self._json(400, {"error": f"unknown town; one of {list(towns)}"})
            with db.connect(settings.database_url) as conn:
                if body is not None:
                    try:
                        return self._json(200, youtube_queue.act(conn, town, json.loads(body)))
                    except ValueError as e:
                        return self._json(400, {"error": str(e)})
                out = youtube_queue.status(conn, town)
            return self._json(200, {**out, "scheduler": scheduler is not None})

        def _page_image(self, u):
            from . import db, page_images

            token = self.headers.get("x-api-token", "")
            if not settings.worker_api_token or not hmac.compare_digest(token, settings.worker_api_token):
                return self._json(401, {"error": "bad or missing x-api-token"})
            q = {k: v[0] for k, v in parse_qs(u.query).items()}
            town = towns.get(q.get("town", ""))
            doc, page = q.get("doc", ""), q.get("page", "1")
            if town is None or not doc.isdigit() or not page.isdigit():
                return self._json(400, {"error": "town, doc and page are required"})
            with db.connect(settings.database_url) as conn:
                if u.path == "/page-image/info":
                    return self._json(200, page_images.reader_info(conn, settings.data_dir, town.slug, int(doc)))
                data = page_images.reader_page(conn, settings.data_dir, town.slug, int(doc), int(page))
            if data is None:
                return self._json(404, {"error": "no picture of that page"})
            self.send_response(200)
            self.send_header("content-type", "image/jpeg")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            u = urlsplit(self.path)
            if u.path in ("/schedules", "/youtube"):
                size = int(self.headers.get("content-length") or 0)
                if not 0 < size <= 100_000:
                    return self._json(400, {"error": "send a JSON body"})
                return (self._schedules if u.path == "/schedules" else self._youtube)(u, self.rfile.read(size))
            if u.path not in ("/run", "/run/stop", "/ai", "/upload", "/catalog", "/catalog/stop", "/catalog/sorted", "/topics", "/enrich",
                              "/transcribe/import"):
                return self._json(404, {"error": "not found"})
            token = self.headers.get("x-api-token", "")
            if not settings.worker_api_token or not hmac.compare_digest(token, settings.worker_api_token):
                return self._json(401, {"error": "bad or missing x-api-token"})
            q = {k: v[0] for k, v in parse_qs(u.query).items()}
            town = towns.get(q.get("town", ""))
            if town is None:
                return self._json(400, {"error": f"unknown town; one of {list(towns)}"})
            if u.path == "/transcribe/import":
                return self._transcribe_import(town, q)
            if u.path == "/ai":
                return self._ai(town, q.get("task", "summarize"))
            if u.path == "/enrich":
                return self._enrich(town, q)
            if u.path == "/topics":
                return self._topics(town)
            if u.path == "/upload":
                return self._upload(town, q)
            if u.path == "/catalog":
                return self._catalog(town, q)
            if u.path == "/catalog/sorted":
                return self._catalog_sorted(town)
            if u.path == "/catalog/stop":
                return self._catalog_stop(town)
            if u.path == "/run/stop":
                return self._run_stop(town, q)
            lock = _locks.get(town.slug)
            if lock and lock.locked():
                return self._json(409, {"error": "a run is already in progress"})
            try:
                kwargs = self._run_args(town, q)
            except ValueError as e:
                return self._json(400, {"error": str(e)})

            def go():
                try:
                    run_town(settings, town, **kwargs)
                except AlreadyRunning:
                    pass
                except Exception:  # noqa: BLE001
                    log.exception("manual run failed")

            threading.Thread(target=go, daemon=True, name=f"manual-{town.slug}").start()
            self._json(202, {"started": True, "town": town.slug, **kwargs})

        def _run_args(self, town, q) -> dict:
            known = {s.id for s in town.sources if s.enabled}
            sources = [s for s in q.get("sources", "").split(",") if s] or None
            if sources and (bad := [s for s in sources if s not in known]):
                raise ValueError(f"unknown or disabled sources: {', '.join(bad)}")
            since = date.fromisoformat(q["since"]) if q.get("since") else None
            until = date.fromisoformat(q["until"]) if q.get("until") else None
            if since and until and since > until:
                raise ValueError("the start date is after the end date")
            trigger = q.get("trigger", "manual")
            if trigger not in ("manual", "backfill", "custom"):
                trigger = "manual"
            return dict(
                trigger="custom" if (since or until) and trigger == "manual" else trigger,
                sources=sources, since=since, until=until, label=(q.get("label") or "")[:120] or None,
                since_days=int(q["since_days"]) if q.get("since_days") else None,
                ahead_days=int(q["ahead_days"]) if q.get("ahead_days") else None,
            )

        def _run_stop(self, town, q):
            from . import db

            with db.connect(settings.database_url) as conn:
                n = conn.execute(
                    """UPDATE runs SET stop_requested=true WHERE town_slug=%s AND status='running'
                         AND (%s::bigint IS NULL OR id=%s::bigint)""",
                    (town.slug, q.get("run") or None, q.get("run") or None)).rowcount
                conn.commit()
            if not n:
                return self._json(409, {"error": "no run is in progress"})
            self._json(202, {"stopping": n})

        def _upload(self, town, q):
            name, ext = q.get("name", ""), q.get("ext", "").lower().lstrip(".")
            if q.get("kind", "databank") != "databank":
                return self._json(400, {"error": "kind must be databank"})
            if not _UPLOAD_NAME.match(name) or ext not in _UPLOAD_EXT:
                return self._json(400, {"error": "name must be a lowercase report slug and ext one of csv, xlsx, xlsm"})
            size = int(self.headers.get("content-length") or 0)
            if not 0 < size <= MAX_UPLOAD:
                return self._json(413 if size else 400, {"error": f"file must be 1 byte to {MAX_UPLOAD // 1024 // 1024} MB"})
            data = self.rfile.read(size)
            src = next((s for s in town.sources if s.type == "ma_databank_import" and s.enabled), None)
            if src is None:
                return self._json(400, {"error": "this town has no enabled ma_databank_import source"})
            inbox = settings.data_dir / town.slug / "inbox" / "databank"
            inbox.mkdir(parents=True, exist_ok=True)
            for old in inbox.glob(f"{name}.*"):   # a re-upload replaces a waiting file of the same report
                if old.is_file():
                    old.unlink()
            (inbox / f"{name}.{ext}").write_bytes(data)
            lock = _locks.get(town.slug)
            if lock and lock.locked():
                return self._json(202, {"saved": True, "started": False,
                                        "note": "a run is in progress; the file is imported on the next run"})

            def go():
                try:
                    run_town(settings, town, trigger="manual", sources=[src.id])
                except AlreadyRunning:
                    pass
                except Exception:  # noqa: BLE001
                    log.exception("databank import after upload failed")

            threading.Thread(target=go, daemon=True, name=f"upload-{town.slug}").start()
            self._json(202, {"saved": True, "started": True, "file": f"{name}.{ext}"})

        def _catalog_source(self, town):
            from . import catalog
            return catalog.source_of(town)

        def _catalog_sorted(self, town):
            """An editor's answers on titles the API sorted: {"key", "choice"} or {"accept": [keys]}."""
            from . import catalog, db

            size = int(self.headers.get("content-length") or 0)
            if not 0 < size <= 200_000:
                return self._json(400, {"error": "send a JSON body"})
            try:
                body = json.loads(self.rfile.read(size))
                with db.connect(settings.database_url) as conn:
                    if isinstance(body.get("accept"), list):
                        return self._json(200, catalog.accept_sorting(conn, town.slug, [str(k) for k in body["accept"]]))
                    return self._json(200, catalog.review(conn, town.slug, str(body.get("key", "")), str(body.get("choice", ""))))
            except (ValueError, AttributeError) as e:
                return self._json(400, {"error": str(e)})

        def _catalog(self, town, q):
            from . import catalog

            src = self._catalog_source(town)
            if src is None:
                return self._json(400, {"error": "this town has no enabled document catalog source"})
            new_only = q.get("new_only") == "1"
            try:
                listing, reading = (0, 0) if new_only else (int(q.get("list", 0)), int(q.get("read", 0)))
            except ValueError:
                return self._json(400, {"error": "list and read must be whole numbers"})
            if not (0 <= listing <= 20000 and 0 <= reading <= 5000) or (listing + reading == 0 and not new_only):
                return self._json(400, {"error": "list 0-20000 IDs and read 0-5000 files, not both 0"})
            key = f"{town.slug}:catalog"
            lock = _locks.get(key)
            if lock and lock.locked():
                return self._json(409, {"error": "a catalog run is already in progress"})
            run_cfg = catalog.run_config(town, src.id, listing=listing, reading=reading, new_only=new_only)

            def go():
                try:
                    run_town(settings, run_cfg, trigger="manual", sources=[src.id], lock_key=key)
                except AlreadyRunning:
                    pass
                except Exception:  # noqa: BLE001
                    log.exception("catalog run failed")

            threading.Thread(target=go, daemon=True, name=f"catalog-{town.slug}").start()
            self._json(202, {"started": True, "list": listing, "read": reading, "new_only": new_only})

        def _catalog_stop(self, town):
            from . import db

            src = self._catalog_source(town)
            if src is None:
                return self._json(400, {"error": "this town has no enabled document catalog source"})
            with db.connect(settings.database_url) as conn:
                db.set_state(conn, town.slug, src.id, "stop_requested", True)
                conn.commit()
            self._json(202, {"stopping": True})

        def _topics(self, town):
            """Admin edits to topics, synchronously (they are small): see towndigest.topics."""
            from . import db, topics

            size = int(self.headers.get("content-length") or 0)
            if not 0 < size <= 8_000_000:   # room for an uploaded picture (uploads.MAX_BYTES) as base64
                return self._json(400, {"error": "send a JSON body (at most 8 MB)"})
            action = ""
            try:
                body = json.loads(self.rfile.read(size))
                action = body.pop("action", "")
                with db.connect(settings.database_url) as conn:
                    if action == "create":
                        out = topics.create_topic(conn, town.slug, body)
                    elif action == "update":
                        out = topics.update_topic(conn, town.slug, str(body.pop("topic_id", "")), body)
                    elif action == "merge":
                        out = topics.merge_topics(conn, town.slug, str(body.get("from", "")), str(body.get("into", "")))
                    elif action == "decide":
                        out = topics.decide_proposal(conn, town.slug, int(body.get("id", 0)), str(body.get("decision", "")),
                                                     target=body.get("into") or None, title=body.get("title") or None)
                    elif action == "suggestion":
                        from . import filing

                        out = filing.decide(conn, town.slug, int(body.get("id", 0)), str(body.get("decision", "")),
                                            refs=body.get("refs"), terms=body.get("terms"))
                    elif action == "approve_terms":
                        from . import filing

                        out = filing.approve_terms(conn, town.slug)
                    elif action == "area":
                        out = topics.save_area(conn, town.slug, body)
                    elif action == "area_delete":
                        out = topics.delete_area(conn, town.slug, str(body.get("area_id", "")), body.get("move_to") or None)
                    elif action == "confirm_grouping":
                        out = topics.confirm_grouping(conn, town.slug, list(body.get("topic_ids") or []) or None,
                                                      body.get("area_id") or None)
                    elif action == "sync":
                        out = topics.sync_all(conn, town.slug)
                    elif action == "match":
                        from . import sweep

                        out = sweep.match_topics(conn, town.slug, topic_ids=[str(body.get("topic_id", ""))])
                    elif action == "curate":
                        from . import curation

                        out = curation.curate(conn, town.slug, {**body, "action": body.get("curate_action")},
                                              author=str(body.get("author") or ""))
                    elif action in ("content_save", "content_archive"):
                        from . import editor_content, page_images

                        who = str(body.get("author") or "")

                        def images(doc_id, pages, _c=conn):
                            return page_images.ensure(_c, settings.data_dir, town.slug, doc_id, pages)

                        out = (editor_content.save(conn, town.slug, body, author=who, images=images)
                               if action == "content_save"
                               else editor_content.archive(conn, town.slug, int(body.get("id", 0)), by=who))
                    elif action in ("correction_save", "correction_revoke"):
                        from . import corrections

                        who = str(body.get("author") or "")
                        out = (corrections.save(conn, town.slug, body, author=who) if action == "correction_save"
                               else corrections.revoke(conn, town.slug, int(body.get("id", 0)), by=who))
                    elif action in ("speaker_save", "speaker_undo"):
                        from . import speaker_edits

                        who = str(body.get("author") or "")
                        out = (speaker_edits.save(conn, town.slug, settings.data_dir, body, author=who)
                               if action == "speaker_save"
                               else speaker_edits.undo(conn, town.slug, settings.data_dir, int(body.get("id", 0)), by=who))
                    elif action in ("range_save", "range_detect"):
                        from . import meeting_range

                        mid = int(body.get("meeting_id", 0))
                        if action == "range_save":
                            out = meeting_range.set_range(conn, town.slug, settings.data_dir, mid, body.get("start_s"),
                                                          body.get("end_s"), author=str(body.get("author") or ""),
                                                          reason=body.get("reason"))
                        else:       # propose from the captions; a person's range is never replaced
                            got = meeting_range.detect_all(conn, town.slug, meeting_ids=[mid], force=True)
                            out = {"meeting_id": mid, "proposed": got[0] if got else None}
                    elif action in ("transcribe_flag", "transcribe_unflag"):
                        from . import enhanced_transcripts as et

                        mid = int(body.get("meeting_id", 0))
                        out = (et.flag(conn, town.slug, mid, author=str(body.get("author") or ""), note=body.get("note"))
                               if action == "transcribe_flag" else et.unflag(conn, town.slug, mid))
                    elif action == "transcribe_names_save":
                        from . import transcript_review

                        out = transcript_review.save_name(settings.data_dir, body)
                    elif action == "transcribe_cleanup":
                        from . import transcript_review

                        out = transcript_review.cleanup(conn, town.slug, settings.data_dir, body)
                    elif action == "transcribe_import":
                        from . import transcript_review
                        from .enrich import EnrichRunning, start_in_background

                        out = transcript_review.import_file(conn, town.slug, settings.data_dir, body)
                        out["enrich_started"] = False
                        if body.get("summarize"):
                            try:
                                start_in_background(settings, town, steps=["summaries", "match"], trigger="transcribe")
                                out["enrich_started"] = True
                            except EnrichRunning:
                                pass
                    elif action == "radar":
                        from . import radar

                        op = body.get("op")
                        if op not in ("pin", "hide", "clear", "rebuild"):
                            raise ValueError("op must be pin, hide, clear or rebuild")
                        if op != "rebuild":
                            ref = str(body.get("ref") or "")
                            if not re.match(r"^(topic|capital|gap):\S+$", ref):
                                raise ValueError("ref must look like topic:<id>, capital:<row id> or gap:<key>")
                            radar.override(conn, town.slug, ref, None if op == "clear" else op,
                                           author=str(body.get("author") or "admin"), reason=(body.get("reason") or None))
                        out = radar.build(conn, town.slug, force=True)
                    elif action == "uncurate":
                        from . import curation

                        out = curation.revoke(conn, town.slug, int(body.get("id", 0)), by=str(body.get("author") or ""))
                    else:
                        return self._json(400, {"error": "action must be create, update, merge, decide, suggestion, area, area_delete, confirm_grouping, sync, match, curate, uncurate, content_save, content_archive, correction_save, correction_revoke, speaker_save, speaker_undo, range_save, range_detect, transcribe_flag, transcribe_unflag, transcribe_names_save, transcribe_import, transcribe_cleanup or radar"})
            except (ValueError, json.JSONDecodeError) as e:   # TopicError is a ValueError
                return self._json(400, {"error": str(e)})
            except Exception as e:  # noqa: BLE001
                log.exception("topics %s failed", action)
                return self._json(500, {"error": f"{type(e).__name__}: {str(e)[:300]}"})
            self._json(200, {"ok": True, "result": out})

        def _enrich(self, town, q):
            from .enrich import NIGHTLY, STEPS, EnrichRunning, start_in_background

            steps = [s for s in (q.get("steps") or ",".join(NIGHTLY)).split(",") if s]
            if not steps or any(s not in STEPS for s in steps):
                return self._json(400, {"error": f"steps must be some of {', '.join(STEPS)}"})
            try:
                start_in_background(settings, town, steps=steps, trigger="admin",
                                    topic_ids=[q["topic"]] if q.get("topic") else None)
            except EnrichRunning as e:
                return self._json(409, {"error": str(e)})
            self._json(202, {"started": True, "steps": steps})

        def _transcribe_get(self, u):
            from . import db, enhanced_transcripts as et

            token = self.headers.get("x-api-token", "")
            if not settings.worker_api_token or not hmac.compare_digest(token, settings.worker_api_token):
                return self._json(401, {"error": "bad or missing x-api-token"})
            qs = parse_qs(u.query)
            q = {k: v[0] for k, v in qs.items()}
            town = towns.get(q.get("town", ""))
            if town is None:
                return self._json(400, {"error": f"unknown town; one of {list(towns)}"})
            try:
                mids = [int(x) for x in qs.get("meeting", []) if x]
                since = date.fromisoformat(q["since"]) if q.get("since") else None
            except ValueError as e:
                return self._json(400, {"error": str(e)})
            boards = [x for x in qs.get("board", []) if x] or None
            redo = q.get("redo") == "1"
            flagged = q.get("flagged") == "1"
            with db.connect(settings.database_url) as conn:
                if u.path == "/transcribe/candidates":
                    rows = et.candidates(conn, town.slug, meeting_ids=mids or None, boards=boards, since=since, redo=redo,
                                         flagged_only=flagged)
                    return self._json(200, {
                        "town": town.slug,
                        "candidates": [{
                            "meeting_id": r["meeting_id"], "date": r["meeting_date"].isoformat(),
                            "board": r["board"], "board_slug": r["board_slug"],
                            "video_id": r["meta"]["video_id"], "title": r["title"],
                            "duration_s": r["meta"].get("duration_s"), "enhanced": r["enhanced"],
                            "flagged": r["flagged"],
                        } for r in rows],
                    })
                if not (mids or boards or flagged):
                    return self._json(400, {"error": "meeting, board or flagged parameter is required"})
                jobs = et.build_jobs(conn, town.slug, town.name, settings.towns_dir,
                                     meeting_ids=mids or None, boards=boards, since=since, redo=redo, flagged_only=flagged)
                return self._json(200, {"town": town.slug, "jobs": jobs})

        def _transcribe_review_get(self, u):
            from . import db, transcript_review as tr

            token = self.headers.get("x-api-token", "")
            if not settings.worker_api_token or not hmac.compare_digest(token, settings.worker_api_token):
                return self._json(401, {"error": "bad or missing x-api-token"})
            q = {k: v[0] for k, v in parse_qs(u.query).items()}
            town = towns.get(q.get("town", ""))
            if town is None:
                return self._json(400, {"error": f"unknown town; one of {list(towns)}"})
            try:
                with db.connect(settings.database_url) as conn:
                    if u.path == "/transcribe/outputs":
                        return self._json(200, {"outputs": tr.list_outputs(conn, town.slug, settings.data_dir),
                                                "orphans": tr.orphans(conn, town.slug, settings.data_dir)})
                    return self._json(200, tr.review(conn, town.slug, settings.data_dir, q.get("file", "")))
            except ValueError as e:
                return self._json(400, {"error": str(e)})

        def _transcribe_import(self, town, q):
            from . import db, enhanced_transcripts as et
            from .enrich import EnrichRunning, start_in_background

            size = int(self.headers.get("content-length") or 0)
            if not 0 < size <= MAX_TRANSCRIBE_IMPORT:
                return self._json(413 if size else 400, {"error": f"body must be 1 byte to {MAX_TRANSCRIBE_IMPORT // 1024 // 1024} MB"})
            raw = self.rfile.read(size)
            if self.headers.get("content-encoding", "").lower() == "gzip":
                try:
                    raw = gzip.decompress(raw)
                except OSError as e:
                    return self._json(400, {"error": f"bad gzip body: {e}"})
            try:
                body = json.loads(raw)
            except (UnicodeDecodeError, json.JSONDecodeError) as e:
                return self._json(400, {"error": f"invalid JSON: {e}"})
            if not isinstance(body, dict):
                return self._json(400, {"error": "JSON body must be an object"})
            out_payload = body if body.get("kind") == "transcribe-out" else body.get("out")
            names = None if body.get("kind") == "transcribe-out" else body.get("names")
            hints = None if body.get("kind") == "transcribe-out" else body.get("hints")
            try:
                with db.connect(settings.database_url) as conn:
                    res = et.import_one(conn, town.slug, settings.data_dir, out_payload, names=names, hints=hints)
            except ValueError as e:
                return self._json(400, {"error": str(e)})
            enrich_started = False
            if q.get("summarize") == "1" or body.get("summarize"):
                try:
                    start_in_background(settings, town, steps=["summaries", "match"], trigger="transcribe")
                    enrich_started = True
                except EnrichRunning:
                    pass
            self._json(200, {"ok": True, "imported": res, "enrich_started": enrich_started})

        def _ai(self, town, task):
            from .ai.pipeline import digest_step, summarize_step

            if task not in ("summarize", "digest"):
                return self._json(400, {"error": "task must be summarize or digest"})
            key = f"ai:{task}:{town.slug}"
            lock = _locks.setdefault(key, threading.Lock())
            if not lock.acquire(blocking=False):
                return self._json(409, {"error": f"{task} already running"})

            def go():
                try:
                    out = summarize_step(settings, town) if task == "summarize" else digest_step(settings, town)
                    log.info("%s for %s: %s", task, town.slug, out)
                except Exception:  # noqa: BLE001
                    log.exception("%s failed", task)
                finally:
                    lock.release()

            threading.Thread(target=go, daemon=True, name=key).start()
            self._json(202, {"started": True, "task": task, "town": town.slug})

    return Handler


def serve(settings: Settings, towns: dict[str, Town], scheduler: Scheduler | None, host="0.0.0.0", port=8077):
    httpd = ThreadingHTTPServer((host, port), make_handler(settings, towns, scheduler))
    log.info("worker API on %s:%d", host, port)
    httpd.serve_forever()
