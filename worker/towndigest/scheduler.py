"""Built-in scheduler (replaces n8n): runs each town's timed jobs in the town's timezone.

The times live in the database (towndigest.schedules, Admin → Schedule) and are read again every 30 seconds, so a
change in Admin applies without a restart. Only the instance the settings name (or every instance, `runs_on: "*"`)
runs them.
"""
from __future__ import annotations

import json
import logging
import threading
from datetime import datetime
from zoneinfo import ZoneInfo

from . import db, notify, schedules
from .config import Settings, Town
from .runner import AlreadyRunning, run_town

log = logging.getLogger(__name__)

TICK = 30


class Scheduler:
    def __init__(self, settings: Settings, towns: dict[str, Town]):
        self.settings = settings
        self.towns = towns
        self._stop = threading.Event()
        self._state: dict[tuple[str, str], dict] = {}   # (town, job) -> {"sig": settings seen, "next": datetime | None}

    def next_runs(self) -> dict[str, str]:
        """The next collection per town (for /health), from the saved schedule."""
        out = {}
        try:
            with db.connect(self.settings.database_url) as conn:
                for slug, t in self.towns.items():
                    cfg = schedules.load(conn, t)
                    if schedules.active_here(cfg)[0]:
                        n = schedules.next_time(cfg["jobs"]["collect"], ZoneInfo(t.timezone), datetime.now(ZoneInfo(t.timezone)))
                        if n:
                            out[slug] = n.isoformat()
        except Exception:  # noqa: BLE001
            log.exception("scheduler: could not read schedules")
        return out

    def run_forever(self) -> None:
        log.info("scheduler: started as instance %s", schedules.instance_name())
        while not self._stop.is_set():
            try:
                self.tick()
                self.drain_youtube()
            except Exception:  # noqa: BLE001  (a database hiccup must not end the scheduler)
                log.exception("scheduler: tick failed")
            self._stop.wait(TICK)

    def tick(self, now: datetime | None = None) -> list[tuple[str, str]]:
        """Fire every job whose time has come. Returns the (town, job) pairs started (tests use it)."""
        started = []
        with db.connect(self.settings.database_url) as conn:
            for t in self.towns.values():
                cfg = schedules.load(conn, t)
                conn.commit()
                active, why = schedules.active_here(cfg)
                tz = ZoneInfo(t.timezone)
                at = (now or datetime.now(tz)).astimezone(tz)
                for job in schedules.JOBS:
                    jc = cfg["jobs"][job]
                    sig = json.dumps(jc, sort_keys=True)
                    st = self._state.get((t.slug, job))
                    if st is None or st["sig"] != sig:
                        st = {"sig": sig, "next": schedules.next_time(jc, tz, at)}
                        self._state[(t.slug, job)] = st
                        log.info("scheduler: %s %s next at %s", t.slug, job, st["next"].isoformat() if st["next"] else "—")
                    if st["next"] is None or at < st["next"]:
                        continue
                    if active:
                        self._start(t, job, cfg)
                        started.append((t.slug, job))
                        if jc.get("next_at"):
                            schedules.clear_next_at(conn, t, job, jc["next_at"])
                            conn.commit()
                    else:
                        log.info("scheduler: %s %s due, not run here: %s", t.slug, job, why)
                    after = {**jc, "next_at": None}
                    st["next"] = schedules.next_time(after, tz, at)
        return started

    def drain_youtube(self) -> list[str]:
        """Start a queue run for each town with videos waiting, unless YouTube is cooling down, a run that asks YouTube is
        going, or the last one started under QUEUE_EVERY_MIN ago. Returns the towns started."""
        from .youtube_queue import QUEUE_EVERY_MIN, cooldown, rank_waiting, waiting

        started = []
        with db.connect(self.settings.database_url) as conn:
            for t in self.towns.values():
                if not schedules.active_here(schedules.load(conn, t))[0] or cooldown(conn, t.slug):
                    continue
                channels = [s.id for s in t.sources if s.type == "youtube_channel"]
                busy = conn.execute(
                    """SELECT 1 FROM runs WHERE town_slug=%s AND (
                         (status='running' AND sources && %s::text[] AND started_at > now() - interval '3 hours')
                         OR (trigger='queue' AND started_at > now() - make_interval(mins => %s))) LIMIT 1""",
                    (t.slug, channels, QUEUE_EVERY_MIN)).fetchone()
                if busy:
                    continue
                rows = rank_waiting(conn, t, waiting(conn, t.slug))
                if not rows:
                    continue
                threading.Thread(target=self._drain, args=(t, rows[0]["source_id"]), daemon=True,
                                 name=f"youtube-queue-{t.slug}").start()
                started.append(t.slug)
        return started

    def _drain(self, town: Town, source_id: str) -> None:
        try:
            # Its own lock: the daily collection must never be skipped because the queue was busy.
            run_town(self.settings, town, trigger="queue", sources=[source_id], drain=True,
                     lock_key=f"{town.slug}:youtube")
        except AlreadyRunning:
            pass
        except Exception:  # noqa: BLE001
            log.exception("youtube queue run failed for %s", town.slug)

    def _start(self, town: Town, job: str, cfg: dict) -> None:
        target = {"collect": self._collect, "enrich": self._enrich, "digest": self._digest}[job]
        threading.Thread(target=target, args=(town,), daemon=True, name=f"{job}-{town.slug}").start()

    def stop(self) -> None:
        self._stop.set()

    def _collect(self, town: Town) -> None:
        try:
            run_town(self.settings, town, trigger="schedule")
        except AlreadyRunning:
            log.info("%s: skipped scheduled run, one is already running", town.slug)
            return
        except Exception as e:  # noqa: BLE001
            log.exception("scheduled run failed for %s", town.slug)
            notify.send(self.settings, self.settings.ntfy_topic_alerts, f"{town.name}: run crashed: {e}",
                        title="Town Dashboard collect crashed", priority=4, tags=["rotating_light"])
            return
        # Enrichment right after collection when it is set to follow it (read again: it may have changed meanwhile).
        with db.connect(self.settings.database_url) as conn:
            cfg = schedules.load(conn, town)
        jc = cfg["jobs"]["enrich"]
        if jc.get("enabled") and jc.get("mode") == "after_collect" and schedules.active_here(cfg)[0]:
            self._enrich(town)

    def _enrich(self, town: Town) -> None:
        from .enrich import EnrichRunning, run_enrich
        try:
            with db.connect(self.settings.database_url) as conn:
                steps = schedules.load(conn, town)["jobs"]["enrich"].get("steps") or []
            if steps:
                run_enrich(self.settings, town, steps=steps, trigger="schedule")
        except EnrichRunning:
            log.info("%s: skipped scheduled enrichment, one is already running", town.slug)
        except Exception as e:  # noqa: BLE001
            log.exception("enrichment failed for %s", town.slug)
            notify.send(self.settings, self.settings.ntfy_topic_alerts, f"{town.name}: enrichment crashed: {e}",
                        title="Town Dashboard AI step crashed", priority=4, tags=["robot"])

    def _digest(self, town: Town) -> None:
        try:
            from .ai.pipeline import digest_step
            log.info("weekly digest for %s: %s", town.slug, digest_step(self.settings, town))
        except Exception:  # noqa: BLE001
            log.exception("digest failed for %s", town.slug)
