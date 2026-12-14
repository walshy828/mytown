"""The MCP server: question tools over seeded data, the admin gate, and the export -> submit -> import loop."""
from __future__ import annotations

import asyncio
import json

from mcp import Client
from test_ai import _seed, meeting_summary
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_topics_db import PAGES, _town

from towndigest import db, rank, sweep, topics
from towndigest.ai.schemas import MeetingSummary
from towndigest.ai.summarize import store_summary
from towndigest.mcp_server import build_server


def _call(server, *calls):
    async def go():
        async with Client(server) as c:
            out = []
            for name, args in calls:
                r = await c.call_tool(name, args)
                text = r.content[0].text if r.content else ""
                out.append((r.is_error, r.structured_content if r.structured_content is not None else _json(text)))
            return out
    return asyncio.run(go())


def _json(text):
    try:
        return json.loads(text)
    except ValueError:
        return text


def _data(conn, town):
    mid = _seed(conn, town.slug)
    store_summary(conn, mid, town.slug, MeetingSummary.model_validate(meeting_summary()),
                  source="test", provider="fake", model=None, input_hash="h")
    topics.create_topic(conn, town.slug, {"title": "Costco", "topic_id": "costco", "brief": "The proposed Costco store.",
                                          "search_terms": ["Costco"], "exclude_terms": ["gift card"]})
    db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="pb:1",
                       url="https://x/pb1", content_hash="p1", body=PAGES, meta={})
    conn.commit()
    sweep.chunk_documents(conn, town.slug)
    return mid


