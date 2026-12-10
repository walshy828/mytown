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
