"""What editors add to topic pages: docs/admin-curation-design.md, build step 4."""
from __future__ import annotations

import json

import pytest
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_curation import TID, _topic_with_summary

from towndigest import db, editor_content
from towndigest.ai import topic_passes

DECK = "--- page 1 ---\nFY28 Budget Presentation\n--- page 2 ---\nRequested increase: $1,412,000 (4.9%)\n"


def _deck(conn, town):
    doc_id, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="deck:fy28",
                                   url="https://x/deck", content_hash="d1", body=DECK, title="FY28 K-8 budget presentation")
    conn.commit()
    return doc_id


def test_parse_citations_from_links_and_shorthand():
    got = editor_content.parse_citations("https://site/documents/12?page=4&n=1#hl\n/meetings/45\ndoc 9, p. 2\n\nmeeting 45")
    assert got == [{"doc": 12, "page": 4}, {"meeting": 45}, {"doc": 9, "page": 2}]
    with pytest.raises(ValueError, match="can't read"):
        editor_content.parse_citations("the budget book")


def test_dollar_figures():
    assert editor_content.dollar_figures("up $1.4 million, $250,000 and $12k; 5% more") == [1_400_000, 250_000, 12_000]


def test_checks_figures_against_cited_pages(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, mid = _topic_with_summary(conn)
        doc = _deck(conn, town)
        kn = {"topic_id": TID, "kind": "key_number", "citations": f"doc {doc} p 2",
              "data": {"label": "Increase requested", "value": "1412000", "unit": "usd"}}
        assert editor_content.check(conn, town.slug, dict(kn)) == []
        wrong = editor_content.check(conn, town.slug, {**kn, "data": {**kn["data"], "value": "1500000"}})
        assert wrong == [f"1500000 isn't printed on document {doc} page 2"]
        assert "no page 9" in editor_content.check(conn, town.slug, {**kn, "citations": f"doc {doc} p 9"})[0]
        assert "add the source" in editor_content.check(conn, town.slug, {**kn, "citations": ""})[0]

        summary = {"topic_id": TID, "kind": "summary", "body": "The schools ask for $1,412,000 more.",
                   "citations": f"/documents/{doc}?page=2"}
        assert editor_content.check(conn, town.slug, dict(summary)) == []
        bad = editor_content.check(conn, town.slug, {**summary, "body": "The schools ask for $2 million more."})
        assert bad and "$2,000,000 isn't printed" in bad[0]
        # A note is the editor's own analysis: no sources needed, no figure check.
        assert editor_content.check(conn, town.slug, {"topic_id": TID, "kind": "note", "body": "My guess: $2 million."}) == []

        # A meeting cite checks the meeting's summary.
        assert editor_content.check(conn, town.slug, {"topic_id": TID, "kind": "key_number", "citations": f"meeting {mid}",
                                                      "data": {"label": "Gap", "value": 2610000, "unit": "usd"}}) == []


def test_save_edit_archive_and_dossier_handoff(settings, tmp_path):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, mid = _topic_with_summary(conn)
        doc = _deck(conn, town)
        with pytest.raises(ValueError, match="isn't printed"):
            editor_content.save(conn, town.slug, {"topic_id": TID, "kind": "summary", "body": "$9,999,999",
                                                  "citations": f"doc {doc} p 2"}, author="ed@x.org")
        s = editor_content.save(conn, town.slug, {"topic_id": TID, "kind": "summary", "title": "What the schools ask",
                                                  "body": "An increase of $1,412,000 (4.9%).", "citations": f"doc {doc} p 2"},
                                author="ed@x.org")
        editor_content.save(conn, town.slug, {"topic_id": TID, "kind": "key_number", "citations": f"meeting {mid}",
                                              "data": {"label": "Levy gap", "value": 2610000, "unit": "usd"}}, author="ed@x.org")
        editor_content.save(conn, town.slug, {"topic_id": TID, "kind": "timeline_event", "body": "Board asked for two budgets.",
                                              "citations": f"meeting {mid}", "data": {"date": "2026-12-02", "body": "Select Board"}},
                            author="ed@x.org")
        hidden = editor_content.save(conn, town.slug, {"topic_id": TID, "kind": "note", "body": "Private thought.",
                                                       "feeds_ai": False}, author="ed@x.org")
        editor_content.save(conn, town.slug, {"id": s["id"], "topic_id": TID, "kind": "summary", "title": "Schools' ask",
                                              "body": "An increase of $1,412,000.", "citations": f"doc {doc} p 2"},
                            author="other@x.org")
        rows = editor_content.live(conn, town.slug, TID)
        assert [r["kind"] for r in rows] == ["summary", "key_number", "timeline_event", "note"]
        assert rows[0]["title"] == "Schools' ask" and rows[0]["citations"] == [{"doc": doc, "page": 2}]

        topic_passes.export_dossiers(conn, town.slug, tmp_path)
        src = (tmp_path / f"dossier-in-{TID}.md").read_text()
        block = src.split("EDITOR ADDITIONS (established")[1].split("EDITOR REMOVED")[0]
        assert "Schools' ask" in block and "Levy gap = 2610000 usd" in block and "two budgets" in block
        assert "Private thought" not in block                      # feeds_ai off

        # The writer repeats the editor's number and event: import keeps them off its part of the page.
        page = {"topic_id": TID, "title": "x", "status": "open", "what_it_is": "The budget.", "why_it_matters": "Taxes.",
                "who_decides": None, "next_deadline": None,
                "key_numbers": [{"label": "Shortfall", "value": 2610000, "unit": "usd", "as_of": None, "is_estimate": True, "role": "gap"}],
                "timeline": [{"date": "2026-12-02", "body": "Select Board", "entry": "The board asked for two budgets.",
                              "meeting_id": mid}],
                "open_questions": [], "risks": [], "opportunities": []}
        page["sources"] = [{"field": f, "index": None, "text": page[f], "evidence": ["E1"]} for f in ("what_it_is", "why_it_matters")]
        out = tmp_path / f"dossier-out-{TID}.json"
        out.write_text(json.dumps(page))
        assert topic_passes.import_dossiers(conn, town.slug, [out])["imported"] == [TID]
        data = conn.execute("SELECT data FROM topics WHERE topic_id=%s", (TID,)).fetchone()["data"]
        assert data["key_numbers"] == []
        assert conn.execute("SELECT count(*) AS n FROM topic_events WHERE topic_id=%s", (TID,)).fetchone()["n"] == 0
        assert topic_passes.topics_needing_dossier(conn, town.slug) == []

        # Taking an item down (or changing one) makes the page due for a rewrite.
        editor_content.archive(conn, town.slug, hidden["id"], by="ed@x.org")
        assert [r["kind"] for r in editor_content.live(conn, town.slug, TID)] == ["summary", "key_number", "timeline_event"]
        editor_content.archive(conn, town.slug, s["id"], by="ed@x.org")
        assert [t["topic_id"] for t in topic_passes.topics_needing_dossier(conn, town.slug)] == [TID]
