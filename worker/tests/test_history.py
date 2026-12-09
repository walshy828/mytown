from __future__ import annotations

import json
from pathlib import Path

from towndigest import history


def _write(d: Path, name: str, obj) -> Path:
    p = d / name
    p.write_text(json.dumps(obj))
    return p


def test_canon_merges_aliases():
    assert history.canon("dpw") == "public-works"
    assert history.canon("board-of-assessors") == "assessors"
    assert history.canon("police") == "police"


def test_promise_validation(tmp_path):
    _write(tmp_path, "promises-in-x.json", {
        "commitments": [{"id": "2016:c1", "year": 2016, "what": "Replace the roof"},
                        {"id": "2016:c2", "year": 2016, "what": "Improve communication"}],
        "later": [{"id": "2016:a1", "year": 2016, "text": "Same-year item"},
                  {"id": "2018:a2", "year": 2018, "text": "The roof was replaced"}]})
    good = _write(tmp_path, "promises-out-x.json", {"verdicts": [
        {"id": "2016:c1", "status": "done", "evidence": ["2018:a2"], "note": "The 2018 report says it was replaced."},
        {"id": "2016:c2", "status": "no_word", "evidence": [], "note": ""}]})
    assert history.validate(good) == []

    bad = _write(tmp_path, "promises-out-x.json", {"verdicts": [
        {"id": "2016:c1", "status": "done", "evidence": ["2016:a1"], "note": "x"},
        {"id": "2099:c9", "status": "maybe", "evidence": [], "note": ""}]})
    probs = " ".join(history.validate(bad))
    assert "not from a later year" in probs
    assert "not a commitment id" in probs
    assert "2016:c2: missing verdict" in probs


def test_metric_validation(tmp_path):
    _write(tmp_path, "metrics-in-y.json", {"metrics": [
        {"id": f"{y}:m1", "year": y, "label": "Calls", "value": 100 + y, "unit": "count"} for y in (2015, 2016, 2017)
    ] + [{"id": "2017:m2", "year": 2017, "label": "Budget", "value": 5.0, "unit": "usd"}]})
    ok = _write(tmp_path, "metrics-out-y.json", {"series": [
        {"label": "Calls", "unit": "count", "higher_is": "neutral", "points": ["2015:m1", "2016:m1", "2017:m1"]}]})
    assert history.validate(ok) == []
    bad = _write(tmp_path, "metrics-out-y.json", {"series": [
        {"label": "Calls", "unit": "count", "higher_is": "neutral", "points": ["2015:m1", "2017:m1", "2017:m2"]}]})
    probs = " ".join(history.validate(bad))
    assert "more than one point in a year" in probs and "mixes units" in probs and "at least 3 years" in probs


def test_repeated_plans_merge_into_one_row():
    task = {"commitments": [{"id": f"{y}:c1", "year": y, "what": "Succession plan", "kind": "goal", "by_when": None, "page": 1}
                            for y in (2019, 2020)],
            "later": [{"id": "2020:c1", "year": 2020, "kind": "commitment", "text": "Succession plan"},
                      {"id": "2023:c1", "year": 2023, "kind": "commitment", "text": "Succession plan"},
                      {"id": "2023:a1", "year": 2023, "kind": "accomplishment", "text": "Adopted a succession plan"}]}
    res = {"verdicts": [{"id": "2019:c1", "status": "repeated", "evidence": ["2020:c1"], "note": "Again in 2020."},
                        {"id": "2020:c1", "status": "done", "evidence": ["2023:a1"], "note": "Adopted in 2023."}]}
    rows = history.merge_repeats(task, res)
    assert len(rows) == 1
    assert rows[0]["years"] == [2019, 2020] and rows[0]["status"] == "done" and rows[0]["evidence"][0]["year"] == 2023
