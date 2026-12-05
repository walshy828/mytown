"""Tiny HTTP API for the web app's admin page (Run now / Backfill) and health checks.

  GET  /health                         -> {"ok": true, "next_runs": {...}}
  POST /run?town=<slug>&since_days=&ahead_days=&sources=a,b&trigger=manual|backfill
  POST /ai?town=<slug>&task=summarize|digest
       header x-api-token: WORKER_API_TOKEN      -> 202 {"started": true}

Runs happen in a background thread; results land in the `runs` table.
"""
from __future__ import annotations

import hmac
import json
import logging
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from .config import Settings, Town
from .runner import AlreadyRunning, _locks, run_town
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
            if urlsplit(self.path).path == "/health":
                self._json(200, {"ok": True, "towns": list(towns),
                                 "running": [s for s, lk in _locks.items() if lk.locked()],
                                 "next_runs": scheduler.next_runs() if scheduler else {}})
            else:
                self._json(404, {"error": "not found"})

        def do_POST(self):
            u = urlsplit(self.path)
            if u.path not in ("/run", "/ai"):
                return self._json(404, {"error": "not found"})
            token = self.headers.get("x-api-token", "")
            if not settings.worker_api_token or not hmac.compare_digest(token, settings.worker_api_token):
                return self._json(401, {"error": "bad or missing x-api-token"})
            q = {k: v[0] for k, v in parse_qs(u.query).items()}
            town = towns.get(q.get("town", ""))
            if town is None:
                return self._json(400, {"error": f"unknown town; one of {list(towns)}"})
            if u.path == "/ai":
                return self._ai(town, q.get("task", "summarize"))
            lock = _locks.get(town.slug)
            if lock and lock.locked():
                return self._json(409, {"error": "a run is already in progress"})
            kwargs = dict(
                trigger=q.get("trigger", "manual") if q.get("trigger") in ("manual", "backfill") else "manual",
                sources=[s for s in q.get("sources", "").split(",") if s] or None,
                since_days=int(q["since_days"]) if q.get("since_days") else None,
                ahead_days=int(q["ahead_days"]) if q.get("ahead_days") else None,
            )

            def go():
                try:
                    run_town(settings, town, **kwargs)
                except AlreadyRunning:
                    pass
                except Exception:  # noqa: BLE001
                    log.exception("manual run failed")

            threading.Thread(target=go, daemon=True, name=f"manual-{town.slug}").start()
            self._json(202, {"started": True, "town": town.slug, **kwargs})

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
