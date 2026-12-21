from datetime import date
from pathlib import Path

from towndigest import db
from towndigest.ai.summarize import meetings_needing_summary
from towndigest.config import load_town
from towndigest.notices import classify, find_notices, is_minutes_notice, is_no_meeting, mark_notices
from test_collect_db import ROOT, settings  # noqa: F401 - pytest fixture

# The shape of the stored files: an emailed notice as text, and the OCR of a printed one.
OVERDUE = """--- page 1 ---
From: meetings
To: Pat Example
Subject: Notice of Overdue Meeting Minutes - Council on Aging
Hi Pat,
Southborough Town Code § 9-25 requires that minutes of each public
meeting and the documents used at the meeting be submitted to the Town Clerk within 45 days. I'm writing to advise
you that as of today, the Town Clerk's Oﬃce has not r eceived the minutes and documents used for the following
meetings: Council on Aging: 3/2/2026
"""
OVERDUE_OCR = """--- page 1 (scanned; text read by OCR) ---
Se Outlook Notice of Overdue Minutes From meetings <meetings@example.gov> Date Wed 3/4/2026
Southborough Town Code § 9-25 requires that minutes of each public meeting be submitted to the Town Clerk.
"""
NEVER_MET = """--- page 1 (scanned; text read by OCR) ---
& Outlook March 2 SB meeting From Sam Example <sam@example.gov> Date Tue 3/3/2026 To meetings <meetings@example.gov>
Good morning, The Select Board never called their meeting to order last night so there will be no meeting
minutes. Thanks.
"""
MINUTES = """--- page 1 ---
Council on Aging Meeting Minutes. Members present: A, B, C. The chair said a Notice of Overdue Meeting Minutes
had arrived, since minutes of each public meeting are due in 45 days. """ + "The board discussed the budget. " * 200


CLERK_FORM = """--- page 1 ---
TOWN OF SOUTHBOROUGH Office of the Town Clerk
The scheduled meeting was cancelled due to lack of quorum.
"""
NO_QUORUM_EMAIL = """--- page 1 ---
CIPC 3/10/26 - No Quorum From Sam Example <sam@example.gov> To meetings <meetings@example.gov>
There was no quorum present at the 3/10/26 meeting.
"""
CANCELED_AGENDA = """--- page 1 ---
Wastewater Study Committee
Thursday, December 17, 2026
                    MEETING CANCELLED
                        Agenda
1. Call to Order
2. Approval of meeting minutes
"""
STAMPED_AGENDA = """--- page 1 ---
NO QUORUM Agenda Meeting of the Community Preservation Committee. Call Meeting to Order. Adjournment.
"""
POSTED_AS_MINUTES = """--- page 1 ---
Meeting of the Planning Board AGENDA 7:00 PM CALL TO ORDER. No Quorum for PB, please post this as the minutes
"""


def test_rule():
    for body in (OVERDUE, OVERDUE_OCR, NEVER_MET):
        assert is_minutes_notice(body)
    assert not is_minutes_notice(MINUTES)
    assert not is_minutes_notice("Minutes. A motion to approve a Notice of Overdue Minutes reply passed 3-0.")
    assert not is_minutes_notice("The committee met. There are no minutes to approve.")
    assert not is_minutes_notice("")
    assert classify("minutes", OVERDUE) == ("notice", {"no_meeting": False})
    assert classify("minutes", NEVER_MET) == ("notice", {"no_meeting": True})
    assert classify("notice", MINUTES) == ("minutes", {})
    assert classify("packet", OVERDUE) == ("packet", {})


