"""Editable schedules for the worker's timed runs (Admin → Schedule), and which instance runs them.

A town has a list of schedules, each with a name and a kind:
  collect  a collection: every source, or only `sources`
  enrich   chosen enrichment `steps` (enrich.STEPS, always in that order), AI and not
  digest   the weekly roll-up

When: mode "daily" (a time and days of the week), "cron" (any cron expression) or "after" (right after the schedule named
in `after` finishes; chains are fine, loops are refused). An optional one-time `next_at` replaces the regular times until
it: the schedule runs then, and the regular times pick up after it (so it can both bring a run forward and put one off).
Runs never overlap: one that comes due while another is going waits its turn (scheduler.py).

Stored as one JSON value in `app_settings` (key `schedules`): {runs_on, paused, schedules: [...]}. Before 2026-12-23 it held
exactly three jobs ({jobs: {collect, enrich, digest}}); `from_jobs` reads that shape (web twin `readSchedules` in
web/src/lib/schedule-shape.ts, keep in step), and the first save writes the new one. Defaults come from the town yaml
(`schedule:`) and ENRICH_NIGHTLY_STEPS until an editor saves.

System of record: with two copies of the site (say a laptop and a Docker host) only one should collect. Each worker
has a name (env INSTANCE_NAME, else the host name). `runs_on` = "*" lets every instance run its schedules (the old
behaviour); a name lets only that instance run them. The setting lives in the database, so a backup restored onto the
other copy still names the original, and the copy stays quiet. `paused` stops every schedule on every instance; the env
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
KINDS = ("collect", "enrich", "digest")
MODES = ("daily", "cron", "after")
NAMES = {"collect": "Daily collection", "enrich": "Enrichment", "digest": "Weekly digest"}
MAX_SCHEDULES = 20
_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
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
    steps = _nightly_steps()
    base = {"next_at": None, "after": None}
    return {
        "runs_on": "*",
        "paused": False,
        "schedules": [
            {**base, "id": "collect", "name": NAMES["collect"], "kind": "collect", "enabled": True, "sources": [],
             **_from_cron(town.schedule.ingest_cron)},
            {**base, "id": "enrich", "name": NAMES["enrich"], "kind": "enrich", "enabled": bool(steps), "mode": "after",
             "after": "collect", "time": "06:30", "days": list(range(7)), "cron": "30 6 * * *", "steps": steps},
            {**base, "id": "digest", "name": NAMES["digest"], "kind": "digest", "enabled": bool(digest),
             **_from_cron(digest or "0 8 * * 6")},
        ],
    }


def from_jobs(town: Town, jobs: dict) -> list[dict]:
    """The three fixed jobs of the old shape as schedules, saved values over the defaults."""
    out = []
    for s in defaults(town)["schedules"]:
        j = dict(jobs.get(s["id"]) or {})
        if j.get("mode") == "after_collect":
            j.update(mode="after", after="collect")
        elif j.get("mode"):
            j["after"] = None
        out.append({**s, **j})
    return out


def merged(town: Town, saved: dict | None) -> dict:
    out = defaults(town)
    saved = saved or {}
    for k in ("runs_on", "paused"):
        if k in saved:
            out[k] = saved[k]
    if isinstance(saved.get("schedules"), list):
        out["schedules"] = saved["schedules"]
    elif saved.get("jobs"):
        out["schedules"] = from_jobs(town, saved["jobs"])
    return out


def find(cfg: dict, sid: str) -> dict | None:
    return next((s for s in cfg["schedules"] if s["id"] == sid), None)


def followers(cfg: dict, sid: str) -> list[dict]:
    """The schedules to run right after this one finishes."""
    return [s for s in cfg["schedules"] if s["enabled"] and s["mode"] == "after" and s["after"] == sid]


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


def clear_next_at(conn, town: Town, sid: str, was: str) -> None:
    """After a one-time run fires: drop it, unless an editor changed it meanwhile."""
    with conn.transaction():
        row = conn.execute("SELECT value FROM app_settings WHERE town_slug=%s AND key=%s FOR UPDATE",
                           (town.slug, KEY)).fetchone()
        if not row:
            return
        cfg = merged(town, row["value"])
        s = find(cfg, sid)
        if s and s.get("next_at") == was:
            s["next_at"] = None
            conn.execute("UPDATE app_settings SET value=%s, updated_at=now() WHERE town_slug=%s AND key=%s",
                         (Jsonb(cfg), town.slug, KEY))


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
    """When the job runs next on its own timer (None: off, or only after another one)."""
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
    runs_on = str(cfg.get("runs_on", "*")).strip()
    if runs_on != "*" and not _NAME.match(runs_on):
        raise ScheduleError("runs_on: '*' or an instance name (letters, digits, . _ -)")
    items = cfg.get("schedules")
    if not isinstance(items, list) or not all(isinstance(s, dict) for s in items):
        raise ScheduleError("schedules: expected a list")
    if len(items) > MAX_SCHEDULES:
        raise ScheduleError(f"at most {MAX_SCHEDULES} schedules")
    out = [_validate_one(town, s) for s in items]
    names = {s["id"]: s["name"] for s in out}
    if len(names) != len(out):
        raise ScheduleError("two schedules have the same id")
    after = {s["id"]: s["after"] for s in out if s["mode"] == "after"}
    for sid, target in after.items():
        if target not in names:
            raise ScheduleError(f"{names[sid]}: the schedule it runs after no longer exists; choose another")
        seen, at = {sid}, target
        while at in after:
            if at in seen:
                raise ScheduleError(f"{names[sid]}: it would run after itself, through {names[target]}")
            seen.add(at)
            at = after[at]
    return {"runs_on": runs_on, "paused": bool(cfg.get("paused", False)), "schedules": out}


def _validate_one(town: Town, s: dict) -> dict:
    from .enrich import STEPS
    sid, kind = str(s.get("id") or ""), s.get("kind")
    if not _ID.match(sid):
        raise ScheduleError("id: lowercase letters, digits and - (at most 40)")
    if kind not in KINDS:
        raise ScheduleError(f"{sid}: kind must be one of {', '.join(KINDS)}")
    name = " ".join(str(s.get("name") or NAMES[kind]).split())[:60]
    mode = s.get("mode")
    if mode not in MODES:
        raise ScheduleError(f"{name}: mode must be one of {', '.join(MODES)}")
    time = str(s.get("time") or "06:00")
    if not _TIME.match(time):
        raise ScheduleError(f"{name}: time must be HH:MM (24-hour)")
    days = s.get("days") if s.get("days") is not None else list(range(7))
    if not isinstance(days, list) or not all(isinstance(d, int) and 0 <= d <= 6 for d in days):
        raise ScheduleError(f"{name}: days must be numbers 0 (Sunday) to 6")
    if mode == "daily" and not days:
        raise ScheduleError(f"{name}: choose at least one day")
    cron = str(s.get("cron") or "").strip()
    if mode == "cron" and not croniter.is_valid(cron):
        raise ScheduleError(f"{name}: '{cron}' is not a valid cron expression (minute hour day month weekday)")
    tz = ZoneInfo(town.timezone)
    next_at = s.get("next_at") or None
    if next_at:
        try:
            d = _parse_at(str(next_at), tz)
        except ValueError as e:
            raise ScheduleError(f"{name}: next run '{next_at}' is not a date and time") from e
        # A time already gone (a stale form, or one the other instance never cleared) is dropped.
        next_at = d.isoformat(timespec="minutes") if d > datetime.now(tz) - timedelta(minutes=1) else None
    enabled = bool(s.get("enabled"))
    out = {"id": sid, "name": name, "kind": kind, "enabled": enabled, "mode": mode,
           "after": str(s.get("after") or "") if mode == "after" else None, "time": time, "days": sorted(set(days)),
           "cron": cron or "0 6 * * *", "next_at": next_at if mode != "after" else None}
    if kind == "enrich":
        chosen = set(s.get("steps") or [])
        # A step this worker doesn't know (saved by a newer version) is kept, after the known ones, and warned about
        # (unknown_steps): dropping it here would delete it for good on the next save of any schedule.
        unknown = [str(x) for x in s.get("steps") or [] if x not in STEPS]
        if bad := next((x for x in unknown if not _ID.match(x)), None):
            raise ScheduleError(f"{name}: '{bad}' is not a step name")
        out["steps"] = [x for x in STEPS if x in chosen] + list(dict.fromkeys(unknown))
        if enabled and not out["steps"]:
            raise ScheduleError(f"{name}: choose at least one step")
    if kind == "collect":
        asked = [str(x) for x in s.get("sources") or []]
        out["sources"] = [x for x in source_ids(town) if x in asked]   # [] = every source
        if asked and not out["sources"]:
            raise ScheduleError(f"{name}: none of its sources exist any more; choose others")
    return out


def unknown_steps(sc: dict) -> list[str]:
    """Steps saved on a schedule that this worker doesn't have, so it skips them."""
    from .enrich import STEPS
    return [x for x in sc.get("steps") or [] if x not in STEPS]


def source_ids(town: Town) -> list[str]:
    return [s.id for s in town.sources if s.enabled]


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
    """What the admin page shows: the settings, this instance, and each schedule's next time."""
    cfg = load(conn, town)
    tz = ZoneInfo(town.timezone)
    now = datetime.now(tz)
    active, why = active_here(cfg)
    nexts = {}
    for sc in cfg["schedules"]:
        t = next_time(sc, tz, now)
        nexts[sc["id"]] = {"next": t.isoformat() if t else None,
                           "one_time": bool(t and sc.get("next_at") and _parse_at(sc["next_at"], tz) == t)}
    from .enrich import STEPS
    return {"settings": cfg, "instance": instance_name(), "instance_named": instance_name_is_set(),
            "env_off": env_off(), "active": active, "why": why, "timezone": town.timezone, "next": nexts,
            "enrich_steps": list(STEPS), "sources": source_ids(town)}
