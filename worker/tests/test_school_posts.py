from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from test_collect_db import ROOT, FakeHttp, settings  # noqa: F401  (pytest fixture)

from towndigest import db, school_posts
from towndigest.adapters.smartsite_feed import article_url, clean_title, list_articles, parse_article, parse_posted
from towndigest.config import load_town
from towndigest.runner import run_town
from towndigest.school_posts import PostItem, SchoolPostCard, check_card, pick_five, student_names, week_of

FX = Path(__file__).parent / "fixtures"
HOME = "https://www.arhs.nsboro.k12.ma.us/"
DISTRICT = "https://www.nsboro.k12.ma.us/"


def _arhs():
    return parse_article((FX / "smartsite_arhs_post.html").read_text(), article_url(HOME, "99123093"))


def test_list_and_parse_article():
    ids = [a for a, _ in list_articles((FX / "smartsite_home.html").read_text())]
    assert ids == ["99123093", "98527129", "97293481", "96024344"]          # once each, page order; other links ignored
    a = _arhs()
    assert clean_title(a["title"]) == "Weekly update, 12/11/2026"
    assert a["posted"] == datetime(2026, 12, 11, 16, 0, tzinfo=ZoneInfo("America/New_York"))
    assert a["parentsquare_url"] == "https://www.parentsquare.com/feeds/99123093"
    assert "We are cashless, tickets are available online here" in a["text"]   # inline link stays in its line
    assert "Dear Algonquin families," in a["text"].splitlines()
    assert a["text"].startswith("[picture]") and a["pictures"] >= 1
    assert not any("email-link.parentsquare.com" in l["url"] for l in a["links"])   # click-trackers dropped
    assert {"label": "here", "url": "https://www.vancoevents.com/us/EAPH"} in a["links"]
    d = parse_article((FX / "smartsite_district_post.html").read_text(), DISTRICT)
    assert "[picture: Neary Chorus Concert]" in d["text"] and "Gregory L. Martineau" in d["text"]
    assert parse_posted("Posted Date: 1/5/27") == datetime(2027, 1, 5, tzinfo=ZoneInfo("America/New_York"))


def test_student_names():
    names = student_names(_arhs()["text"])
    assert {"Jordan", "Lee", "Riley", "Moss"} <= names
    assert "Bevan" not in names and "Clarke" not in names       # staff
    assert student_names("Congrats to Ana Diaz and Ben Ong for their win!") >= {"Ana", "Diaz", "Ben", "Ong"}
    assert student_names("Jo Park, a junior, won.") >= {"Jo", "Park"}


def _item(**kw):
    base = dict(kind="event", text="Holiday Concert on Thursday, December 17 at 7 PM.",
                quote="The annual ARHS Holiday Concert is on Thursday, December 17th at 7pm in the auditorium.",
                schools=["algonquin"], scope="school", action_needed=False, due_date=None, event_date="2026-12-17",
                figures=[], link=1, topic_ids=[])
    return PostItem(**{**base, **kw})


def test_check_card():
    a = _arhs()
    ok = SchoolPostCard(headline="Holiday concert and winter ball next week.", items=[
        _item(),
        _item(kind="deadline", text="The winter athletic fee is $200 per season.", action_needed=True, event_date=None,
              quote="The athletic fee is $200 per season, per student-athlete", figures=[200], link=None),
    ])
    kw = dict(posted=date(2026, 12, 11), links=a["links"], topic_ids={"algonquin-athletics"})
    assert check_card(ok, a["text"], **kw) == []
    bad = SchoolPostCard(headline="Senior Jordan Lee tests bridges.", items=[
        _item(quote="The concert is on Friday."),                                 # not in the post
        _item(kind="deadline", quote="The athletic fee is $200 per season", figures=[250]),
        _item(schools=["melican"], event_date="2025-12-17", link=9, topic_ids=["nope"]),
    ])
    problems = "\n".join(check_card(bad, a["text"], **kw))
    for want in ("headline: names a student (Jordan, Jordan Lee, Lee)", "quote not found", "figure 250", "schools must be",
                 "far from the post date", "link 9 is not in LINKS", "unknown topic ids"):
        assert want in problems, want


def test_week_of():
    assert week_of(date(2026, 12, 10)) == date(2026, 12, 7)     # Thursday: this week
    assert week_of(date(2026, 12, 12)) == date(2026, 12, 14)    # Saturday: the coming week


def _row(i, kind, text, *, posted=date(2026, 12, 11), scope="school", schools=("algonquin",), action=False, due=None, event=None):
    return {"id": i, "document_id": 1, "posted_on": posted, "school_ids": list(schools), "kind": kind, "text": text,
            "quote": text, "scope": scope, "action_needed": action, "due_date": due, "event_date": event, "link": None,
            "url": "u", "title": "t", "parentsquare_url": None, "school": schools[0]}


