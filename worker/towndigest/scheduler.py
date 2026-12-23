"""Built-in scheduler (replaces n8n): runs each town's schedules in the town's timezone.

The times live in the database (towndigest.schedules, Admin → Schedule) and are read again every 30 seconds, so a
change in Admin applies without a restart. Only the instance the settings name (or every instance, `runs_on: "*"`)
runs them.

Scheduled runs of a town go one at a time, in the order they came due. One that comes due while another is going, or while a
run started by hand holds the lock, waits (up to MAX_WAIT) instead of being skipped. A schedule set to run after another
goes next when that one finishes. The line is in memory: a worker restart empties it, and the regular times carry on.
"""
from __future__ import annotations

import json
import logging
import threading
import time
from collections import deque
from datetime import datetime
from zoneinfo import ZoneInfo

from . import db, notify, schedules
from .config import Settings, Town
from .enrich import EnrichRunning, run_enrich
from .runner import AlreadyRunning, run_town

log = logging.getLogger(__name__)

TICK = 30
MAX_WAIT = 4 * 3600      # seconds a due run waits for another before it is given up on (with an alert)
WAIT_STEP = 20


class Scheduler:
    def __init__(self, settings: Settings, towns: dict[str, Town]):
        self.settings = settings
        self.towns = towns
        self._stop = threading.Event()
        self._line: dict[str, deque[str]] = {}          # town -> ids of the schedules waiting their turn
        self._busy: dict[str, str | None] = {}          # town -> id of the one running
        self._guard = threading.Lock()
        self._state: dict[tuple[str, str], dict] = {}   # (town, schedule id) -> {"sig": settings seen, "next": datetime | None}

    def next_runs(self) -> dict[str, str]:
        """The next collection per town (for /health), from the saved schedule."""
        out = {}
        try:
            with db.connect(self.settings.database_url) as conn:
                for slug, t in self.towns.items():
                    cfg = schedules.load(conn, t)
                    if schedules.active_here(cfg)[0]:
                        tz = ZoneInfo(t.timezone)
                        times = [n for s in cfg["schedules"] if s["kind"] == "collect"
                                 if (n := schedules.next_time(s, tz, datetime.now(tz)))]
                        if times:
                            out[slug] = min(times).isoformat()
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
        """Put every schedule whose time has come in line. Returns the (town, schedule id) pairs (tests use it)."""
        started = []
        with db.connect(self.settings.database_url) as conn:
            for t in self.towns.values():
                cfg = schedules.load(conn, t)
                conn.commit()
                active, why = schedules.active_here(cfg)
                tz = ZoneInfo(t.timezone)
                at = (now or datetime.now(tz)).astimezone(tz)
                for sc in cfg["schedules"]:
                    key = (t.slug, sc["id"])
                    sig = json.dumps(sc, sort_keys=True)
                    st = self._state.get(key)
                    if st is None or st["sig"] != sig:
                        st = {"sig": sig, "next": schedules.next_time(sc, tz, at)}
                        self._state[key] = st
                        log.info("scheduler: %s %s next at %s", t.slug, sc["name"], st["next"].isoformat() if st["next"] else "—")
                    if st["next"] is None or at < st["next"]:
                        continue
                    if active:
                        self._start(t, sc["id"])
                        started.append(key)
                        if sc.get("next_at"):
                            schedules.clear_next_at(conn, t, sc["id"], sc["next_at"])
                            conn.commit()
                    else:
                        log.info("scheduler: %s %s due, not run here: %s", t.slug, sc["name"], why)
                    st["next"] = schedules.next_time({**sc, "next_at": None}, tz, at)
                ids = {sc["id"] for sc in cfg["schedules"]}
                for key in [k for k in self._state if k[0] == t.slug and k[1] not in ids]:
                    del self._state[key]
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

    def _start(self, town: Town, sid: str, *, first: bool = False) -> None:
        """Put a schedule in the town's line (once: a second due time while it waits changes nothing)."""
        with self._guard:
            line = self._line.setdefault(town.slug, deque())
            if sid in line:
                return
            line.appendleft(sid) if first else line.append(sid)
            if town.slug in self._busy:
                log.info("scheduler: %s %s waits its turn", town.slug, sid)
                return
            self._busy[town.slug] = None
        threading.Thread(target=self._work, args=(town,), daemon=True, name=f"schedule-{town.slug}").start()

    def _work(self, town: Town) -> None:
        """Run what is in line, one at a time, until it is empty."""
        while True:
            with self._guard:
                line = self._line[town.slug]
                if not line or self._stop.is_set():
                    self._busy.pop(town.slug, None)
                    return
                sid = self._busy[town.slug] = line.popleft()
            try:
                self._run_one(town, sid)
            except Exception:  # noqa: BLE001  (one broken run must not end the line)
                log.exception("scheduler: %s %s failed", town.slug, sid)

    def _config(self, town: Town, sid: str) -> tuple[dict, dict | None]:
        """The settings as they are now, and the schedule if it should still run here (it may have changed while it waited)."""
        with db.connect(self.settings.database_url) as conn:
            cfg = schedules.load(conn, town)
        sc = schedules.find(cfg, sid)
        return cfg, sc if sc and sc["enabled"] and schedules.active_here(cfg)[0] else None

    def _run_one(self, town: Town, sid: str) -> None:
        run = {"collect": self._collect, "enrich": self._enrich, "digest": self._digest}
        began = time.monotonic()
        while True:
            _, sc = self._config(town, sid)
            if sc is None:
                log.info("scheduler: %s %s was turned off while it waited", town.slug, sid)
                return
            try:
                ok = run[sc["kind"]](town, sc)
                break
            except (AlreadyRunning, EnrichRunning):     # started by hand, or by the CLI or MCP server
                if time.monotonic() - began > MAX_WAIT:
                    notify.send(self.settings, self.settings.ntfy_topic_alerts,
                                f"{town.name}: '{sc['name']}' waited {MAX_WAIT // 3600} hours for another run and was skipped.",
                                title="Town Dashboard scheduled run skipped", priority=4, tags=["hourglass"])
                    return
                if self._stop.wait(WAIT_STEP):
                    return
        if ok:
            cfg, _ = self._config(town, sid)
            if schedules.active_here(cfg)[0]:
                for f in reversed(schedules.followers(cfg, sid)):
                    self._start(town, f["id"], first=True)

    def stop(self) -> None:
        self._stop.set()

    # Each returns whether what follows it should run, and raises AlreadyRunning / EnrichRunning to be tried again.

    def _collect(self, town: Town, sc: dict) -> bool:
        ids = [x for x in sc.get("sources") or [] if x in schedules.source_ids(town)]
        if sc.get("sources") and not ids:       # an empty list would mean every source
            log.warning("scheduler: %s: none of its sources exist any more", sc["name"])
            return False
        try:
            run_town(self.settings, town, trigger="schedule", sources=ids or None, label=sc["name"], schedule=sc["id"])
        except AlreadyRunning:
            raise
        except Exception as e:  # noqa: BLE001
            log.exception("scheduled run failed for %s", town.slug)
            notify.send(self.settings, self.settings.ntfy_topic_alerts, f"{town.name}: run crashed: {e}",
                        title="Town Dashboard collect crashed", priority=4, tags=["rotating_light"])
            return False
        return True

    def _enrich(self, town: Town, sc: dict) -> bool:
        try:
            run_enrich(self.settings, town, steps=sc["steps"], trigger="schedule", label=sc["name"], schedule=sc["id"])
        except EnrichRunning:
            raise
        except Exception as e:  # noqa: BLE001
            log.exception("enrichment failed for %s", town.slug)
            notify.send(self.settings, self.settings.ntfy_topic_alerts, f"{town.name}: '{sc['name']}' crashed: {e}",
                        title="Town Dashboard AI step crashed", priority=4, tags=["robot"])
            return False
        return True

    def _digest(self, town: Town, sc: dict) -> bool:
        try:
            from .ai.pipeline import digest_step
            log.info("%s for %s: %s", sc["name"], town.slug, digest_step(self.settings, town))
        except Exception:  # noqa: BLE001
            log.exception("digest failed for %s", town.slug)
            return False
        return True
