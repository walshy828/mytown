from datetime import date

from towndigest.headline_number import pick, stage_of

T = date(2026, 12, 20)


def kn(label, value, role="total", as_of="2026-12-01", **kw):
    return {"label": label, "value": value, "unit": "usd", "role": role, "as_of": as_of, **kw}


def test_latest_year_beats_older_approved_and_shows_it_as_also():
    head, also = pick([kn("FY28 proposed school budget", 60e6), kn("FY27 approved school budget", 57e6, as_of="2026-05-01"),
                       kn("Ten-year bond plan", 90e6, role="other")], today=T)
    assert head["label"].startswith("FY28") and head["stage"] == "proposed"
    assert also["label"].startswith("FY27") and also["stage"] == "approved"


def test_stage_orders_within_one_year():
    head, _ = pick([kn("FY28 proposed budget", 60e6), kn("FY28 recommended budget", 58e6), kn("FY28 budget", 1, stage="unknown")], today=T)
    assert head["label"] == "FY28 recommended budget"
    head, also = pick([kn("FY28 approved budget", 57e6), kn("FY28 proposed budget", 60e6)], today=T)
    assert head["stage"] == "approved" and also is None


def test_income_beside_spending_and_old_or_unrelated_dropped():
    head, also = pick([kn("Project cost, recommended", 4e6, role="cost"), kn("State grant", 1e6, role="revenue")], today=T)
    assert head["role"] == "cost" and also["role"] == "revenue"
    assert pick([kn("Old figure", 1e6, as_of="2018-07-01"), kn("Shortfall", 2e6, role="gap")], today=T) == (None, None)
    assert pick([kn("Big", 9e6)], ignore=["key:Big"], today=T) == (None, None)


def test_label_reading():
    assert stage_of({"label": "Neary roof revised contract total (projected)", "role": "cost"}) == "proposed"
    assert stage_of({"label": "Town Meeting allocation for the roof", "role": "total"}) == "approved"
    assert stage_of({"label": "Finn floors appropriation", "role": "total"}) == "approved"


def test_parts_and_changes_are_not_the_headline():
    head, also = pick([kn("Superintendent's recommended FY28 K-8 school budget", 26.9e6, role="request"),
                       kn("Recommended FY28 increase over FY27 appropriation", 0.78e6, role="request"),
                       kn("FY27 school budget (approved)", 26.1e6),
                       kn("10-year average new growth", 0.67e6, role="revenue")], today=T)
    assert head["value"] == 26.9e6 and head["stage"] == "recommended"
    assert also["value"] == 26.1e6


def test_editor_pin_leads_whatever_its_role_or_stage():
    ks = [kn("FY28 proposed budget", 60e6), kn("Shortfall an override would cover", 1.4e6, role="gap")]
    head, _ = pick(ks, pin="usd:1400000", today=T)
    assert head["value"] == 1.4e6
    head, _ = pick(ks, pin="usd:1", today=T)      # a pin whose figure left the page falls back to the rule
    assert head["value"] == 60e6
