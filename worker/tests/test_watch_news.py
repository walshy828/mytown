from datetime import date
from pathlib import Path

from test_collect_db import ROOT, FakeHttp, settings  # noqa: F401  (pytest fixture)

from towndigest import db
from towndigest.adapters.page_watch import extract_page
from towndigest.adapters.rss import parse_feed
from towndigest.config import load_town
from towndigest.runner import run_town

FX = Path(__file__).parent / "fixtures"
PAGE = "https://southboroughma.gov/884/Town-Meeting-Information"
FEED = "https://www.mysouthborough.com/feed/"


def test_parse_feed():
    items = parse_feed((FX / "news_feed.xml").read_bytes())
    assert [i["title"] for i in items] == ["Select Board sets FY28 budget guidance", "Library holiday hours"]
    first = items[0]
    assert first["text"] == "The board asked departments for two budgets.\nAn override vote may follow in May."
    assert first["tags"] == ["Government", "Budget"] and first["published"].date() == date(2026, 12, 3)
    assert items[1]["text"] == "The library closes early on Dec 24."     # falls back to the description


def test_extract_page():
    text, links = extract_page((FX / "town_meeting_page.html").read_text(), PAGE)
    assert text.startswith("Town Meeting Information\nThe 2027 Annual Town Meeting begins")
    assert "Home" not in text and "©" not in text
    assert [l["url"] for l in links] == [
        "https://southboroughma.gov/DocumentCenter/View/5001/2027-ATM-Warrant-Draft",
        "https://southboroughma.gov/DocumentCenter/View/5002/FY28-Budget-Book",
    ]


def test_watch_and_news_collect(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    page = (FX / "town_meeting_page.html").read_text()
    pdf = (FX / "southborough_vacancies_2026-08-06.pdf").read_bytes()
    docs = ["https://southboroughma.gov/DocumentCenter/View/6039/FY27-Select-Board-Goalspdf",
            "https://southboroughma.gov/DocumentCenter/View/5001/2027-ATM-Warrant-Draft",
            "https://southboroughma.gov/DocumentCenter/View/5002/FY28-Budget-Book"]
    routes = {PAGE: ("text/html", page.encode()), FEED: ("application/rss+xml", (FX / "news_feed.xml").read_bytes()),
              **{u: ("application/pdf", pdf) for u in docs}}
    srcs = ["town-meeting", "mysouthborough"]
    r1 = run_town(settings, town, sources=srcs, http=FakeHttp(routes), today=date(2026, 12, 5))
    assert r1["status"] == "ok" and r1["new_items"] == 6   # page + 2 news + 3 linked PDFs
    with db.connect(settings.database_url) as conn:
        rows = conn.execute("SELECT title, meta FROM documents WHERE kind='town_doc' ORDER BY title").fetchall()
    assert [r["title"] for r in rows] == ["2027 ATM Warrant (draft)", "FY27 Goals established by the Select Board", "FY28 Budget Book"]
    assert rows[0]["meta"]["doc_id"] == "5001" and rows[0]["meta"]["scanned"] is False

    r2 = run_town(settings, town, sources=srcs, http=FakeHttp(routes), today=date(2026, 12, 6))
    assert r2["new_items"] == 0

    # A new document link on the page → new version that lists what was added
    routes[PAGE] = ("text/html", page.replace(
        "</div>", '<p><a href="/DocumentCenter/View/5003/Override-FAQ">Override FAQ</a></p></div>').encode())
    r3 = run_town(settings, town, sources=["town-meeting"], http=FakeHttp(routes), today=date(2026, 12, 7))
    assert r3["items"][0]["title"] == "Town Meeting Information (1 new links)"
    with db.connect(settings.database_url) as conn:
        latest = conn.execute("""SELECT meta FROM documents WHERE source_id='town-meeting'
                                 ORDER BY fetched_at DESC LIMIT 1""").fetchone()
        assert [l["label"] for l in latest["meta"]["links_added"]] == ["Override FAQ"]
        news = conn.execute("SELECT meta FROM documents WHERE kind='news' ORDER BY published_at LIMIT 1").fetchone()
        assert news["meta"]["republish"] is False
