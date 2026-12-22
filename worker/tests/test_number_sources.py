from towndigest.ai.number_sources import printed


def test_whole_figures_only():
    assert printed(156000, "usd", "would cut $156,000 from police")
    assert printed(156000, "usd", "a $156k cut")
    assert printed(156000, "usd", "$156,000.00")
    assert printed(1_400_000, "usd", "about $1.4 million short")
    assert printed(2_498_035, "usd", "OCR printed 2.498.035")
    # not inside a longer figure
    assert not printed(156000, "usd", "$1,560,000 and $2,015,366.00 and $1,990,599.75")


def test_small_numbers_need_digits():
    assert printed(5.8, "pct", "about 5.8% more")
    assert printed(5, "count", "we have 5 boards")
    assert not printed(5, "count", "the fifth of 15 and 5.8 items")


def test_small_count_needs_its_label_beside_it():
    from towndigest.ai.number_sources import _on_page

    title = "Town of Southborough Governance Study Final Report"
    boards = {"value": 24, "unit": "count", "label": "Boards and committees under the study recommendation, low end"}
    assert _on_page(boards, "Current: 35 Committees Proposed: 24-26 Committees", title)
    assert not _on_page(boards, "Town of Southborough | Governance Study 24 Prepared by Capital Strategic", title)
    assert not _on_page({"value": 48, "unit": "count", "label": "Existing committee vacancies"},
                        "Pole Banners 48 utility poles throughout four villages", "Select Board — Packet")
    assert _on_page({"value": 24650, "unit": "usd", "label": "Contract price"}, "a total of $24,650 for it", "Packet")
    assert not _on_page({"value": 17, "unit": "count", "label": "Direct reports (December 15 presentation)"},
                        "the meeting of December 17, 2026", "Packet")
