"""Editable schedules (Admin → Schedule): defaults, validation, next times, the system-of-record rule, the tick."""
from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from http.server import ThreadingHTTPServer
from zoneinfo import ZoneInfo

import pytest
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db, schedules
from towndigest.api import make_handler
from towndigest.config import load_town
from towndigest.scheduler import Scheduler

TZ = ZoneInfo("America/New_York")
TOKEN = "test-token-schedules"


@pytest.fixture
def town():
    return load_town(ROOT / "towns" / "southborough-ma.yaml")


def test_defaults_come_from_the_yaml(town):
    d = schedules.defaults(town)
    assert d["runs_on"] == "*" and not d["paused"]
    c = d["jobs"]["collect"]
    assert (c["mode"], c["time"], c["days"]) == ("daily", "05:17", list(range(7)))
    g = d["jobs"]["digest"]
    assert (g["mode"], g["time"], g["days"]) == ("daily", "08:00", [6])
    assert d["jobs"]["enrich"]["mode"] == "after_collect" and "summaries" in d["jobs"]["enrich"]["steps"]


def test_next_time_daily_cron_and_one_time():
    now = datetime(2026, 12, 14, 9, 0, tzinfo=TZ)   # a Monday
    daily = {"enabled": True, "mode": "daily", "time": "05:17", "days": [1, 3], "cron": "", "next_at": None}
    assert schedules.next_time(daily, TZ, now) == datetime(2026, 12, 16, 5, 17, tzinfo=TZ)
    assert schedules.next_time({**daily, "enabled": False}, TZ, now) is None
    assert schedules.next_time({**daily, "mode": "cron", "cron": "0 */6 * * *"}, TZ, now) == datetime(2026, 12, 14, 12, 0, tzinfo=TZ)
    # A one-time run replaces the regular times until it, earlier or later.
    later = {**daily, "next_at": "2026-12-20T07:00"}
    assert schedules.next_time(later, TZ, now) == datetime(2026, 12, 20, 7, 0, tzinfo=TZ)
    gone = {**daily, "next_at": "2026-12-13T07:00"}
    assert schedules.next_time(gone, TZ, now) == datetime(2026, 12, 16, 5, 17, tzinfo=TZ)
    assert schedules.next_time({"enabled": True, "mode": "after_collect"}, TZ, now) is None


def test_validate_rejects_bad_input(town):
    ok = schedules.defaults(town)
    with pytest.raises(schedules.ScheduleError, match="HH:MM"):
        schedules.validate(town, {**ok, "jobs": {"collect": {"time": "25:00"}}})
    with pytest.raises(schedules.ScheduleError, match="cron"):
        schedules.validate(town, {**ok, "jobs": {"collect": {"mode": "cron", "cron": "every day"}}})
    with pytest.raises(schedules.ScheduleError, match="mode"):
        schedules.validate(town, {**ok, "jobs": {"collect": {"mode": "after_collect"}}})
    with pytest.raises(schedules.ScheduleError, match="at least one day"):
        schedules.validate(town, {**ok, "jobs": {"digest": {"days": []}}})
    with pytest.raises(schedules.ScheduleError, match="step"):
        schedules.validate(town, {**ok, "jobs": {"enrich": {"enabled": True, "steps": []}}})
    with pytest.raises(schedules.ScheduleError, match="runs_on"):
        schedules.validate(town, {**ok, "runs_on": "bad name!"})
    past = (datetime.now(TZ) - timedelta(days=1)).isoformat(timespec="minutes")
    assert schedules.validate(town, {**ok, "jobs": {"collect": {"next_at": past}}})["jobs"]["collect"]["next_at"] is None


def test_system_of_record(monkeypatch):
    monkeypatch.setenv("INSTANCE_NAME", "nas")
    monkeypatch.delenv("SCHEDULER", raising=False)
    assert schedules.active_here({"runs_on": "*"})[0]
    assert schedules.active_here({"runs_on": "nas"})[0]
    active, why = schedules.active_here({"runs_on": "laptop"})
    assert not active and "laptop" in why
    assert not schedules.active_here({"runs_on": "nas", "paused": True})[0]
    monkeypatch.setenv("SCHEDULER", "off")
    assert not schedules.active_here({"runs_on": "*"})[0]


def test_tick_fires_due_jobs_only_on_the_system_of_record(settings, town, monkeypatch):  # noqa: F811
    monkeypatch.setenv("INSTANCE_NAME", "nas")
    monkeypatch.delenv("SCHEDULER", raising=False)
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        cfg = schedules.defaults(town)
        cfg["jobs"]["collect"]["next_at"] = (datetime.now(TZ) + timedelta(hours=1)).isoformat(timespec="minutes")
        cfg["jobs"]["digest"]["enabled"] = False
        cfg["runs_on"] = "laptop"
        schedules.save(conn, town, cfg)

    s = Scheduler(settings, {town.slug: town})
    fired = []
    monkeypatch.setattr(s, "_start", lambda t, job, cfg: fired.append(job))
    now = datetime.now(TZ)
    assert s.tick(now) == []                                   # first look: learns the times
    assert s.tick(now + timedelta(hours=1, minutes=1)) == []   # due, but this instance is not the system of record
    assert fired == []

    with db.connect(settings.database_url) as conn:
        cfg = schedules.load(conn, town)
        at = (now + timedelta(hours=2)).isoformat(timespec="minutes")
        cfg["runs_on"], cfg["jobs"]["collect"]["next_at"] = "nas", at
        schedules.save(conn, town, cfg)
    s.tick(now + timedelta(hours=1, minutes=2))                 # sees the change
    assert s.tick(now + timedelta(hours=2, minutes=1)) == [(town.slug, "collect")]
    with db.connect(settings.database_url) as conn:              # the one-time run is used up
        assert schedules.load(conn, town)["jobs"]["collect"]["next_at"] is None
    assert fired == ["collect"]


def _call(port, method, body=None):
    req = urllib.request.Request(f"http://127.0.0.1:{port}/schedules?town=southborough-ma", method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"x-api-token": TOKEN, "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_api_reads_and_saves(settings, town, monkeypatch):  # noqa: F811
    monkeypatch.setenv("INSTANCE_NAME", "laptop")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
    s = settings.model_copy(update={"worker_api_token": TOKEN})
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(s, {town.slug: town}, None))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    port = httpd.server_address[1]
    try:
        code, out = _call(port, "GET")
        assert code == 200 and out["instance"] == "laptop" and out["active"]
        assert out["jobs"]["collect"]["next"]
        cfg = out["settings"]
        cfg["runs_on"] = "laptop"
        cfg["jobs"]["collect"].update(mode="daily", time="06:45", days=[1, 2, 3, 4, 5])
        code, out = _call(port, "POST", cfg)
        assert code == 200, out
        assert out["settings"]["jobs"]["collect"]["time"] == "06:45" and "system of record" in out["why"]
        code, out = _call(port, "POST", {**cfg, "runs_on": "nas"})
        assert code == 200 and not out["active"]
        code, out = _call(port, "POST", {**cfg, "jobs": {"collect": {"time": "6pm"}}})
        assert code == 400 and "HH:MM" in out["error"]
    finally:
        httpd.shutdown()
