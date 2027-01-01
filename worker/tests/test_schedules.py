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
from towndigest.enrich import EnrichRunning, run_enrich
from towndigest.scheduler import Scheduler

TZ = ZoneInfo("America/New_York")
TOKEN = "test-token-schedules"


@pytest.fixture
def town():
    return load_town(ROOT / "towns" / "southborough-ma.yaml")


def test_defaults_come_from_the_yaml(town):
    d = schedules.defaults(town)
    assert d["runs_on"] == "*" and not d["paused"]
    c = schedules.find(d, "collect")
    assert (c["mode"], c["time"], c["days"]) == ("daily", "05:17", list(range(7)))
    g = schedules.find(d, "digest")
    assert (g["mode"], g["time"], g["days"]) == ("daily", "08:00", [6])
    e = schedules.find(d, "enrich")
    assert (e["mode"], e["after"]) == ("after", "collect") and "summaries" in e["steps"]
    assert schedules.followers(d, "collect") == [e]
    schedules.validate(town, d)


def test_old_three_job_settings_are_read(town):
    old = {"runs_on": "nas", "jobs": {
        "collect": {"enabled": True, "mode": "daily", "time": "04:15", "days": [1, 2], "cron": "17 5 * * *", "next_at": None},
        "enrich": {"enabled": True, "mode": "after_collect", "steps": ["match", "rank"]},
        "digest": {"enabled": False}}}
    cfg = schedules.merged(town, old)
    assert cfg["runs_on"] == "nas" and [s["id"] for s in cfg["schedules"]] == ["collect", "enrich", "digest"]
    c, e, g = cfg["schedules"]
    assert (c["time"], c["days"]) == ("04:15", [1, 2]) and not g["enabled"]
    assert (e["mode"], e["after"], e["steps"]) == ("after", "collect", ["match", "rank"])
    own = schedules.merged(town, {"jobs": {"enrich": {"mode": "daily", "time": "07:00"}}})
    assert schedules.find(own, "enrich")["mode"] == "daily" and schedules.find(own, "enrich")["after"] is None
    assert schedules.merged(town, schedules.validate(town, cfg)) == schedules.validate(town, cfg)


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
    assert schedules.next_time({"enabled": True, "mode": "after", "after": "collect"}, TZ, now) is None


def _with(cfg, sid, **changes):
    return {**cfg, "schedules": [{**x, **changes} if x["id"] == sid else x for x in cfg["schedules"]]}


def test_validate_rejects_bad_input(town):
    ok = schedules.defaults(town)
    for sid, changes, msg in [
        ("collect", {"time": "25:00"}, "HH:MM"), ("collect", {"mode": "cron", "cron": "every day"}, "cron"),
        ("collect", {"mode": "hourly"}, "mode"), ("digest", {"days": []}, "at least one day"),
        ("enrich", {"steps": []}, "step"), ("enrich", {"after": "gone"}, "no longer exists"),
        ("enrich", {"after": "enrich"}, "after itself"), ("collect", {"mode": "after", "after": "enrich"}, "after itself"),
        ("collect", {"sources": ["nope"]}, "sources"), ("collect", {"id": "Bad id"}, "id"), ("collect", {"kind": "x"}, "kind"),
        ("collect", {"id": "digest"}, "same id"),
    ]:
        with pytest.raises(schedules.ScheduleError, match=msg):
            schedules.validate(town, _with(ok, sid, **changes))
    with pytest.raises(schedules.ScheduleError, match="runs_on"):
        schedules.validate(town, {**ok, "runs_on": "bad name!"})
    past = (datetime.now(TZ) - timedelta(days=1)).isoformat(timespec="minutes")
    assert schedules.find(schedules.validate(town, _with(ok, "collect", next_at=past)), "collect")["next_at"] is None


def test_several_enrichment_schedules_with_their_own_steps(town):
    cfg = schedules.defaults(town)
    cfg["schedules"] += [
        {"id": "sort", "name": "Sort and download", "kind": "enrich", "enabled": True, "mode": "after", "after": "collect",
         "steps": ["download", "sort-titles"]},
        {"id": "catch-up", "name": "Afternoon", "kind": "enrich", "enabled": True, "mode": "daily", "time": "13:00",
         "steps": ["summaries"]}]
    out = schedules.validate(town, cfg)
    assert schedules.find(out, "sort")["steps"] == ["sort-titles", "download"]      # always the worker's order
    assert [s["id"] for s in schedules.followers(out, "collect")] == ["enrich", "sort"]


def test_a_step_this_version_does_not_know_is_kept_and_reported(town):
    """Dropping it on save would delete, for good, a step a newer version saved."""
    cfg = schedules.defaults(town)
    schedules.find(cfg, "enrich")["steps"] = ["brand-new", "rank", "match"]
    sc = schedules.find(schedules.validate(town, cfg), "enrich")
    assert sc["steps"] == ["match", "rank", "brand-new"]
    assert schedules.unknown_steps(sc) == ["brand-new"]
    schedules.find(cfg, "enrich")["steps"] = ["not a step!"]
    with pytest.raises(schedules.ScheduleError, match="not a step name"):
        schedules.validate(town, cfg)


