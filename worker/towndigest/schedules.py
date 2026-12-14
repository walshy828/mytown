"""Editable schedules for the worker's timed jobs (Admin → Schedule), and which instance runs them.

Jobs:
  collect  the daily collection (every source)
  enrich   enrichment (summaries, matching, ranking, ...): right after a scheduled collection, or on its own time
  digest   the weekly roll-up

Each job: enabled, mode ("daily": a time and days of the week; "cron": any cron expression; enrich also
"after_collect"), and an optional one-time `next_at`. `next_at` replaces the regular times until it: the job runs
then, and the regular schedule picks up after it (so it can both bring a run forward and put one off).

Stored as one JSON value in `app_settings` (key `schedules`). Defaults come from the town yaml (`schedule:`) and
ENRICH_NIGHTLY_STEPS until an editor saves.

System of record: with two copies of the site (say a laptop and a Docker host) only one should collect. Each worker
has a name (env INSTANCE_NAME, else the host name). `runs_on` = "*" lets every instance run its schedules (the old
behaviour); a name lets only that instance run them. The setting lives in the database, so a backup restored onto the
other copy still names the original, and the copy stays quiet. `paused` stops every job on every instance; the env
SCHEDULER=off stops this instance whatever the database says.
"""
from __future__ import annotations

import os
import re
import socket
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from croniter import croniter
from psycopg.types.json import Jsonb

from .config import Town

KEY = "schedules"
JOBS = ("collect", "enrich", "digest")
MODES = {"collect": ("daily", "cron"), "enrich": ("after_collect", "daily", "cron"), "digest": ("daily", "cron")}
_TIME = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$")
DAYS = ("sun", "mon", "tue", "wed", "thu", "fri", "sat")   # cron day numbers 0-6


class ScheduleError(ValueError):
    pass


def instance_name() -> str:
    return (os.environ.get("INSTANCE_NAME") or "").strip() or socket.gethostname()


def instance_name_is_set() -> bool:
    return bool((os.environ.get("INSTANCE_NAME") or "").strip())


def env_off() -> bool:
    return (os.environ.get("SCHEDULER") or "").strip().lower() in ("off", "0", "false", "no")


def _nightly_steps() -> list[str]:
    from .enrich import NIGHTLY, STEPS
    raw = os.environ.get("ENRICH_NIGHTLY_STEPS", ",".join(NIGHTLY))
    return [s for s in STEPS if s in {x.strip() for x in raw.split(",")}]


def _from_cron(cron: str) -> dict:
    """A yaml cron like '17 5 * * *' or '0 8 * * 6' as a daily job when it fits, else as cron."""
    parts = cron.split()
    if len(parts) == 5 and parts[0].isdigit() and parts[1].isdigit() and parts[2] == "*" and parts[3] == "*":
        dow = parts[4]
        days = list(range(7)) if dow == "*" else ([int(d) for d in dow.split(",")] if re.fullmatch(r"[0-6](,[0-6])*", dow) else None)
        if days is not None:
            return {"mode": "daily", "time": f"{int(parts[1]):02d}:{int(parts[0]):02d}", "days": days, "cron": cron}
    return {"mode": "cron", "time": "05:00", "days": list(range(7)), "cron": cron}


def defaults(town: Town) -> dict:
    digest = town.schedule.digest_cron
    return {
        "runs_on": "*",
        "paused": False,
        "jobs": {
            "collect": {"enabled": True, "next_at": None, **_from_cron(town.schedule.ingest_cron)},
            "enrich": {"enabled": bool(_nightly_steps()), "mode": "after_collect", "time": "06:30", "days": list(range(7)),
                       "cron": "30 6 * * *", "next_at": None, "steps": _nightly_steps()},
            "digest": {"enabled": bool(digest), "next_at": None, **_from_cron(digest or "0 8 * * 6")},
        },
    }


def merged(town: Town, saved: dict | None) -> dict:
    """Saved values over the defaults, job by job."""
    out = defaults(town)
    saved = saved or {}
    for k in ("runs_on", "paused"):
        if k in saved:
            out[k] = saved[k]
    for job in JOBS:
        out["jobs"][job].update((saved.get("jobs") or {}).get(job) or {})
    return out


def load(conn, town: Town) -> dict:
    row = conn.execute("SELECT value FROM app_settings WHERE town_slug=%s AND key=%s", (town.slug, KEY)).fetchone()
    return merged(town, row["value"] if row else None)


def save(conn, town: Town, cfg: dict) -> dict:
    cfg = validate(town, cfg)
    conn.execute(
        """INSERT INTO app_settings (town_slug, key, value) VALUES (%s,%s,%s)
           ON CONFLICT (town_slug, key) DO UPDATE SET value=excluded.value, updated_at=now()""",
        (town.slug, KEY, Jsonb(cfg)))
    conn.commit()
    return cfg


def clear_next_at(conn, town: Town, job: str, was: str) -> None:
    """After a one-time run fires: drop it, unless an editor changed it meanwhile."""
    with conn.transaction():
        row = conn.execute("SELECT value FROM app_settings WHERE town_slug=%s AND key=%s FOR UPDATE",
                           (town.slug, KEY)).fetchone()
        if not row:
            return
        value = row["value"]
        jc = (value.get("jobs") or {}).get(job) or {}
        if jc.get("next_at") == was:
            jc["next_at"] = None
            conn.execute("UPDATE app_settings SET value=%s, updated_at=now() WHERE town_slug=%s AND key=%s",
                         (Jsonb(value), town.slug, KEY))


