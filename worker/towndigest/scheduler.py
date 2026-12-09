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
        jobs = []   # (town, cron, kind)
        for t in self.towns.values():
            jobs.append((t, t.schedule.ingest_cron, "ingest"))
            if t.schedule.digest_cron:
                jobs.append((t, t.schedule.digest_cron, "digest"))
        nexts = {}
        for t, cron, kind in jobs:
            nexts[(t.slug, kind)] = croniter(cron, datetime.now(ZoneInfo(t.timezone))).get_next(datetime)
            log.info("scheduler: %s next %s at %s", t.slug, kind, nexts[(t.slug, kind)].isoformat())
        while not self._stop.is_set():
            for t, cron, kind in jobs:
                now = datetime.now(ZoneInfo(t.timezone))
                if now >= nexts[(t.slug, kind)]:
                    nexts[(t.slug, kind)] = croniter(cron, now).get_next(datetime)
                    target = self._run if kind == "ingest" else self._digest
                    threading.Thread(target=target, args=(t,), daemon=True, name=f"{kind}-{t.slug}").start()
            self._stop.wait(30)

    def stop(self) -> None:
        self._stop.set()

    def _run(self, town: Town) -> None:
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
        try:
            # Enrichment after collection: summaries, topic matching and the daily score snapshot, as its own run.
            import os

            from .enrich import NIGHTLY, EnrichRunning, run_enrich
            steps = [s.strip() for s in os.environ.get("ENRICH_NIGHTLY_STEPS", ",".join(NIGHTLY)).split(",") if s.strip()]
            if steps:
                run_enrich(self.settings, town, steps=steps, trigger="schedule")
        except EnrichRunning:
            log.info("%s: skipped nightly enrichment, one is already running", town.slug)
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
