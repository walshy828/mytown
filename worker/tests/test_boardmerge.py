from towndigest.boards import board_from_title_rules

INDEX = {"school-committee": 5, "regional-school-committee": 6, "combined-school-committees": 160,
         "ssc-capital-planning": 161, "rsc-capital-planning": 162, "rsc-operational-budget": 163}
RULES = [
    {"category": "Regional", "match": "Operational Budget", "board": "rsc-operational-budget"},
    {"category": "Regional", "match": "Capital Planning", "board": "rsc-capital-planning"},
    {"category": "^School Committee", "match": "Capital Planning", "board": "ssc-capital-planning"},
    {"category": "School Committee|Regional", "match": "Joint Meeting|Combined", "board": "combined-school-committees"},
]
SSC = "School Committee - Southborough"
RSC = "Northborough-Southborough Regional School District Committee"


def test_regional_subcommittee_does_not_go_to_ssc():
    t = "N/S Regional School Committee - Operational Budget & Capital Planning Subcommittees Joint Meeting"
    assert board_from_title_rules(RULES, RSC, t, INDEX) == 163
    assert board_from_title_rules(RULES, RSC, "Reg. School Cmte.-Capital Planning Sub. Open Mtg. Agenda", INDEX) == 162


def test_ssc_capital_planning_and_joint():
    assert board_from_title_rules(RULES, SSC, "Southborough School Cmte.-Capital Planning Sub. Open Mtg. Agenda", INDEX) == 161
    assert board_from_title_rules(RULES, SSC, "Southborough School Committee - Joint Meeting w/ N/S Regional", INDEX) == 160


def test_plain_meeting_falls_through():
    assert board_from_title_rules(RULES, SSC, "Southborough School Committee", INDEX) is None
    assert board_from_title_rules(None, SSC, "anything", INDEX) is None
