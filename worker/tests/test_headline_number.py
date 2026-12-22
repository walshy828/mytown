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


def test_whole_figure_beats_a_part_and_related_money_never_leads():
    budget = [kn("FY28 capital requests to be paid from taxes", 2.2e6, role="request"),
              kn("FY28 town operating budget, estimate", 73.6e6, stage="proposed"),
              kn("FY27 town operating budget approved", 71.1e6, as_of="2026-04-11")]
    head, also = pick(budget, today=T)
    assert head["value"] == 73.6e6 and also["value"] == 71.1e6
    plan = [kn("All FY28 capital requests", 1.66e6, role="request", scope="whole"),
            kn("School share, backed by the committee", 0.7e6, role="request", stage="recommended", scope="part")]
    assert pick(plan, today=T)[0]["value"] == 1.66e6
    assert pick([kn("State budget line", 35e6, role="request", scope="related")], today=T) == (None, None)


def test_among_parts_the_larger_figure_leads_and_rates_are_skipped():
    head, _ = pick([kn("Storage building repairs", 10e3, role="cost", as_of="2026-12-15"),
                    kn("Irrigation project total", 1.09e6, role="cost", as_of="2026-10-17"),
                    kn("Fuel oil price per gallon", 3.1, role="cost")], today=T)
    assert head["value"] == 1.09e6
    assert pick([kn("Tuition per regular-education school-choice student", 5000, role="revenue")], today=T) == (None, None)


def test_yearly_tax_income_counts_even_when_it_is_the_only_older_figure():
    costco = kn("Yearly property tax the store could bring", 3e5, role="revenue", as_of="2025-09-16")
    assert pick([costco], today=T)[0]["value"] == 3e5
    head, _ = pick([costco, kn("Permit fees", 1e5, role="revenue", as_of="2026-12-01")], today=T)
    assert head["value"] == 1e5          # something newer: the older one steps back


def test_a_card_amount_goes_only_to_the_topic_it_is_about():
    from towndigest.topics import initiative_usd

    money = [{"label": "FY27 operating budget motion, total of all funds", "amount_usd": 71077130.0},
             {"label": "Article 15 Trottier Middle School roof replacement borrowing", "amount_usd": 8833964.0}]
    sec = {"money": money}
    assert initiative_usd(sec, {"topic": "Costco Project (21 Coslin Drive) liquor license", "topic_id": "costco-dell-site"}) is None
    assert initiative_usd(sec, {"topic": "Trottier roof replacement", "topic_id": "trottier-roof-replacement"}) == 8833964.0
    assert initiative_usd(sec, {"topic": "Something else", "source": {"quote": "the sum of $71,077,130"}}) == 71077130.0
