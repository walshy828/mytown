"""Posted agendas linked to topics by rule: learned wording from earlier previews, and topics' search terms."""
from __future__ import annotations

from datetime import date

from psycopg.types.json import Jsonb
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import agenda_links, db
from towndigest.config import load_town

AGENDA = """SOUTHBOROUGH PLANNING BOARD
Monday, January 5, 2027 at 7:00 PM
1. Call to order
2. Approval of minutes of December 15, 2026
3. 7:15 PM Neary School Building Committee update
4. Public hearing: Costco site plan
   review continued from 12/15
5. Coslin Drive subdivision, Pilot program discussion
6. Adjourn
"""


def test_norm_line_drops_numbering_times_and_dates():
    assert agenda_links.norm_line("3. 7:15 PM Neary School Building Committee update") == \
        agenda_links.norm_line("4) Neary School Building Committee Update – Dec. 1, 2026")


def test_agendas_link_by_learned_wording_and_terms(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        board = conn.execute("SELECT id FROM boards WHERE town_slug=%s AND slug='select-board'", (town.slug,)).fetchone()["id"]
        for tid, terms, excl in [("neary-school", [], []), ("costco", ["Costco"], []),
                                 ("coslin-drive", ["Coslin Drive"], ["Pilot"])]:
            conn.execute("""INSERT INTO topics (town_slug, topic_id, title, status, origin, search_terms, exclude_terms)
                            VALUES (%s,%s,%s,'open','admin',%s,%s)""", (town.slug, tid, tid, terms, excl))
        # an earlier meeting of the same board whose preview tied the Neary line to its topic
        old = db.upsert_meeting(conn, town.slug, board, date(2026, 12, 1), title=None, status="held", flags=[],
                                video_urls=[], source_refs={})
        conn.execute("""INSERT INTO meeting_previews (meeting_id, town_slug, input_hash, preview, source, prompt_version)
                        VALUES (%s,%s,'x',%s,'agent','1')""",
                     (old, town.slug, Jsonb({"items": [
                         {"agenda_quote": "4) Neary School Building Committee Update", "topic_id": "neary-school", "kind": "report"},
                         {"agenda_quote": "Approval of minutes", "topic_id": "neary-school", "kind": "minutes"}]})))
        mid = db.upsert_meeting(conn, town.slug, board, date(2027, 1, 5), title=None, status="scheduled", flags=[],
                                video_urls=[], source_refs={})
        db.upsert_document(conn, town.slug, source_id="agendacenter", kind="agenda", external_key="ag:9",
                           url="https://a/9", content_hash="a9", body=AGENDA, meeting_id=mid)
        conn.commit()

        out = agenda_links.link_agendas(conn, town.slug, today=date(2027, 1, 2))
        links = {(r["topic_id"], r["via"]) for r in conn.execute("SELECT topic_id, via FROM agenda_links WHERE meeting_id=%s", (mid,))}
        # Neary by its remembered wording; Costco by its term; Coslin Drive left out by its exclude term; minutes never
        assert links == {("neary-school", "learned"), ("costco", "terms")}
        assert out["links"] == 2

        # unchanged agenda: not read again
        assert agenda_links.link_agendas(conn, town.slug, today=date(2027, 1, 2))["relinked"] == 0

        # once the meeting is summarized, its provisional links go
        conn.execute("""INSERT INTO meeting_summaries (meeting_id, town_slug, input_hash, summary, source, provider, prompt_version)
                        VALUES (%s,%s,'h',%s,'test','fake','1')""", (mid, town.slug, Jsonb({"items": []})))
        agenda_links.link_agendas(conn, town.slug, today=date(2027, 1, 6))
        assert conn.execute("SELECT count(*) AS n FROM agenda_links").fetchone()["n"] == 0