def cron_for(jc: dict) -> str | None:
    if jc.get("mode") == "daily":
        h, m = jc["time"].split(":")
        days = sorted(set(jc.get("days") or []))
        return f"{int(m)} {int(h)} * * {'*' if len(days) == 7 else ','.join(map(str, days))}"
    if jc.get("mode") == "cron":
        return jc.get("cron")
    return None


def _parse_at(s: str | None, tz: ZoneInfo) -> datetime | None:
    if not s:
        return None
    d = datetime.fromisoformat(s)
    return d.replace(tzinfo=tz) if d.tzinfo is None else d.astimezone(tz)


def next_time(jc: dict, tz: ZoneInfo, now: datetime) -> datetime | None:
    """When the job runs next on its own timer (None: off, or only after a collection)."""
    if not jc.get("enabled"):
        return None
    at = _parse_at(jc.get("next_at"), tz)
    if at and at > now:
        return at
    cron = cron_for(jc)
    return croniter(cron, now).get_next(datetime) if cron else None


def validate(town: Town, cfg: Any) -> dict:
    if not isinstance(cfg, dict):
        raise ScheduleError("expected an object")
    from .enrich import STEPS
    runs_on = str(cfg.get("runs_on", "*")).strip()
    if runs_on != "*" and not _NAME.match(runs_on):
        raise ScheduleError("runs_on: '*' or an instance name (letters, digits, . _ -)")
    out = {"runs_on": runs_on, "paused": bool(cfg.get("paused", False)), "jobs": {}}
    tz = ZoneInfo(town.timezone)
    base = defaults(town)["jobs"]
    for job in JOBS:
        jc = {**base[job], **((cfg.get("jobs") or {}).get(job) or {})}
        mode = jc.get("mode")
        if mode not in MODES[job]:
            raise ScheduleError(f"{job}: mode must be one of {', '.join(MODES[job])}")
        if not _TIME.match(str(jc.get("time", ""))):
            raise ScheduleError(f"{job}: time must be HH:MM (24-hour)")
        days = jc.get("days") or []
        if not isinstance(days, list) or not all(isinstance(d, int) and 0 <= d <= 6 for d in days):
            raise ScheduleError(f"{job}: days must be numbers 0 (Sunday) to 6")
        if mode == "daily" and not days:
            raise ScheduleError(f"{job}: choose at least one day")
        cron = str(jc.get("cron") or "").strip()
        if mode == "cron" and not croniter.is_valid(cron):
            raise ScheduleError(f"{job}: '{cron}' is not a valid cron expression (minute hour day month weekday)")
        next_at = jc.get("next_at") or None
        if next_at:
            try:
                d = _parse_at(str(next_at), tz)
            except ValueError as e:
                raise ScheduleError(f"{job}: next run '{next_at}' is not a date and time") from e
            # A time already gone (a stale form, or one the other instance never cleared) is dropped.
            next_at = d.isoformat(timespec="minutes") if d > datetime.now(tz) - timedelta(minutes=1) else None
        item = {"enabled": bool(jc.get("enabled")), "mode": mode, "time": jc["time"], "days": sorted(set(days)),
                "cron": cron or base[job]["cron"], "next_at": next_at}
        if job == "enrich":
            steps = [s for s in STEPS if s in set(jc.get("steps") or [])]
            if item["enabled"] and not steps:
                raise ScheduleError("enrich: choose at least one step")
            item["steps"] = steps
        out["jobs"][job] = item
    return out


def active_here(cfg: dict) -> tuple[bool, str]:
    """Whether this instance runs the timed jobs, and why (plain words for the admin page)."""
    me = instance_name()
    if env_off():
        return False, "SCHEDULER=off is set for this worker, so it never runs timed jobs."
    if cfg.get("paused"):
        return False, "Every schedule is paused."
    runs_on = cfg.get("runs_on", "*")
    if runs_on == "*":
        return True, "Every instance runs these schedules."
    if runs_on == me:
        return True, f"This instance ({me}) is the system of record."
    return False, f"Only {runs_on} runs these schedules; this instance is {me}."


def status(conn, town: Town) -> dict:
    """What the admin page shows: the settings, this instance, and each job's next time."""
    cfg = load(conn, town)
    tz = ZoneInfo(town.timezone)
    now = datetime.now(tz)
    active, why = active_here(cfg)
    nexts = {}
    for job in JOBS:
        jc = cfg["jobs"][job]
        t = next_time(jc, tz, now)
        nexts[job] = {"next": t.isoformat() if t else None, "one_time": bool(t and jc.get("next_at") and
                                                                            _parse_at(jc["next_at"], tz) == t)}
    from .enrich import STEPS
    return {"settings": cfg, "instance": instance_name(), "instance_named": instance_name_is_set(),
            "env_off": env_off(), "active": active, "why": why, "timezone": town.timezone, "jobs": nexts,
            "enrich_steps": list(STEPS)}
