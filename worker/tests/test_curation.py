"""Editor curation (remove / hide) and sign-in passwords: docs/admin-curation-design.md."""
from __future__ import annotations

import json

import pytest
from test_ai import _seed, meeting_summary
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_topics_db import _town

from towndigest import curation, db, editors, rank
from towndigest.ai import topic_passes
from towndigest.ai.schemas import MeetingSummary
from towndigest.ai.summarize import store_summary

TID = "fy28-budget-override"


# ---------------- no database ----------------

def test_figure_keys_are_stable():
    assert curation.figure(4200000.0) == "4200000"
    assert curation.figure(12.5) == "12.5"
    assert curation.figure(0.125) == "0.13"
    assert curation.figure_key("usd", 2_610_000) == "usd:2610000"
    assert curation.usd_ignore_key(2610000.0) == "figure:2610000"


def test_timeline_match_needs_same_date_meeting_and_wording():
    rm = [{"key": "2026-12-02:7", "entry": "Planning Board voted 5-0 to approve the site plan"}]
    assert curation.event_matches("2026-12-02", 7, "The Planning Board approved the site plan 5-0", rm)
    assert not curation.event_matches("2026-12-02", 7, "Select Board set the tax rate", rm)   # other event, same meeting
    assert not curation.event_matches("2026-12-03", 7, "Planning Board voted to approve the site plan", rm)
    assert not curation.event_matches("2026-12-02", None, "Planning Board voted to approve the site plan", rm)


def test_strip_removed_drops_only_removed_figures():
    data = {"what_it_is": "x", "key_numbers": [{"label": "A", "value": 100, "unit": "usd"},
                                               {"label": "B", "value": 100, "unit": "pct"}]}
    out, n = curation.strip_removed(data, {"figures": [{"key": "usd:100"}], "events": []})
    assert n == 1 and out["key_numbers"] == [{"label": "B", "value": 100, "unit": "pct"}]
    assert curation.strip_removed({"what_it_is": "x"}, {"figures": [{"key": "usd:1"}], "events": []}) == ({"what_it_is": "x"}, 0)


def test_password_hash_roundtrip():
    h = editors.hash_password("correct horse battery")
    assert h.startswith("scrypt$16384$8$1$")
    assert editors.verify_password("correct horse battery", h)
    assert not editors.verify_password("wrong horse battery", h)
    with pytest.raises(ValueError):
        editors.hash_password("short")


# ---------------- database ----------------

def _topic_with_summary(conn):
    town = _town(conn)
    mid = _seed(conn, town.slug)
    store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                  source="test", provider="fake", model=None, input_hash="h")
    conn.commit()
    return town, mid


def test_remove_mention_survives_resync_and_undo_restores(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, mid = _topic_with_summary(conn)
        ref = f"mi:{mid}:0"
        with pytest.raises(ValueError, match="say why"):
            curation.curate(conn, town.slug, {"topic_id": TID, "target_kind": "mention", "action": "remove", "ref": ref},
                            author="ed@example.org")
        out = curation.curate(conn, town.slug, {"topic_id": TID, "target_kind": "mention", "action": "remove", "ref": ref,
                                                "reason": "not about the override"}, author="ed@example.org")
        m = conn.execute("SELECT status, found_by FROM topic_mentions WHERE ref=%s", (ref,)).fetchone()
        assert (m["status"], m["found_by"]) == ("rejected", "human")

        # Re-summarising the meeting rebuilds its mentions, but not one an editor decided.
        store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                      source="test", provider="fake", model=None, input_hash="h")
        conn.commit()
        assert conn.execute("SELECT status FROM topic_mentions WHERE ref=%s", (ref,)).fetchone()["status"] == "rejected"
        assert topic_passes.evidence(conn, town.slug, TID) == []      # the writer no longer sees it

        curation.revoke(conn, town.slug, out["id"], by="ed@example.org")
        m = conn.execute("SELECT status, found_by FROM topic_mentions WHERE ref=%s", (ref,)).fetchone()
        assert (m["status"], m["found_by"]) == ("accepted", "summary")
        assert curation.live(conn, town.slug, TID) == []


