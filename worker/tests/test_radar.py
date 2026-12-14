from towndigest import radar


def test_stakes_reads_homes_money_and_lasting_changes():
    s, why = radar.stakes_from_text("A developer proposes 60 apartments under MBTA Communities zoning; site plan review.",
                                    None, [{"unit": "count", "label": "Parking spaces required (1.5 per unit x 60)", "value": 90}])
    assert "60 homes" in why and "MBTA Communities zoning" in why
    assert s >= radar.STAKES_MIN
    s2, why2 = radar.stakes_from_text("Library hours", 20_000, [])
    assert s2 == 0 and why2 == []


def test_attention_counts_and_words():
    a = {"meetings": {1, 2, 3}, "boards": {"Planning Board": 3}, "sb": set(), "last": None}
    score, line = radar.attention_for(a, 0)
    assert score == 24
    assert line.startswith("3 meetings in the last six months (Planning Board)")
    assert "not on a Select Board" in line
    assert radar.attention_for(None, 0)[0] == 0


def c(ref, kind, stakes, family=None, last=None):
    return {"ref": ref, "kind": kind, "stakes": stakes, "attention": 0, "radar": stakes, "topic_id": family,
            "family": family, "last_activity": last}


def test_pick_one_per_kind_no_repeats_pins_and_hides():
    cands = [c("topic:a", "development", 80, "mbta"), c("topic:b", "topic", 70, "mbta"), c("gap:x", "gap", 60),
             c("capital:1", "capital", 50), c("topic:d", "development", 75, "d"), c("gap:low", "gap", 10)]
    got = [x["ref"] for x in radar.pick(cands, {}, {})]
    assert got == ["topic:a", "gap:x", "capital:1"]          # topic:b shares a family; topic:d repeats a kind
    got = [x["ref"] for x in radar.pick(cands, {"topic:a": "2026-12-07"}, {"gap:x": "hide"})]
    assert got == ["topic:b", "capital:1", "topic:d"]
    assert "topic:a" not in got and "gap:x" not in got
    # shown recently but with new activity since: may come back
    cands[0]["last_activity"] = "2026-12-10"
    assert radar.pick(cands, {"topic:a": "2026-12-07"}, {})[0]["ref"] == "topic:a"
    # a pin goes first whatever its score
    assert radar.pick(cands, {}, {"gap:low": "pin"})[0]["ref"] == "gap:low"