def test_pick_five():
    today, week = date(2026, 12, 12), date(2026, 12, 14)
    items = [
        _row(1, "deadline", "Athletic fee due", action=True),
        _row(2, "deadline", "Story Bridge applications due", action=True, due=date(2027, 1, 15), schools=("district",)),
        _row(3, "event", "Holiday Concert", event=date(2026, 12, 17)),
        _row(4, "event", "Winter Ball", event=date(2026, 12, 18)),
        _row(5, "achievement", "Engineering students tested bridges", scope="group"),
        _row(6, "policy", "Athletes must attend school to play"),
        _row(7, "reminder", "Day C schedule"),                                          # never in a Five
        _row(8, "achievement", "Old win", posted=date(2026, 11, 1)),                    # stale
        _row(9, "event", "Past event", event=date(2026, 12, 10)),                       # already happened
        _row(10, "survey", "Encompass survey", schools=("district",)),
    ]
    topics = [{"topic_id": "regional-school-budget", "title": "Regional budget", "score": 80, "due": date(2026, 12, 16),
               "nd": {"date": "2026-12-16", "body": "Regional School Committee", "what": "Votes on the FY28 budget"}}]
    five = pick_five(items, topics, school="algonquin", today=today, week=week)
    assert [(f["slot"], f["text"]) for f in five] == [
        ("do", "Athletic fee due"), ("do", "Story Bridge applications due"),   # the school's own item first
        ("coming", "Holiday Concert"),
        ("decided", "Regional budget: Votes on the FY28 budget."),
        ("well", "Engineering students tested bridges"),
    ]
    assert five[3]["source"] == {"topic_id": "regional-school-budget", "title": "Regional budget"}
    assert five[1]["why"] == "Due Fri Jan 15; for the whole school"
    # No decision open: the "being worked on" slot gets in
    five = pick_five(items, [], school="algonquin", today=today, week=week)
    assert [f["slot"] for f in five] == ["do", "do", "coming", "well", "working"]
    # Nothing fresh at all: an empty Five, not padding
    assert pick_five([items[7], items[8]], [], school="algonquin", today=today, week=week) == []


def test_collect_school_posts(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    home = (FX / "smartsite_home.html").read_text()
    post = (FX / "smartsite_arhs_post.html").read_bytes()
    routes = {HOME: ("text/html", home.encode()),
              article_url(HOME, "99123093"): ("text/html", post),
              DISTRICT: ("text/html", home.replace("98527129", "11111111").encode())}  # the district cross-posts 99123093
    r1 = run_town(settings, town, sources=["school-news"], http=FakeHttp(routes), today=date(2026, 12, 12))
    assert r1["new_items"] == 1      # the other articles 404 in this test and are reported, not stored
    assert r1["topic_search"]["documents"] == 0     # not indexed for search: snippets would show students' names
    with db.connect(settings.database_url) as conn:
        d = conn.execute("SELECT title, published_at, meta FROM documents WHERE kind='school_post'").fetchone()
        assert d["title"] == "Weekly update, 12/11/2026" and d["meta"]["school"] == "algonquin"
        assert d["meta"]["also_on"] == ["district"] and d["meta"]["republish"] is False
    r2 = run_town(settings, town, sources=["school-news"], http=FakeHttp(routes), today=date(2026, 12, 13))
    assert r2["new_items"] == 0


def test_store_and_build_five(settings):  # noqa: F811
    test_collect_school_posts(settings)
    a = _arhs()
    card = SchoolPostCard(headline="Concert and athletic fees.", items=[
        _item(),
        _item(kind="deadline", text="The winter athletic fee is $200 per season.", action_needed=True, event_date=None,
              quote="The athletic fee is $200 per season, per student-athlete", figures=[200], link=None)])
    with db.connect(settings.database_url) as conn:
        doc = conn.execute("SELECT id, published_at, content_hash, body, meta FROM documents WHERE kind='school_post'").fetchone()
        assert check_card(card, doc["body"], posted=date(2026, 12, 11), links=a["links"], topic_ids=set()) == []
        school_posts.store_card(conn, "southborough-ma", doc, card, "test")
        conn.commit()
        res = school_posts.build_fives(conn, "southborough-ma", today=date(2026, 12, 12))
        assert res["week_start"] == "2026-12-14" and res["items"]["algonquin"] == 2
        row = conn.execute("SELECT items, notes FROM school_fives WHERE school_id='algonquin'").fetchone()
        assert [i["slot"] for i in row["items"]] == ["do", "coming"]
        assert row["items"][1]["source"]["link"] == "https://www.vancoevents.com/us/EAPH"
        finn = conn.execute("SELECT items, notes FROM school_fives WHERE school_id='finn'").fetchone()
        assert finn["items"] == [] and finn["notes"] == ["No newsletter from Finn collected yet."]


def test_pick_five_repeats_and_committee_notices():
    today, week = date(2026, 12, 12), date(2026, 12, 14)
    items = [
        _row(1, "deadline", "Story Bridge applications due Jan 15", action=True, due=date(2027, 1, 15), schools=("district",)),
        _row(2, "deadline", "Story Bridge applications due Jan 15", action=True, due=date(2027, 1, 15), schools=("district",),
             posted=date(2026, 12, 8)),                                           # the same item in last week's letter
        _row(3, "event", "The Regional School Committee meets on Dec 16", event=date(2026, 12, 16)),
        _row(4, "event", "Holiday Concert", event=date(2026, 12, 17)),
    ]
    five = pick_five(items, [], school="algonquin", today=today, week=week)
    assert [f["text"] for f in five] == ["Story Bridge applications due Jan 15", "Holiday Concert"]


def test_same_item_in_other_words():
    a = _row(1, "deadline", "Story Bridge storyteller applications close January 15, 2027", due=date(2027, 1, 15))
    b = _row(2, "deadline", "Parents can apply to Story Bridge by January 15, 2027; it costs nothing", due=date(2027, 1, 15))
    c = _row(3, "deadline", "Winter athletic fee due January 15", due=date(2027, 1, 15))
    assert school_posts.same_item(a, b) and not school_posts.same_item(a, c)