def test_hide_then_remove_key_number_sets_figure_aside(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, _ = _topic_with_summary(conn)
        kn = {"topic_id": TID, "target_kind": "key_number", "unit": "usd", "value": 2610000, "label": "Shortfall"}
        curation.curate(conn, town.slug, {**kn, "action": "hide"}, author="ed@example.org")
        assert curation.removed(conn, town.slug, TID)["figures"] == []          # hidden: the writer may use it
        ign = conn.execute("SELECT usd_ignore FROM topics WHERE topic_id=%s", (TID,)).fetchone()["usd_ignore"]
        assert ign == ["figure:2610000"]
        score = next(s for s in rank.topic_scores(conn, town.slug) if s["topic_id"] == TID)
        assert not score["biggest_usd"]

        # Switching to remove replaces the decision (one live row) and keeps the figure set aside once.
        out = curation.curate(conn, town.slug, {**kn, "action": "remove", "reason": "FY24 figure"}, author="ed@example.org")
        assert [c["action"] for c in curation.live(conn, town.slug, TID)] == ["remove"]
        assert conn.execute("SELECT usd_ignore FROM topics WHERE topic_id=%s", (TID,)).fetchone()["usd_ignore"] == ["figure:2610000"]
        assert curation.removed(conn, town.slug, TID)["figures"][0]["key"] == "usd:2610000"

        curation.revoke(conn, town.slug, out["id"], by="ed@example.org")
        assert conn.execute("SELECT usd_ignore FROM topics WHERE topic_id=%s", (TID,)).fetchone()["usd_ignore"] == []


def test_pin_a_figure_as_the_headline_number(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, _ = _topic_with_summary(conn)
        kn = {"topic_id": TID, "target_kind": "key_number", "unit": "usd", "label": "Pinned figure"}
        a = curation.curate(conn, town.slug, {**kn, "value": 2610000, "action": "pin"}, author="ed@example.org")
        assert curation.headline_pins(conn, town.slug) == {TID: "usd:2610000"}
        assert conn.execute("SELECT usd_ignore FROM topics WHERE topic_id=%s", (TID,)).fetchone()["usd_ignore"] in (None, [])
        assert curation.removed(conn, town.slug, TID)["figures"] == []
        curation.curate(conn, town.slug, {**kn, "value": 900000, "action": "pin"}, author="ed@example.org")   # replaces
        assert curation.headline_pins(conn, town.slug) == {TID: "usd:900000"}
        with pytest.raises(ValueError, match="dollar figure"):
            curation.curate(conn, town.slug, {**kn, "unit": "pct", "value": 3, "action": "pin"}, author="ed@example.org")
        assert a["action"] == "pin"


def test_pin_and_hide_documents_for_the_shelf(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, _ = _topic_with_summary(conn)
        ids = [db.upsert_document(conn, town.slug, source_id="docs", kind="catalog_doc", external_key=f"d:{n}",
                                  url=f"https://x/{n}", content_hash=f"h{n}", body="Report text", title=f"Report {n}")[0]
               for n in (1, 2, 3)]
        conn.commit()
        base = {"topic_id": TID, "target_kind": "document"}
        curation.curate(conn, town.slug, {**base, "action": "pin", "document_id": ids[0]}, author="ed@example.org")
        curation.curate(conn, town.slug, {**base, "action": "pin", "document_id": ids[1]}, author="ed@example.org")
        curation.curate(conn, town.slug, {**base, "action": "hide", "document_id": ids[2]}, author="ed@example.org")
        assert curation.documents(conn, town.slug, TID) == {"pinned": [ids[0], ids[1]], "hidden": [ids[2]]}   # pin order
        assert [c["label"] for c in curation.live(conn, town.slug, TID)][-1] == "Report 1"
        # Hiding a pinned one replaces the pin; no reason is needed; it never touches the writer's removed list.
        curation.curate(conn, town.slug, {**base, "action": "hide", "document_id": ids[0]}, author="ed@example.org")
        assert curation.documents(conn, town.slug, TID) == {"pinned": [ids[1]], "hidden": [ids[2], ids[0]]}
        assert curation.removed(conn, town.slug, TID) == {"figures": [], "events": []}
        with pytest.raises(ValueError, match="pinned or hidden"):
            curation.curate(conn, town.slug, {**base, "action": "remove", "document_id": ids[1], "reason": "x"}, author="ed")
        with pytest.raises(ValueError, match="pinned or hidden"):
            curation.curate(conn, town.slug, {"topic_id": TID, "target_kind": "mention", "action": "pin", "ref": "x"}, author="ed")
        with pytest.raises(ValueError, match="no document"):
            curation.curate(conn, town.slug, {**base, "action": "pin", "document_id": 999999}, author="ed")


def test_dossier_honours_removed_figures_and_events(settings, tmp_path):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, mid = _topic_with_summary(conn)
        curation.curate(conn, town.slug, {"topic_id": TID, "target_kind": "key_number", "action": "remove", "unit": "usd",
                                          "value": 2610000, "label": "Shortfall", "reason": "wrong year"}, author="ed@x.org")
        curation.curate(conn, town.slug, {"topic_id": TID, "target_kind": "timeline", "action": "remove",
                                          "date": "2026-12-02", "meeting_id": mid, "entry": "Board asked for two budgets.",
                                          "reason": "didn't happen"}, author="ed@x.org")
        topic_passes.export_dossiers(conn, town.slug, tmp_path)
        src = (tmp_path / f"dossier-in-{TID}.md").read_text()
        block = src.split("EDITOR REMOVED (do not restate):")[1].split("EVIDENCE (")[0]
        assert "figure 2610000 usd" in block and "two budgets" in block

        page = {"topic_id": TID, "title": "x", "status": "open", "what_it_is": "The town's next budget.",
                "why_it_matters": "Tax bills may rise.", "who_decides": None, "next_deadline": None,
                "key_numbers": [{"label": "Projected levy shortfall", "value": 2610000, "unit": "usd", "as_of": None,
                                 "is_estimate": True, "role": "gap"}],
                "timeline": [{"date": "2026-12-02", "body": "Select Board", "entry": "The board asked for two budgets.",
                              "meeting_id": mid}],
                "open_questions": [], "risks": [], "opportunities": []}
        page["sources"] = [{"field": f, "index": None, "text": page[f], "evidence": ["E1"]} for f in ("what_it_is", "why_it_matters")]
        out = tmp_path / f"dossier-out-{TID}.json"
        out.write_text(json.dumps(page))
        problems = topic_passes.validate_dossier(out)
        assert any("removed by an editor" in p for p in problems)
        assert any("an editor removed this event" in p for p in problems)

        # A clean page imports; a removal made after export is still filtered on import.
        out.write_text(json.dumps({**page, "key_numbers": [], "timeline": []}))
        assert topic_passes.validate_dossier(out) == []
        res = topic_passes.import_dossiers(conn, town.slug, [out])
        assert res["imported"] == [TID]
        # The refresh report says what the import kept to.
        assert res["honoured"] == {TID: {"removed_kept_out": 2}}


def test_editors_add_and_password(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        editors.add(conn, "Ed@Example.org", "Ed", "a long enough password")
        with pytest.raises(ValueError, match="already"):
            editors.add(conn, "ed@example.org", "Ed", "a long enough password")
        row = conn.execute("SELECT email, role, password_hash FROM editors").fetchone()
        assert row["email"] == "ed@example.org" and row["role"] == "admin"
        assert editors.verify_password("a long enough password", row["password_hash"])
        editors.set_disabled(conn, "ed@example.org", True)
        assert editors.list_editors(conn)[0]["disabled_at"] is not None


def test_dossier_news_article_is_labeled_and_never_backs_a_figure_alone(settings, tmp_path):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, mid = _topic_with_summary(conn)
        doc, _ = db.upsert_document(
            conn, town.slug, source_id="blog", kind="news", external_key="news:blog:1", url="https://www.mysouthborough.com/a/",
            content_hash="n1", body="The override could reach $7 million, I think.", title="Override talk",
            published_at=None, content_type="text/plain", text_path=None, meta={})
        conn.execute(
            """INSERT INTO topic_mentions (town_slug, ref, topic_id, raw_topic_id, source, document_id, event_date, title, quote, found_by)
               VALUES (%s,'sweep:news',%s,%s,'sweep',%s,'2020-01-01','Override talk','could reach $7 million, or 37%%','model:x')""",
            (town.slug, TID, TID, doc))
        conn.commit()
        ev = topic_passes.evidence(conn, town.slug, TID)
        news = next(e for e in ev if e.get("document") == "Override talk")
        assert news["publisher"] == "mysouthborough.com (local news site, not a town record)"
        assert [e["id"] for e in ev if "publisher" in e] == [news["id"]]   # the meeting item is not labeled

        topic_passes.export_dossiers(conn, town.slug, tmp_path, topic_ids=[TID])
        out = tmp_path / f"dossier-out-{TID}.json"

        def problems(text, evidence, numbers=()):
            out.write_text(json.dumps({
                "topic_id": TID, "title": "x", "status": "open", "what_it_is": text, "why_it_matters": "", "who_decides": None,
                "next_deadline": None, "key_numbers": list(numbers), "timeline": [], "open_questions": [], "risks": [],
                "opportunities": [], "sources": [{"field": "what_it_is", "index": None, "text": text, "evidence": evidence}]}))
            return topic_passes.validate_dossier(out)

        n, item = news["id"], next(e["id"] for e in ev if e.get("meeting_id") == mid)
        assert any("name the publication" in p for p in problems("An override is being discussed.", [n]))
        assert problems("My Southborough reported that an override is being discussed.", [n]) == []
        assert problems("An override is being discussed.", [n, item]) == []
        assert any("only in a news article" in p for p in problems("MySouthborough reported an override of $7 million.", [n]))
        assert any("only in a news article" in p for p in problems("The override could be 37% of the budget.", [n, item]))
        assert problems("The shortfall is about $2.61 million.", [item, n]) == []
        kn = {"label": "Override", "value": 7000000, "unit": "usd", "as_of": None, "is_estimate": True, "role": "gap",
              "scope": "whole", "stage": None}
        assert any("key number 'Override'" in p and "news article" in p
                   for p in problems("The town is planning its budget.", [item], [kn]))


def test_dossier_sentence_sources(settings, tmp_path):  # noqa: F811
    """Every sentence names the evidence that states it; figures must be printed there; import stores links."""
    with db.connect(settings.database_url) as conn:
        town, mid = _topic_with_summary(conn)
        topic_passes.export_dossiers(conn, town.slug, tmp_path)
        manifest = json.loads((tmp_path / "dossiers-manifest.json").read_text())[TID]
        assert manifest["evidence_to"]["E1"] == {"meeting": mid, "item": 0}
        assert '"_to"' not in (tmp_path / f"dossier-in-{TID}.md").read_text()

        page = {"topic_id": TID, "title": "x", "status": "open",
                "what_it_is": "The town is planning its FY28 budget. Proposition 2½ limits yearly tax increases.",
                "why_it_matters": "The shortfall is about $2.61 million. Taxes could rise $9 million.",
                "who_decides": None, "next_deadline": None, "key_numbers": [], "timeline": [],
                "open_questions": [], "risks": ["Cuts to services."], "opportunities": []}
        src = [{"field": "what_it_is", "index": None, "text": "The town is planning its FY28 budget.", "evidence": ["E1"]},
               {"field": "what_it_is", "index": None, "text": "Proposition 2½ limits yearly tax increases.", "evidence": []},
               {"field": "why_it_matters", "index": None, "text": "The shortfall is about $2.61 million.", "evidence": ["E1"]},
               {"field": "why_it_matters", "index": None, "text": "Taxes could rise $9 million.", "evidence": ["E7"]}]
        out = tmp_path / f"dossier-out-{TID}.json"
        out.write_text(json.dumps({**page, "sources": src}))
        problems = topic_passes.validate_dossier(out)
        assert any("E7 not in EVIDENCE" in p for p in problems)
        assert any("$9 million is not printed" in p for p in problems)
        assert any("risks: entries [0]" in p for p in problems)

        src[3] = {"field": "why_it_matters", "index": None, "text": "Taxes could rise.", "evidence": ["E1"]}
        out.write_text(json.dumps({**page, "sources": src[:3]}))
        assert any("'Taxes could rise $9 million.' has no entry" in p for p in topic_passes.validate_dossier(out))

        page["why_it_matters"] = "The shortfall is about $2.61 million. Taxes could rise."
        src.append({"field": "risks", "index": 0, "text": "Cuts to services.", "evidence": ["E1", "E1"]})
        out.write_text(json.dumps({**page, "sources": src}))
        assert topic_passes.validate_dossier(out) == []
        assert topic_passes.import_dossiers(conn, town.slug, [out])["imported"] == [TID]
        data = conn.execute("SELECT data FROM topics WHERE topic_id=%s", (TID,)).fetchone()["data"]
        by = {(s["field"], s["text"]): s["cites"] for s in data["sources"]}
        assert by[("why_it_matters", "The shortfall is about $2.61 million.")] == [{"meeting": mid, "item": 0}]
        assert by[("what_it_is", "Proposition 2½ limits yearly tax increases.")] == []
        assert by[("risks", "Cuts to services.")] == [{"meeting": mid, "item": 0}]   # duplicates dropped


def test_each_timeline_entry_of_a_meeting_is_hidden_on_its_own(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, mid = _topic_with_summary(conn)

        def hide(entry, action="hide"):
            return curation.curate(conn, town.slug, {"topic_id": TID, "target_kind": "timeline", "action": action,
                                                     "date": "2026-12-09", "meeting_id": mid, "entry": entry,
                                                     "reason": "duplicate"}, author="ed@example.org")

        def live():
            return sorted((c["action"], c["payload"]["entry"]) for c in curation.live(conn, town.slug, TID))

        first = hide("The committee voted 5-0 on the budget")
        hide("The enrollment report showed 1,214 students")
        assert [e for _, e in live()] == ["The committee voted 5-0 on the budget",
                                          "The enrollment report showed 1,214 students"]
        hide("The committee voted 5-0 on the budget", "remove")   # the same entry again replaces its own decision
        assert live() == [("hide", "The enrollment report showed 1,214 students"),
                          ("remove", "The committee voted 5-0 on the budget")]
        assert conn.execute("SELECT revoked_at FROM curations WHERE id=%s", (first["id"],)).fetchone()["revoked_at"]