def test_a_run_says_which_steps_it_skipped(settings, town):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        conn.commit()
    res = run_enrich(settings, town, steps=["brand-new"], trigger="cli")
    assert res["status"] == "ok" and res["steps"] == []
    assert res["errors"] == [{"source": "brand-new", "level": "notice",
                              "error": "this version of the worker has no step 'brand-new', so it was not run"}]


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
        schedules.find(cfg, "collect")["next_at"] = (datetime.now(TZ) + timedelta(hours=1)).isoformat(timespec="minutes")
        schedules.find(cfg, "digest")["enabled"] = False
        cfg["runs_on"] = "laptop"
        schedules.save(conn, town, cfg)

    s = Scheduler(settings, {town.slug: town})
    fired = []
    monkeypatch.setattr(s, "_start", lambda t, sid, **_: fired.append(sid))
    now = datetime.now(TZ)
    assert s.tick(now) == []                                   # first look: learns the times
    assert s.tick(now + timedelta(hours=1, minutes=1)) == []   # due, but this instance is not the system of record
    assert fired == []

    with db.connect(settings.database_url) as conn:
        cfg = schedules.load(conn, town)
        at = (now + timedelta(hours=2)).isoformat(timespec="minutes")
        cfg["runs_on"], schedules.find(cfg, "collect")["next_at"] = "nas", at
        schedules.save(conn, town, cfg)
    s.tick(now + timedelta(hours=1, minutes=2))                 # sees the change
    assert s.tick(now + timedelta(hours=2, minutes=1)) == [(town.slug, "collect")]
    with db.connect(settings.database_url) as conn:              # the one-time run is used up
        assert schedules.find(schedules.load(conn, town), "collect")["next_at"] is None
    assert fired == ["collect"]


def test_due_runs_wait_their_turn_and_followers_go_next(settings, town, monkeypatch):  # noqa: F811
    """While A runs, B and C come due: nothing is skipped or overlaps, and what follows A goes before them."""
    monkeypatch.setattr("towndigest.scheduler.WAIT_STEP", 0.01)
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        cfg = schedules.defaults(town)
        for sid in ("b", "c"):
            cfg["schedules"].append({"id": sid, "name": sid, "kind": "enrich", "enabled": True, "mode": "daily", "steps": ["rank"]})
        schedules.save(conn, town, cfg)
    s = Scheduler(settings, {town.slug: town})
    ran, now, release, refused = [], [], threading.Event(), [True]

    def collect(t, sc):
        ran.append(sc["id"])
        release.wait(10)
        return True

    def enrich(t, sc):
        assert not now, "two scheduled runs at once"
        if sc["id"] == "b" and refused:         # a run started by hand holds the lock the first time
            refused.pop()
            raise EnrichRunning("busy")
        now.append(sc["id"])
        ran.append(now.pop())
        return True
    monkeypatch.setattr(s, "_collect", collect)
    monkeypatch.setattr(s, "_enrich", enrich)
    for sid in ("collect", "b", "c", "b"):      # b is already in line the second time
        s._start(town, sid)
    release.set()
    for _ in range(500):
        if not s._busy:
            break
        threading.Event().wait(0.02)
    assert ran == ["collect", "enrich", "b", "c"] and not refused


def test_a_failed_collection_starts_nothing_after_it(settings, town, monkeypatch):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        schedules.save(conn, town, schedules.defaults(town))
    s = Scheduler(settings, {town.slug: town})
    started = []
    monkeypatch.setattr(s, "_collect", lambda t, sc: False)
    monkeypatch.setattr(s, "_start", lambda t, sid, **_: started.append(sid))
    s._run_one(town, "collect")
    assert started == []
    monkeypatch.setattr(s, "_collect", lambda t, sc: True)
    s._run_one(town, "collect")
    assert started == ["enrich"]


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
        assert out["next"]["collect"]["next"]
        cfg = out["settings"]
        cfg["runs_on"] = "laptop"
        schedules.find(cfg, "collect").update(mode="daily", time="06:45", days=[1, 2, 3, 4, 5])
        code, out = _call(port, "POST", cfg)
        assert code == 200, out
        assert schedules.find(out["settings"], "collect")["time"] == "06:45" and "system of record" in out["why"]
        code, out = _call(port, "POST", {**cfg, "runs_on": "nas"})
        assert code == 200 and not out["active"]
        code, out = _call(port, "POST", _with(cfg, "collect", time="6pm"))
        assert code == 400 and "HH:MM" in out["error"]
    finally:
        httpd.shutdown()
