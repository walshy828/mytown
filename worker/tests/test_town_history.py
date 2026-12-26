from pathlib import Path

import yaml

from towndigest.town_history import build

SRC = Path(__file__).resolve().parents[2] / "towns" / "southborough-ma" / "history.yaml"


def test_history_file_builds():
    out, errors = build(yaml.safe_load(SRC.read_text()))
    assert errors == []
    years = [e["year"] for e in out["events"]]
    assert years == sorted(years)
    assert all(e["cite"]["href"] for e in out["events"])


def test_rejects_an_uncited_event_and_a_year_outside_every_era():
    raw = {"eras": [{"from": 1700, "to": 1800}], "events": [{"year": 1900, "theme": "town", "title": "x", "text": "y"}]}
    _, errors = build(raw)
    assert any("missing cite" in e for e in errors) and any("no era" in e for e in errors)
