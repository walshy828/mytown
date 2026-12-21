from towndigest.police import build_streets, categorize, charge_group, parse_location, parse_log, split_action, street_key

# Made-up people and places in the log's real layout.
LOG = """For Date: 11/16/2026 - Monday

Call Number   Time   Call Reason   Action

26-20052      0115   Radar Assignment       No Action Required

Location/Address: WOODLAND RD + OREGON RD

26-20053      0138   MOTOR VEHICLE STOP            Citation/Warning Issued
Location/Address: [SOH 4546] TURNPIKE RD

26-20083      1355   MOTOR VEHICLE STOP       *Arrest(s) Made

Location/Address: [SOH 5427] FRAMINGHAM RD

    Arrest: DOE, JANE Q

    Address: EXAMPLE DR SPRINGFIELD, MA

    Charges: STRAIGHT WARRANT

           RESIST ARREST

           SPEEDING RATE OF SPEED EXCEEDING POSTED LIMIT (50MPH IN POSTED 30MPH
ZONE)
\fFor Date: 11/17/2026 - Tuesday

26-20100      0900   DISABLED MV Services Rendered

  Vicinity of: TURNPIKE RD
"""


def test_parse_log_keeps_counts_not_people():
    calls, unmatched = parse_log(LOG)
    assert unmatched == 0
    assert [c.call_number for c in calls] == ["26-20052", "26-20053", "26-20083", "26-20100"]
    radar, stop, arrest, disabled = calls
    assert (radar.street, radar.cross_street, radar.category) == ("WOODLAND RD", "OREGON RD", "radar")
    assert (stop.street, stop.cross_street, stop.outcome) == ("TURNPIKE RD", None, "citation_warning")
    assert arrest.arrests == 1 and arrest.charges == ["warrant", "violence", "driving"]
    assert (disabled.outcome, disabled.page, disabled.occurred_at.day, disabled.street) == ("services", 2, 17, "TURNPIKE RD")
    stored = repr(calls)
    assert "DOE" not in stored and "EXAMPLE DR" not in stored and "4546" not in stored


def test_actions_reasons_and_charges():
    assert split_action("ROAD HAZARDServices Rendered") == ("ROAD HAZARD", "services")
    assert split_action("SUSPICIOUS ACTIVITY *Report Taken *Located*") == ("SUSPICIOUS ACTIVITY", "report")
    assert split_action("Animal Complaint") == ("Animal Complaint", "none")
    assert categorize("9-1-1 HANGUP/OPEN LINE") == "hangup_911"
    assert categorize("LARCENY /FORGERY/ FRAUD") == "crime"
    assert categorize("Well being check") == "welfare"
    assert charge_group("OUI-LIQUOR OR .08%, 2ND OFFENSE") == "impaired"
    assert charge_group("LICENSE SUSPENDED, OP MV WITH") == "paperwork_mv"
    assert charge_group("DRUG, POSSESS CLASS B") == "drugs"
    assert charge_group("MARKED LANES VIOLATION *") == "driving"


def test_locations_and_street_keys():
    assert parse_location("[SOH 36] ATWOOD ST") == ("ATWOOD ST", None)
    assert parse_location("RIVER ST (ROUTE 85)") == ("RIVER ST", None)
    assert street_key("Turnpike Road") == "TURNPIKE RD" == street_key("TURNPIKE RD")
    assert street_key("Saint James Court") == "SAINT JAMES CT"
    got = build_streets([{"type": "way", "tags": {"name": "Oak Lane"},
                          "geometry": [{"lon": -71.5, "lat": 42.3}, {"lon": -71.4, "lat": 42.31}]}])
    assert got["streets"]["OAK LN"]["lines"] == [[[-71.5, 42.3], [-71.4, 42.31]]]
