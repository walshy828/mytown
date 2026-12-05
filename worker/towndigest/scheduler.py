"""Built-in scheduler (replaces n8n): runs each town's ingest on its own cron, in its own timezone."""
from __future__ import annotations

import logging
import threading
from datetime import datetime
from zoneinfo import ZoneInfo

from croniter import croniter

from . import notify
from .config import Settings, Town
from .runner import AlreadyRunning, run_town

log = logging.getLogger(__name__)


class Scheduler:
    def __init__(self, settings: Settings, towns: dict[str, Town]):
        self.settings = settings
        self.towns = towns
        self._stop = threading.Event()

    def next_runs(self) -> dict[str, str]:
        out = {}
        for slug, t in self.towns.items():
            now = datetime.now(ZoneInfo(t.timezone))
            out[slug] = croniter(t.schedule.ingest_cron, now).get_next(datetime).isoformat()
        return out

    def run_forever(self) -> None:
        nexts: dict[str, datetime] = {}
        for slug, t in self.towns.items():
            nexts[slug] = croniter(t.schedule.ingest_cron, datetime.now(ZoneInfo(t.timezone))).get_next(datetime)
            log.info("scheduler: %s next ingest at %s", slug, nexts[slug].isoformat())
        while not self._stop.is_set():
            for slug, t in self.towns.items():
                now = datetime.now(ZoneInfo(t.timezone))
                if now >= nexts[slug]:
                    nexts[slug] = croniter(t.schedule.ingest_cron, now).get_next(datetime)
                    threading.Thread(target=self._run, args=(t,), daemon=True, name=f"ingest-{slug}").start()
            self._stop.wait(30)

    def stop(self) -> None:
        self._stop.set()

    def _run(self, town: Town) -> None:
        try:
            run_town(self.settings, town, trigger="schedule")
        except AlreadyRunning:
            log.info("%s: skipped scheduled run, one is already running", town.slug)
        except Exception as e:  # noqa: BLE001
            log.exception("scheduled run failed for %s", town.slug)
            notify.send(self.settings, self.settings.ntfy_topic_alerts, f"{town.name}: run crashed: {e}",
                        title="Town Dashboard collect crashed", priority=4, tags=["rotating_light"])
