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


def proposed_errors(raw):
    return mp._check_proposed(raw["capital"], lambda c, w: c, lambda c, texts, w: None)


def test_every_project_on_the_bond_plan_is_on_the_borrowing_page(raw):
    assert proposed_errors(raw) == []


def test_a_missing_project_or_a_moved_year_is_caught(raw):
    bad = copy.deepcopy(raw)
    ps = bad["capital"]["proposed"]["projects"]
    ps[:] = [p for p in ps if p["id"] != "trottier-hvac"]     # one of two entries behind one printed line
    next(p for p in ps if p["id"] == "finn-roof")["fy"] = 2031
    found = " ".join(proposed_errors(bad))
    assert "Woodward & Trottier HVAC" in found and "finn-roof" in found


def test_state_aid_names_a_known_kind_and_links_to_its_source(raw):
    pr = raw["capital"]["proposed"]
    by = {p["id"]: p for p in pr["projects"]}
    # Neary's plan counts no state aid: it is offered to the reader, never taken off from the start.
    assert "aid" not in by["neary"] and by["neary"]["try"] == ["core", "repair"]
    assert {i for i, p in by.items() if p.get("aid")} == {"finn-roof", "woodward-roof", "finn-hvac", "woodward-hvac", "trottier-hvac"}
    bad = copy.deepcopy(raw)
    bad["capital"]["proposed"]["aid"]["core"]["links"] = []
    next(p for p in bad["capital"]["proposed"]["projects"] if p["id"] == "finn-roof")["aid"] = "federal"
    found = " ".join(proposed_errors(bad))
    assert "aid.core" in found and "'federal'" in found


def test_a_rate_on_record_needs_one_source(raw):
    bad = copy.deepcopy(raw)
    bad["capital"]["rates"]["seen"][0].pop("cite")
    pages = mp.Pages()
    assert not [e for e in mp.check(raw, pages) if "rates." in e]
    assert any("March 2018" in e for e in mp.check(bad, pages))


def test_every_loan_and_project_has_one_category(raw):
    assert mp.check_categories(raw["capital"], mp.loan_names()) == []
    bad = copy.deepcopy(raw)
    bad["capital"]["proposed"]["projects"][0]["category"] = "boats"
    found = " ".join(mp.check_categories(bad["capital"], ["Boat Ramp"]))
    assert "proposed.neary" in found and "Boat Ramp" in found


def test_a_returned_sheet_is_compared_and_nothing_is_changed(raw):
    rows = mp.sheet_rows(raw)
    assert mp.compare_sheet(raw, rows) == []
    rows[0] = {**rows[0], "amount": "$52,000,000", "bond_year": "FY2029"}
    rows[-1] = {"project_id": "", "project": "Salt shed", "category": "dpw", "bond_year": "2031", "amount": "900000"}
    found = " ".join(mp.compare_sheet(raw, rows))
    assert "CHANGED neary: bond_year 2028 -> 2029" in found and "amount 45000000 -> 52000000" in found
    assert "NEW" in found and "Salt shed" in found and "DROPPED engine-22" in found
