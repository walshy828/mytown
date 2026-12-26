"""The master refresh plan: the file is sound, every hand-kept file is in it, and what makes an entry due."""
from __future__ import annotations

from datetime import date
from pathlib import Path

import pytest

from towndigest import refresh_plan as rp

ROOT = Path(__file__).resolve().parents[2]
SLUG = "southborough-ma"


class NoRecord:
    """A database where nothing new has happened."""
    def execute(self, *_):
        return self

    def fetchall(self):
        return []


def entry(**k):
    return {"id": "x", "title": "X", "files": ["towns/none.yaml"], "checked": date(2026, 12, 1), "every": 6, "effort": "small", "steps": ["Do it"], **k}


def state(e, today, conn=None):
    return rp.status(conn or NoRecord(), SLUG, [e], ROOT, today=today)[0]


def test_the_plan_is_sound():
    assert rp.check(rp.load(ROOT / "towns", SLUG)) == []


def test_every_hand_kept_file_is_in_the_plan():
    if not (ROOT / "web" / "content").exists():
        pytest.skip("the worker image has no web folder")
    missing = rp.unclaimed(rp.load(ROOT / "towns", SLUG), ROOT, SLUG)
    assert missing == [], f"Give these an entry in towns/{SLUG}/refresh.yaml: {missing}"


def test_listed_files_exist():
    if not (ROOT / "web" / "content").exists():
        pytest.skip("the worker image has no web folder")
    gone = [f"{e['id']}: {g}" for e in rp.load(ROOT / "towns", SLUG) for g in e["files"] if not list(ROOT.glob(g))]
    assert gone == []


def test_due_when_too_old():
    assert state(entry(), date(2027, 5, 1))["state"] == "ok"
    assert state(entry(), date(2027, 5, 15))["state"] == "soon"
    assert state(entry(), date(2027, 6, 2))["why"] == ["Not checked for 6 months"]


def test_due_when_a_yearly_event_has_passed_since_the_check():
    e = entry(every=24, expect=[{"by": "05-31", "what": "election results"}])
    assert state(e, date(2027, 5, 30))["state"] == "soon"
    r = state(e, date(2027, 6, 1))
    assert r["state"] == "due" and "election results" in r["why"][0] and r["next"] == "2028-05-31"
    assert state({**e, "checked": date(2027, 6, 1)}, date(2027, 6, 2))["state"] == "ok"
    assert state({**e, "checked": date(2027, 6, 1)}, date(2028, 1, 2))["state"] == "ok"      # last year's event is covered


def test_the_record_makes_it_due_only_after_a_rest():
    class News(NoRecord):
        def fetchall(self):
            return [{"id": 7, "title": "Final budget detail", "d": date(2026, 12, 9)}, {"id": 8, "title": "Budget detail 2014", "d": date(2026, 12, 9)}]
    e = entry(watch=[{"documents": "budget"}], rest=14)
    assert state(e, date(2026, 12, 10), News())["state"] == "ok"
    r = state(e, date(2026, 12, 20), News())
    assert r["why"] == ["1 new document since the last check"] and r["links"] == [{"label": "Final budget detail", "href": "/documents/7"}]


def test_done_moves_one_date_and_nothing_else():
    text = (ROOT / "towns" / SLUG / "refresh.yaml").read_text()
    new = rp.done(text, "elections", date(2027, 6, 3))
    changed = [(a, b) for a, b in zip(text.splitlines(), new.splitlines(), strict=True) if a != b]
    assert [b for _, b in changed] == ["    checked: 2027-06-03"]
    assert next(e for e in __import__("yaml").safe_load(new)["entries"] if e["id"] == "elections")["checked"] == date(2027, 6, 3)
    with pytest.raises(ValueError):
        rp.done(text, "nope", date(2027, 1, 1))
