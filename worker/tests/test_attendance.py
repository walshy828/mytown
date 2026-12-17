from towndigest.attendance import parse


def rows(text):
    return [(p["status"], p["name"], p["role"], p["title"]) for p in parse(text)]


def test_planning_board_with_line_numbers_and_titles_both_ways():
    t = ("1 Approved November 2, 2026 2 3 PLANNING BOARD MEETING MINUTES 4 Saturday, October 17, 2026 9:00 AM "
         "8 CALL TO ORDER: Ms. Bracio called the Planning Board Meeting to order at 9:05am. 9 Members present: Chair "
         "Lisa Braccio, Vice-Chair Debbie DeMuria and Member Alan Belniak. 10 Absent: Members Marnie Hoolahan and Tom "
         "Truong 11 Also present: Town Planner Karina Quinn, Colleen Stansfield, Business Administrator , Doris 12 "
         "Cahill, Zoning Board of Appeals (ZBA), and Susan Peghiny, Recording Secretary. 13 PUBLIC HEARING: Warrant")
    assert rows(t) == [
        ("present", "Lisa Braccio", "Chair", None), ("present", "Debbie DeMuria", "Vice-Chair", None),
        ("present", "Alan Belniak", None, None), ("absent", "Marnie Hoolahan", None, None),
        ("absent", "Tom Truong", None, None), ("also", "Karina Quinn", None, "Town Planner"),
        ("also", "Colleen Stansfield", None, "Business Administrator"),
        ("also", "Doris Cahill", None, "Zoning Board of Appeals"),
        ("also", "Susan Peghiny", None, "Recording Secretary")]
    t2 = ("Members present: Vice-Chair Debbie DeMuria, and Members Marnie Hoolahan, Alan Belniak, 8 and Tom Truong. "
          "Also present: Town Planner, Karina Quinn, and Colleen Stansfield, 9 Business Administrator. 10 Absent: Chair "
          "Lisa Braccio. 11 Click HERE to see the recording")
    r = rows(t2)
    assert ("also", "Karina Quinn", None, "Town Planner") in r
    assert ("also", "Colleen Stansfield", None, "Business Administrator") in r
    assert ("absent", "Lisa Braccio", "Chair", None) in r


def test_role_after_the_name_semicolons_and_parentheses():
    assert rows("Present: John Thorburn, Chair; Brian Shea, Vice Chair; Doriann Jasinski; Marguerite Landry 2 Also "
                "Present: Mark Purple, Town Administrator; Vanessa Hale, Assistant Town Administrator 4 Call to Order") == [
        ("present", "John Thorburn", "Chair", None), ("present", "Brian Shea", "Vice-Chair", None),
        ("present", "Doriann Jasinski", None, None), ("present", "Marguerite Landry", None, None),
        ("also", "Mark Purple", None, "Town Administrator"),
        ("also", "Vanessa Hale", None, "Assistant Town Administrator")]
    assert rows("Present: Bob Bezokas, Chair. Kyle DeCubellis, Vice Chair. Marguerite Landry, Secretary. Also present: "
                "Bill Cundiff, DPW Superintendent. 2. Review Suggested Matrix")[:2] == [
        ("present", "Bob Bezokas", "Chair", None), ("present", "Kyle DeCubellis", "Vice-Chair", None)]
    assert rows("Present: Christina Kopp (Secretary), Ann Northup (Co-Chair), Martha Bruccoleri (joined on Zoom at "
                "5:42, departed at 6:12 pm). Absent: Jane Lesniewski Meeting Called to Order: 5:29 pm") == [
        ("present", "Christina Kopp", "Secretary", None), ("present", "Ann Northup", "Co-Chair", None),
        ("present", "Martha Bruccoleri", None, None), ("absent", "Jane Lesniewski", None, None)]
    assert rows("Members Absent: Mark Possemato (Chair) , Benjamin Smith Others Present: Melissa Danza (Conservation "
                "Agent) ____ The meeting") == [
        ("absent", "Mark Possemato", "Chair", None), ("absent", "Benjamin Smith", None, None),
        ("also", "Melissa Danza", None, "Conservation Agent")]


