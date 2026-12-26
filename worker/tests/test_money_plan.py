"""The hand-kept money plan: the loans behind the jump in debt payments, and the road program (no database needed)."""
import copy

import pytest
import yaml

from towndigest import money_plan as mp


@pytest.fixture(scope="module")
def raw():
    return yaml.safe_load((mp.ROOT / "towns" / "southborough-ma" / "money_plan.yaml").read_text())


def errors(raw):
    seen = []
    return mp._check_roads(raw["capital"], lambda c, w: seen.append(w) or c, lambda c, texts, w: None)


def test_road_stages_add_up(raw):
    assert errors(raw) == []


def test_a_wrong_payment_or_cost_is_caught(raw):
    bad = copy.deepcopy(raw)
    bad["capital"]["roads"]["payments"]["phases"][0]["values"][2] += 1000
    bad["capital"]["roads"]["plan"]["years"][0]["cost"] += 1000
    found = " ".join(errors(bad))
    assert "FY2029" in found and "roads.plan.2026" in found


def test_road_names_are_respelled_only_for_the_page(raw):
    out = copy.deepcopy(raw)
    mp._respell(out["capital"])
    plan = out["capital"]["roads"]["plan"]
    shown = " ".join(r for y in plan["years"] for k in mp.KINDS for r in y[k])
    assert "respell" not in plan
    assert "Trunpike" not in shown and "Seerfoot" not in shown and "Leads Way" not in shown
    assert "Trunpike" in str(raw["capital"]["roads"]["plan"]["years"])


def test_listed_parts_explain_the_jump(raw):
    """The named loans account for most of the change; the page shows the rest as not itemized."""
    d = raw["capital"]["debt_outlook"]
    gf = d["funds"]
    gf = (gf[0] if isinstance(gf, list) else gf["general"])
    vals = gf["values"] if isinstance(gf, dict) else gf
    parts = sum((-1 if p["printed"][0] in "-–−" else 1) * float(p["printed"].strip("+-–−$M")) * 1e6 for p in d["jump"]["parts"])
    assert abs((vals[1] - vals[0]) - parts) < 150_000
