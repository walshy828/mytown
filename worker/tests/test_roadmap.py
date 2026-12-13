from towndigest.ai.roadmap import Roadmap, check_roadmap, stored

ENTRY = {"items": {"mi:1:0": "2026-08-11", "mi:2:3": "2026-10-20", "mi:3:1": "2026-12-07"},
         "next_deadline": {"date": "2026-12-15", "what": "Capital plan to the Select Board", "body": "Select Board"},
         "today": "2026-12-13"}


def stage(label, date, happened, items, kind="step"):
    return {"label": label, "body": "Select Board", "date": date, "what": f"{label}.", "happened": happened,
            "items": items, "kind": kind}


def road(*stages, tid="fy28-town-budget"):
    return Roadmap.model_validate({"topic_id": tid, "round": "FY28 budget", "stages": list(stages)})


GOOD = [stage("Set the process", "2026-08-11", True, ["mi:1:0"]),
        stage("Departments submit budgets", "2026-10", True, ["mi:2:3"]),
        stage("Capital plan presented", "2026-12-15", False, ["mi:3:1"]),
        stage("Warrant budget vote", "2027-01-05", False, [], "vote"),
        stage("Town Meeting votes", None, False, [], "vote")]


def test_good_roadmap_passes():
    assert check_roadmap("fy28-town-budget", road(*GOOD), ENTRY) == []


def test_unknown_and_repeated_items():
    bad = [dict(GOOD[0], items=["mi:1:0", "mi:9:9"]), dict(GOOD[1], items=["mi:1:0"]), *GOOD[2:]]
    p = " | ".join(check_roadmap("fy28-town-budget", road(*bad), ENTRY))
    assert "mi:9:9" in p and "already under stage 1" in p


def test_next_deadline_needs_a_stage():
    bad = [GOOD[0], GOOD[1], dict(GOOD[2], date="2026-12-16"), *GOOD[3:]]
    assert any("NEXT DEADLINE" in x for x in check_roadmap("fy28-town-budget", road(*bad), ENTRY))


def test_order_dates_and_happened():
    bad = [GOOD[1], GOOD[0], *GOOD[2:]]  # October before August
    assert any("before the stage above" in x for x in check_roadmap("fy28-town-budget", road(*bad), ENTRY))
    bad = [GOOD[0], dict(GOOD[2], happened=False), dict(GOOD[1], date="2026-12-20"), *GOOD[3:]]
    p = check_roadmap("fy28-town-budget", road(*bad), ENTRY)
    assert any("comes after one that hasn't" in x for x in p)


def test_happened_needs_an_item_and_label_length():
    bad = [dict(GOOD[0], items=[], label="A very long label that has far too many words"), *GOOD[1:]]
    p = " | ".join(check_roadmap("fy28-town-budget", road(*bad), ENTRY))
    assert "no item is linked" in p and "1-6 words" in p


def test_stage_count_and_topic_id():
    p = check_roadmap("other", road(*GOOD[:2]), ENTRY)
    assert any("topic_id" in x for x in p) and any("3 to 7" in x for x in p)


def test_stored_shape():
    v = stored(road(*GOOD))
    assert v["by"] == "ai" and len(v["stages"]) == 5 and v["stages"][0]["items"] == ["mi:1:0"]