def test_caller_and_groups_with_one_title():
    assert rows("Present: Tammi Rice, Heath Widdiss; Paul Cibelli, Principal Assessor; Lori Esposito, Deputy Assessor "
                "Absent: Jeffrey Klein Vice Chairman Tammi Rice called the meeting to order at 4:20 PM.") == [
        ("present", "Tammi Rice", None, None), ("present", "Heath Widdiss", None, None),
        ("also", "Paul Cibelli", None, "Principal Assessor"), ("also", "Lori Esposito", None, "Deputy Assessor"),
        ("absent", "Jeffrey Klein", None, None)]
    assert rows("Present: Board Members,Chelsea Malinowski,Dr. Safdar Medina, Dr. Liz Zulick ; Health Director, "
                "Taylor West; Health Agent, Chris Craig Opening: The meeting")[-2:] == [
        ("also", "Taylor West", None, "Health Director"), ("also", "Chris Craig", None, "Health Agent")]


def test_list_headings_zba_table_and_joint_meetings():
    p = parse("Southborough K-8 School Committee: Present: Chelsea Malinowski, Laura Kauffmann Absent: None "
              "Administration: Present: Gregory Martineau, Keith Lavoie Chelsea Malinowski called the meeting")
    assert [(x["status"], x["name"], x["title"], x["generic"]) for x in p] == [
        ("present", "Chelsea Malinowski", None, False), ("present", "Laura Kauffmann", None, False),
        ("also", "Gregory Martineau", "Administration", True), ("also", "Keith Lavoie", "Administration", True)]
    assert rows("MEMBERS SITTING/PRESENT: R/A R Mr. David Williams, Chair Remote Participant R Mr. Michael Robbins, "
                "Clerk Remote Participant R Ms. Doris Cahill Remote Participant Ms. Lara Davis, Admin Remotely Present "
                "Regular/Alternate Sitting/Present/Absent Chairman Williams called") == [
        ("present", "David Williams", "Chair", None), ("present", "Michael Robbins", "Clerk", None),
        ("present", "Doris Cahill", None, None), ("also", "Lara Davis", None, "Admin")]
    joint = ("Northborough K-8 School Committee: Present: Joan Frank, Lauren Bailey-Jones Southborough K-8 School "
             "Committee: Present: Chelsea Malinowski, Roger Challen Administration: Present: Gregory Martineau 1. Call")
    assert rows(joint) == [("also", "Gregory Martineau", None, "Administration")]
    # a run of names with nothing between them is not read as one person
    assert rows("Present : Katie Barry Scott Navaroli Nancy Soter John Wood Others Present: Paul Landers") == [
        ("also", "Paul Landers", None, None)]
    assert rows("Attendees: Kathryn McKee, Satyendra Sharma Absent: William Warren Visitors: Sam Stivers 1. Call the "
                "meeting to order") == [("present", "Kathryn McKee", None, None),
                                         ("present", "Satyendra Sharma", None, None),
                                         ("absent", "William Warren", None, None), ("also", "Sam Stivers", None, None)]


def test_title_from_the_minutes_text():
    t = ("Present: Chelsea Malinowski, Roger Challen Administration: Present: Gregory Martineau, Keith Lavoie, Rebecca "
         "Pellegrino 1. Call to Order ... 7. FY'27 Capital Plan Keith Lavoie, Assistant Superintendent of Operations, "
         "reviewed the plan. Rebecca Pellegrino, Assistant Superintendent of Finance, outlined the budget. Gregory "
         "Martineau, who spoke next, said")
    p = {x["name"]: (x["title"], x["generic"]) for x in parse(t)}
    assert p["Keith Lavoie"] == ("Assistant Superintendent of Operations", False)
    assert p["Rebecca Pellegrino"] == ("Assistant Superintendent of Finance", False)
    assert p["Gregory Martineau"] == ("Administration", True)     # "who spoke next" is not a title
