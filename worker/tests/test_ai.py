"""AI layer with a fake provider (no network, no key): summaries, caching by input hash, digest,
topic history, Claude Desktop import/export."""
from __future__ import annotations

import json
from datetime import date

from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db
from towndigest.ai import pipeline
from towndigest.ai.providers import Result
from towndigest.ai.schemas import MeetingSummary, WeeklyDigest, strict_schema
from towndigest.config import load_town


def _decision(status="none", **kw):
    return {"status": status, "outcome": None, "vote": None, "next_step": None, "decide_by": None,
            "decided_by_body": None, **kw}


def meeting_summary(headline="Board set budget guidance") -> dict:
    return {
        "headline": headline, "news_headline": "Board asks departments for two FY28 budgets ahead of override vote",
        "summary": "The board asked for two budgets.", "detailed_summary": "Longer text.",
        "importance": "high",
        "items": [{
            "title": "FY28 budget guidance", "summary": "Departments prepare Budget A and Budget B.",
            "category": "money", "topic": "FY28 budget and override", "topic_id": "fy28-budget-override",
            "kind": "discussion",
            "amounts": [{"label": "Projected levy shortfall", "amount_usd": 2610000, "is_estimate": True}],
            "tax_impact": {"level": "high", "note": "An override may be proposed."},
            "decision": _decision("scheduled", next_step="Budget vote", decide_by="2027-01-05", decided_by_body="Select Board"),
            "risks": ["Override may fail"], "opportunities": [], "transcript_times": ["0:03:34"],
        }],
        "deadlines": [{"date": "2026-12-15", "what": "Capital vote", "body": "Select Board"}],
        "people": [{"name": "Jane Doe", "role": "Select Board chair", "name_confidence": "unsure"}],
        "public_comment": {"count": 2, "themes": ["school budget"]},
        "volunteer_opportunities": [], "open_questions": [], "caveats": [],
    }


def weekly_digest(meeting_id: int) -> dict:
    return {
        "headlines": ["Override likely", "Governance report due", "Atwood cleanup"],
        "basics": "The town is preparing for a tight budget year.",
        "items": [{"section": "money", "topic_id": "fy28-budget-override", "title": "Two budgets",
                   "summary": "Departments prepare two budgets.", "board": "Select Board", "meeting_date": "2026-12-02",
                   "meeting_ids": [meeting_id], "tax_impact": {"level": "high", "note": None}, "decision": _decision()}],
        "coming_up": [{"date": "2026-12-15", "body": "Select Board", "what": "Capital vote", "topic_ids": ["fy28-budget-override"]}],
        "topic_updates": [{
            "topic_id": "fy28-budget-override", "title": "FY28 budget and override", "status": "open",
            "what_it_is": "The town may ask voters to raise taxes above the usual limit.", "why_it_matters": "Tax bills.",
            "who_decides": "Town Meeting, then voters", "next_deadline": {"date": "2027-03-20", "what": "Town Meeting", "body": "Town Meeting"},
            "key_numbers": [{"label": "Levy shortfall", "value": 2610000, "unit": "usd", "as_of": "2026-12", "is_estimate": True}],
            "timeline": [{"date": "2026-12-02", "body": "Select Board", "entry": "Board set budget guidance.", "meeting_id": meeting_id},
                         {"date": "2026-12-03", "body": "Select Board", "entry": "Bogus id is dropped.", "meeting_id": 999999}],
            "open_questions": [], "risks": ["Override may fail"], "opportunities": [],
        }],
        "risks": ["Override may fail"], "opportunities": [], "volunteer": None,
    }


