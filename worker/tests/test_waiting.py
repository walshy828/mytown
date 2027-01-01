"""What waiting costs (/borrowing/waiting): the page's arithmetic, run in Node, and the checks on its hand-kept data."""
import copy
import json
import shutil
import subprocess

import pytest
import yaml

from towndigest import money_plan as mp

LIB = mp.ROOT / "web" / "src" / "lib" / "waiting-shared.ts"


@pytest.fixture(scope="module")
def raw():
    return yaml.safe_load((mp.ROOT / "towns" / "southborough-ma" / "money_plan.yaml").read_text())


def errors(raw):
    return mp._check_waiting(raw["capital"], lambda c, w: c, lambda c, texts, w: None)


def js(expr):
    if not shutil.which("node"):
        pytest.skip("needs Node")
    code = f"import * as w from {json.dumps(LIB.as_uri())}; console.log(JSON.stringify({expr}))"
    r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", code], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def test_the_data_is_sound(raw):
    assert errors(raw) == []


def test_mistakes_in_the_data_are_caught(raw):
    bad = copy.deepcopy(raw)
    w = bad["capital"]["waiting"]
    w["projects"].append("nowhere")
    w["start"]["price"] = "guess"
    w["extras"][1]["amount"] += 1
    w["price"][1].pop("href")
    found = " ".join(errors(bad))
    assert all(x in found for x in ("nowhere", "start.price", "extras.repairs", "price.national"))


def test_six_years_at_four_percent():
    r = js("w.compare({cost: 52e6, years: 6, growth: 4, share: 18.5}, 2.5)")
    assert r["price"] == pytest.approx(65.80e6, abs=1e4)
    assert r["town"] == pytest.approx(53.62e6, abs=1e4)
    assert r["diff"] == pytest.approx(1.62e6, abs=1e4)
    assert r["realDiff"] == pytest.approx(-5.76e6, abs=2e4)


def test_break_even_share_breaks_even():
    r = js("(s => ({s, d: w.compare({cost: 1e6, years: 5, growth: 4, share: s}, 2.5).diff, y: w.yearsCovered(s, 4)}))(w.shareNeeded(5, 4))")
    assert r["s"] == pytest.approx(17.8, abs=0.05) and abs(r["d"]) < 1 and r["y"] == pytest.approx(5)


def test_break_even_counts_the_other_costs_too():
    w = "{cost: 52e6, years: 6, growth: 6.2, extras: 3.27e6, share: w.shareNeeded(6, 6.2, 3.27 / 52)}"
    assert abs(js(f"w.compare({w}, 2.5).diff")) < 1
    assert js("w.yearsCovered(w.shareNeeded(6, 6.2, 0.06), 6.2, 0.06)") == pytest.approx(6)
    assert js("w.yearsCovered(0, 4)") == 0 and js("w.yearsCovered(2, 4, 0.06)") == 0


def test_the_answer_says_when_the_two_ways_of_counting_disagree():
    v = lambda g, s: js(f"w.verdict(w.compare({{cost: 52e6, years: 6, growth: {g}, share: {s}}}, 2.5), 52e6)")
    assert [v(4, 0), v(4, 32.5), v(4, 18.5)] == ["more", "less", "depends"]
    assert js("w.verdict(w.compare({cost: 52e6, years: 0, growth: 4, share: 0}, 2.5), 52e6)") == "same"


def test_other_costs_are_the_towns_alone():
    r = js("w.compare({cost: 10e6, years: 0, growth: 4, share: 50, extras: 1e6}, 2.5)")
    assert r["total"] == 6e6 and r["refused"] == 11e6