def test_read_tools(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        mid = _data(conn, town)
        scores = rank.topic_scores(conn, town.slug)
    server = build_server(settings, town, admin=False)
    (e1, ov), (e2, tp), (e3, sr), (e4, mt), (e5, miss), (e6, doc) = _call(
        server, ("town_overview", {}), ("get_topic", {"topic_id": "fy28-budget-override"}),
        ("search", {"query": "Coslin", "kinds": ["documents"]}), ("get_meeting", {"meeting_id": mid}),
        ("get_topic", {"topic_id": "budget"}), ("get_document", {"document_id": 0}))
    (e7, sc), = _call(server, ("search", {"query": "costco", "sort": "newest"}))
    assert not (e1 or e2 or e3 or e4 or e7)
    assert sc["topics"][0]["topic_id"] == "costco" and sc["topics"][0]["name_match"]      # found by its name
    assert sr["totals"]["documents"]["items"] == 1 and sr["results"][0]["doc_hits"] >= 1
    assert ov["five"][0]["topic_id"] == scores[0]["topic_id"] == "fy28-budget-override"
    assert tp["evidence"][0]["link"].endswith(f"/meetings/{mid}") and tp["score"]["rank"] == 1
    assert sr["results"][0]["page"] == 1 and sr["results"][0]["link"] == "https://x/pb1#page=1"
    assert mt["summary"]["headline"] and mt["topics"][0]["topic_id"] == "fy28-budget-override"
    assert e5 and "did you mean: fy28-budget-override" in miss
    assert e6                                                                     # no document 0


def test_read_only_has_no_admin_tools(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)

    async def names(admin):
        async with Client(build_server(settings, town, admin=admin)) as c:
            return {t.name for t in (await c.list_tools()).tools}
    ro, full = asyncio.run(names(False)), asyncio.run(names(True))
    assert "search" in ro and not ro & {"create_topic", "merge_topics", "import_work", "submit_work"}
    assert {"create_topic", "merge_topics", "export_work", "import_work", "start_enrichment", "get_run", "stop_run"} <= full


def test_find_judge_submit_import(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        _data(conn, town)
    server = build_server(settings, town)
    [(e1, found), (e2, ex)] = _call(server, ("find_topic_content", {"topic_id": "costco"}),
                                    ("export_work", {"kind": "judge", "topic_ids": ["costco"]}))
    assert not e1 and found["new_matches"] == 1 and found["waiting_to_judge"] == 1
    assert not e2 and ex["files"] == ["judge-in-001.json"] and ex["agent"].startswith("town-triage")
    task = json.loads(open(f"{ex['dir']}/judge-in-001.json").read())
    cid = task["candidates"][0]["candidate_id"]
    good = {"verdicts": [{"candidate_id": cid, "verdict": "about", "confidence": "high",
                          "quote": "Planning Board hearing on the Costco site plan", "note": "Site plan hearing."}]}
    bad = {"verdicts": [{**good["verdicts"][0], "quote": "Costco was approved"}]}
    [(e3, sub1), (e4, sub2), (e5, esc), (e6, imp)] = _call(
        server, ("submit_work", {"dir": ex["dir"], "file_name": "judge-out-001.json", "content": bad}),
        ("submit_work", {"dir": ex["dir"], "file_name": "judge-out-001.json", "content": good}),
        ("submit_work", {"dir": ex["dir"], "file_name": "../../../x.json", "content": good}),
        ("import_work", {"files": [f"{ex['dir']}/judge-out-001.json"], "model": "test"}))
    assert not sub1["ok"] and any("not in the passage" in p for p in sub1["problems"])
    assert sub2["ok"] and e5 and imp["judge"]["verdicts"] == {"about": 1}
    with db.connect(settings.database_url) as conn:
        assert conn.execute("SELECT count(*) AS n FROM topic_mentions WHERE source='sweep' AND topic_id='costco'").fetchone()["n"] == 1


def test_rank_featured_and_boost(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        _data(conn, town)
        for i in range(6):
            topics.create_topic(conn, town.slug, {"title": f"Quiet {i}", "topic_id": f"quiet-{i}"})
        r = {x["topic_id"]: x for x in rank.topic_scores(conn, town.slug)}
        assert r["fy28-budget-override"]["rank"] == 1 and r["fy28-budget-override"]["score"] == 100
        topics.update_topic(conn, town.slug, "quiet-5", {"featured": True, "boost": 10})
        r = {x["topic_id"]: x for x in rank.topic_scores(conn, town.slug)}
        assert r["quiet-5"]["rank"] <= rank.TOP_N and r["quiet-5"]["score"] == 10 and r["quiet-5"]["base_score"] == 0


def test_interest_points_and_merge(settings):  # noqa: F811
    assert rank.interest_points(24, 5) == 0 and rank.interest_points(25, 0) == 0
    assert rank.interest_points(25, 25) == 3 and rank.interest_points(1000, 10) == 10
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        _data(conn, town)
        for i in range(3):
            topics.create_topic(conn, town.slug, {"title": f"Read {i}", "topic_id": f"read-{i}"})
        for tid, n in (("read-0", 10), ("read-1", 10), ("costco", 60)):
            conn.execute("INSERT INTO topic_views_daily (town_slug, topic_id, day, uniques) VALUES (%s,%s,current_date,%s)",
                         (town.slug, tid, n))
        conn.commit()
        r = {x["topic_id"]: x for x in rank.topic_scores(conn, town.slug)}
        assert r["costco"]["readers_14d"] == 60 and r["costco"]["interest"] == 9          # median 10 → 10·log2(7)/3 = 9.4
        assert r["read-0"]["interest"] == 0                                               # under 25 readers
        assert r["costco"]["score"] == r["costco"]["base_score"] + 9
        topics.merge_topics(conn, town.slug, "read-0", "costco")
        n = conn.execute("SELECT uniques FROM topic_views_daily WHERE topic_id='costco'").fetchone()["uniques"]
        assert n == 70


def test_static_tokens():
    from towndigest.mcp_server import ADMIN_SCOPE, READ_SCOPE, StaticTokens
    t = StaticTokens("me=" + "a" * 32 + ":admin, phone=" + "b" * 32 + ":read")
    admin, reader = asyncio.run(t.verify_token("a" * 32)), asyncio.run(t.verify_token("b" * 32))
    assert admin.client_id == "me" and ADMIN_SCOPE in admin.scopes
    assert reader.scopes == [READ_SCOPE] and asyncio.run(t.verify_token("c" * 32)) is None
    for bad in ("", "x=short:read", "x=" + "a" * 32 + ":write"):
        try:
            StaticTokens(bad)
            raise AssertionError(bad)
        except ValueError:
            pass


def test_gap_tools(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town = _town(conn)
        _data(conn, town)
        doc = conn.execute("SELECT id FROM documents WHERE external_key='pb:1'").fetchone()["id"]
    server = build_server(settings, town)
    (e1, added), (e2, bad), (e3, listed), (e4, answered), (e5, open_now) = _call(
        server,
        ("add_gap", {"what": "When does the traffic study come back?", "who": "planning-board", "topic_id": "costco",
                     "ask": "When is the peer review of the traffic study due?",
                     "known": [{"text": "The board reviewed the traffic study.", "cite": {"doc": doc, "page": 1}}]}),
        ("add_gap", {"what": "Bad cite", "known": [{"text": "x", "cite": {"doc": doc, "page": 99}}]}),
        ("list_gaps", {"topic_id": "costco"}),
        ("answer_gap", {"gap_key": "costco:when-does-the-traffic-study-come-back", "text": "Due in January.",
                        "citation": f"doc {doc} p 1"}),
        ("list_gaps", {"topic_id": "costco"}))
    assert not (e1 or e3 or e4 or e5) and e2
    assert added["who"] == "planning-board" and added["origin"] == "editor" and added["created_by"].startswith("assistant")
    assert listed["count"] == 1 and listed["gaps"][0]["link"].endswith("/topics/costco")
    assert answered["status"] == "answered" and open_now["count"] == 0
    names = {t.name for t in asyncio.run(build_server(settings, town, admin=False).list_tools())}
    assert "list_gaps" in names and "add_gap" not in names