def test_no_meeting_rule():
    for body in (CLERK_FORM, NO_QUORUM_EMAIL, NEVER_MET, CANCELED_AGENDA, STAMPED_AGENDA, POSTED_AS_MINUTES):
        assert is_no_meeting(body), body
    assert not is_no_meeting(OVERDUE)
    # Real records of members meeting, even without a quorum, stay minutes.
    assert not is_no_meeting("Meeting Notes. Members Present: A, B. Quorum Met: No (Informal discussion only).")
    assert not is_no_meeting("Meeting Minutes. In attendance at the listening session. No meeting was called to order.")
    assert not is_no_meeting("Minutes. The chair called the meeting to order. The May meeting was cancelled.\n" * 20)


def test_notice_is_not_minutes(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    day = date(2026, 3, 2)
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        board = conn.execute("SELECT id FROM boards WHERE town_slug=%s ORDER BY id LIMIT 1", (town.slug,)).fetchone()["id"]
        mid = conn.execute("""INSERT INTO meetings (town_slug, board_id, meeting_date, title, status)
                              VALUES (%s,%s,%s,'t','held') RETURNING id""", (town.slug, board, day)).fetchone()["id"]

        def put(body, h):
            return db.upsert_document(conn, town.slug, source_id="agendacenter", kind="minutes",
                                      external_key="agendacenter:n:minutes", url="u", content_hash=h, body=body,
                                      meeting_id=mid)[0]

        def kind(doc_id):
            return conn.execute("SELECT kind FROM documents WHERE id=%s", (doc_id,)).fetchone()["kind"]

        def todo():
            return [m["id"] for m in meetings_needing_summary(conn, town.slug, day, day, "m")]

        doc_id = put(OVERDUE, "a")
        assert kind(doc_id) == "notice" and todo() == []
        assert put(MINUTES, "b") == doc_id            # the real minutes, later, at the same link
        assert kind(doc_id) == "minutes" and todo() == [mid]
        assert put(OVERDUE, "c") == doc_id and kind(doc_id) == "notice"

        # A document stored before the rule existed.
        conn.execute("UPDATE documents SET kind='minutes' WHERE id=%s", (doc_id,))
        assert [d["id"] for d in find_notices(conn, town.slug)] == [doc_id]
        assert kind(doc_id) == "minutes"              # listing changes nothing
        mark_notices(conn, town.slug)
        assert kind(doc_id) == "notice" and todo() == [] and find_notices(conn, town.slug) == []


def test_no_meeting_cancels_and_stays_canceled(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    day = date(2026, 3, 9)
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        board = conn.execute("SELECT id FROM boards WHERE town_slug=%s ORDER BY id LIMIT 1", (town.slug,)).fetchone()["id"]

        def meet():   # what a collection run says about a past meeting
            return db.upsert_meeting(conn, town.slug, board, day, title="t", status="held", flags=["joint"],
                                     video_urls=[], source_refs={})

        def status():
            return conn.execute("SELECT status FROM meetings WHERE id=%s", (mid,)).fetchone()["status"]

        def put(kind, key, body, h):
            return db.upsert_document(conn, town.slug, source_id="agendacenter", kind=kind, external_key=key, url="u",
                                      content_hash=h, body=body, meeting_id=mid)[0]

        mid = meet()
        doc_id = put("minutes", "n:minutes", CLERK_FORM, "a")
        assert status() == "canceled"
        meet()
        assert status() == "canceled"                       # a later run doesn't set it back
        put("transcript", "n:video", "[0:00:05] Good evening.", "t")
        meet()
        assert status() == "held"                           # a recording says it happened
        conn.execute("DELETE FROM documents WHERE external_key='n:video'")

        put("minutes", "n:minutes", MINUTES, "b")           # real minutes replace the form
        assert status() == "held"

        # Stored before the rule existed.
        conn.execute("UPDATE documents SET kind='minutes', body=%s, meta='{}' WHERE id=%s", (CLERK_FORM, doc_id))
        assert [d["cancels_meeting"] for d in find_notices(conn, town.slug)] == [True]
        assert status() == "held"
        mark_notices(conn, town.slug)
        assert status() == "canceled" and find_notices(conn, town.slug) == []
