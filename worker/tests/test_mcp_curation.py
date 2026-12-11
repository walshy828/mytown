"""Editor curation through the assistant tools (design build step 7): list, curate, add, correct, undo."""
from __future__ import annotations

from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_corrections import TID, _meeting
from test_mcp import _call

from towndigest import db
from towndigest.mcp_server import build_server


def test_curation_tools_round_trip(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, mid, doc = _meeting(conn)
    server = build_server(settings, town)

    [(err, topic)] = _call(server, ("get_topic", {"topic_id": TID}))
    assert not err
    ref = next(e["ref"] for e in topic["evidence"] if e["meeting_id"] == mid)

    out = _call(server,
                ("correct_source", {"meeting_id": mid, "item_index": 0, "wrong": "$2.61M", "right": "$2,900,000",
                                    "cite": f"doc {doc} p 1", "reason": "packet"}),
                ("correct_source", {"meeting_id": mid, "item_index": 0, "wrong": "$2.61M", "right": "$2,850,000",
                                    "cite": f"doc {doc} p 1", "reason": "The packet prints $2.85M"}),
                ("add_editor_content", {"topic_id": TID, "kind": "note", "body": "Watch the free cash vote."}),
                ("add_editor_content", {"topic_id": TID, "kind": "key_number", "citations": [f"doc {doc} p 1"],
                                        "data": {"label": "Shortfall", "value": 3000000, "unit": "usd"}}),
                ("curate", {"topic_id": TID, "target_kind": "mention", "action": "remove", "ref": ref}),
                ("curate", {"topic_id": TID, "target_kind": "mention", "action": "hide", "ref": ref}),
                ("list_curations", {}))
    (e0, bad_fig), (e1, fixed), (e2, note), (e3, bad_kn), (e4, no_reason), (e5, hidden), (e6, listed) = out
    assert e0 and "2900000 isn't printed" in bad_fig
    assert not e1 and fixed["link"].endswith(f"/meetings/{mid}#item-0")
    assert not e2 and note["kind"] == "note"
    assert e3 and "3000000 isn't printed" in bad_kn
    assert e4 and "say why" in no_reason
    assert not e5
    assert [c["id"] for c in listed["corrections"]] == [fixed["id"]] and listed["needs_review"] == 0
    assert listed["corrections"][0]["author"] == "assistant (local)"
    assert [a["id"] for a in listed["editor_content"]] == [note["id"]]
    assert [c["action"] for c in listed["curations"]] == ["hide"]

    with db.connect(settings.database_url) as conn:
        it = conn.execute("SELECT summary FROM meeting_summaries WHERE meeting_id=%s", (mid,)).fetchone()["summary"]["items"][0]
        assert it["amounts"][0]["amount_usd"] == 2850000

    out = _call(server,
                ("undo_editor_change", {"kind": "correction", "id": fixed["id"]}),
                ("undo_editor_change", {"kind": "editor_content", "id": note["id"]}),
                ("undo_editor_change", {"kind": "curation", "id": listed["curations"][0]["id"]}),
                ("list_curations", {}))
    assert not any(e for e, _ in out)
    left = out[-1][1]
    assert left["corrections"] == [] and left["editor_content"] == [] and left["curations"] == []
    with db.connect(settings.database_url) as conn:
        row = conn.execute("SELECT summary, summary_ai FROM meeting_summaries WHERE meeting_id=%s", (mid,)).fetchone()
        assert row["summary_ai"] is None and row["summary"]["items"][0]["amounts"][0]["amount_usd"] == 2610000


def test_curation_tools_are_admin_only(settings):  # noqa: F811
    import asyncio

    from mcp import Client

    with db.connect(settings.database_url) as conn:
        from test_topics_db import _town
        town = _town(conn)

    async def names(admin):
        async with Client(build_server(settings, town, admin=admin)) as c:
            return {t.name for t in (await c.list_tools()).tools}
    tools = {"list_curations", "curate", "add_editor_content", "correct_source", "undo_editor_change"}
    assert not asyncio.run(names(False)) & tools and tools <= asyncio.run(names(True))