class FakeProvider:
    name, model = "fake", "fake-1"

    def __init__(self, meeting_id_for_digest=None):
        self.calls: list[tuple[str, str]] = []
        self.meeting_id_for_digest = meeting_id_for_digest

    def generate(self, system, prompt, schema, *, max_output_tokens=16000):
        self.calls.append((schema.__name__, prompt))
        if schema is MeetingSummary:
            data = MeetingSummary.model_validate(meeting_summary())
        else:
            data = WeeklyDigest.model_validate(weekly_digest(self.meeting_id_for_digest))
        return Result(data, self.name, self.model, {"input_tokens": len(prompt) // 4, "output_tokens": 500})


def _seed(conn, town_slug, topic=True):
    """A held Select Board meeting with a transcript, plus a canceled meeting and an agenda-only one. topic: the topic
    meeting_summary() names exists already (an unknown id is only held)."""
    if topic:
        conn.execute("""INSERT INTO topics (town_slug, topic_id, title) VALUES (%s,'fy28-budget-override','FY28 budget and override')""",
                     (town_slug,))
    board = conn.execute("SELECT id FROM boards WHERE town_slug=%s AND slug='select-board'", (town_slug,)).fetchone()["id"]
    mid = db.upsert_meeting(conn, town_slug, board, date(2026, 12, 2), title=None, status="held", flags=[],
                            video_urls=[], source_refs={})
    db.upsert_document(conn, town_slug, source_id="youtube", kind="transcript", external_key="yt:X", url="https://y/X",
                       content_hash="h1", body="[0:03:34] Call to order. Budgets, budgets, budgets.", meeting_id=mid,
                       text_path="southborough-ma/raw/youtube/x.md", meta={"caption_kind": "auto"})
    other = db.upsert_meeting(conn, town_slug, board, date(2026, 12, 1), title=None, status="held", flags=[],
                              video_urls=[], source_refs={})
    db.upsert_document(conn, town_slug, source_id="agendacenter", kind="agenda", external_key="ag:1", url="https://a/1",
                       content_hash="a1", body="Agenda only", meeting_id=other)
    conn.commit()
    return mid


def test_summaries_digest_topics(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        mid = _seed(conn, town.slug)

    fake = FakeProvider(meeting_id_for_digest=mid)
    today = date(2026, 12, 5)
    out = pipeline.summarize_step(settings, town, provider=fake, today=today)
    assert [s["meeting_id"] for s in out["api"]["summarized"]] == [mid]    # agenda-only meeting skipped
    assert "BOARD: Select Board" in fake.calls[0][1] and "TRANSCRIPT (automatic captions)" in fake.calls[0][1]

    # Unchanged inputs → no new call. New minutes → re-summarized.
    pipeline.summarize_step(settings, town, provider=fake, today=today)
    assert len(fake.calls) == 1
    with db.connect(settings.database_url) as conn:
        db.upsert_document(conn, town.slug, source_id="agendacenter", kind="minutes", external_key="min:X",
                           url="https://m/X", content_hash="m1", body="Voted 5-0.", meeting_id=mid)
        conn.commit()
    pipeline.summarize_step(settings, town, provider=fake, today=today)
    assert len(fake.calls) == 2 and "MINUTES" in fake.calls[1][1]

    d = pipeline.digest_step(settings, town, provider=fake, end=today, notify_push=False)
    assert d["week"] == "2026-W49" and d["headlines"][0] == "Override likely"
    with db.connect(settings.database_url) as conn:
        row = conn.execute("SELECT digest, markdown FROM digests WHERE week='2026-W49'").fetchone()
        assert row["digest"]["coverage"]["read"] == ["Select Board 2026-12-02"]
        assert "## Money" in row["markdown"] and "Coming up" in row["markdown"]
        topic = conn.execute("SELECT title, data, first_seen FROM topics WHERE topic_id='fy28-budget-override'").fetchone()
        assert topic["data"]["key_numbers"][0]["value"] == 2610000 and topic["first_seen"] == date(2026, 12, 2)
        ev = conn.execute("SELECT entry, meeting_id FROM topic_events ORDER BY event_date").fetchall()
        assert ev[0]["meeting_id"] == mid and ev[1]["meeting_id"] is None
    assert (settings.data_dir / town.slug / "digest" / "weekly" / "2026-W49.md").exists()

    # Re-running the digest doesn't duplicate topic history.
    pipeline.digest_step(settings, town, provider=fake, end=today, notify_push=False)
    with db.connect(settings.database_url) as conn:
        assert conn.execute("SELECT count(*) AS n FROM topic_events").fetchone()["n"] == 2


def test_claude_desktop_roundtrip(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        mid = _seed(conn, town.slug)

    class NoProvider:  # simulate "no API key": summarize_step gets provider=None via get_provider
        pass

    import towndigest.ai.pipeline as p
    orig = p.get_provider
    p.get_provider = lambda purpose="meeting": None
    try:
        out = p.summarize_step(settings, town, today=date(2026, 12, 5))
        assert out["pending_for_claude"] == 1
        fc = settings.data_dir / town.slug / "for-claude"
        pending = json.loads((fc / "pending_meetings.json").read_text())
        assert pending[0]["meeting_id"] == mid
        assert pending[0]["files"][0]["path"] == "../raw/youtube/x.md"
        schema = json.loads((fc / "schemas" / "meeting_summary.schema.json").read_text())
        assert schema == strict_schema(MeetingSummary)

        inbox = settings.data_dir / town.slug / "inbox" / "summaries"
        (inbox / f"meeting-{mid}.json").write_text(json.dumps(
            {"type": "meeting_summary", "meeting_id": mid, "summary": meeting_summary("From Claude Desktop")}))
        bad = meeting_summary()
        del bad["headline"]
        (inbox / "meeting-bad.json").write_text(json.dumps({"type": "meeting_summary", "meeting_id": mid, "summary": bad}))
        (inbox / "digest-2026-W49.json").write_text(json.dumps(
            {"type": "weekly_digest", "week": "2026-W49", "end": "2026-12-05", "digest": weekly_digest(mid)}))

        out = p.summarize_step(settings, town, today=date(2026, 12, 5))
        assert sorted(out["claude_desktop"]["imported"]) == ["digest-2026-W49.json", f"meeting-{mid}.json"]
        assert out["claude_desktop"]["rejected"][0]["file"] == "meeting-bad.json"
        assert (inbox / "rejected" / "meeting-bad.error.txt").exists()
        assert out["pending_for_claude"] == 0      # summarized now, nothing pending
        with db.connect(settings.database_url) as conn:
            s = conn.execute("SELECT source, summary->>'headline' AS h FROM meeting_summaries WHERE meeting_id=%s", (mid,)).fetchone()
            assert s == {"source": "claude_desktop", "h": "From Claude Desktop"}
            assert conn.execute("SELECT source FROM digests WHERE week='2026-W49'").fetchone()["source"] == "claude_desktop"
    finally:
        p.get_provider = orig


def test_strict_schema_shape():
    s = strict_schema(WeeklyDigest)
    item = s["properties"]["items"]["items"]
    assert item["additionalProperties"] is False and "title" in item["required"]
    assert "$ref" not in json.dumps(s) and "$defs" not in s


def test_scan_note_wording():
    from towndigest.ai.summarize import scan_note
    assert scan_note("minutes", {"text_method": "ocr", "ocr_confidence": 93.4}) == (
        "The minutes text came from a scanned document read by OCR (OCR confidence 93%), "
        "so names and numbers may contain reading errors.")
    assert scan_note("packet", {"text_method": "mixed", "ocr_pages": [7]}).startswith(
        "Page 7 of the packet came from a scanned document read by OCR,")
