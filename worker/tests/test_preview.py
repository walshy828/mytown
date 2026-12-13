"""Meeting previews (Pass P): the checker that guards agent and API output (no database)."""
from towndigest.ai.preview import MeetingPreview, check_preview

AGENDA = """Meeting of the Planning Board
6:30 PM   PUBLIC HEARINGS:   21 Coslin Dr. (Costco)  Traffic Analysis – Nitsch Engineering Peer Review
Decision Due Dates:
21 Coslin Dr. (Costco) –   MSPA (60 Days) – Extended to January 8, 2027"""
PACKET = "--- page 1 ---\nCover\n--- page 2 ---\nThe applicant proposes 895 parking spaces on the site plan."
ENTRY = {"meeting_id": 630, "agenda": AGENDA, "packet": PACKET, "topics": ["costco-dell-site"], "input_hash": "x"}


def item(**kw):
    base = {"time": "6:30 PM", "title": "Costco site plan", "agenda_quote": "21 Coslin Dr. (Costco) Traffic Analysis",
            "kind": "hearing", "what": "A store with 895 parking spaces.", "ask": None, "history": None,
            "public_input": True, "decision_due": "2027-01-08", "topic_id": "costco-dell-site",
            "packet": [{"page": 2, "what": "895 parking spaces.", "quote": "proposes 895 parking spaces"}]}
    return base | kw


def preview(*items, caveats=()):
    return MeetingPreview.model_validate({"meeting_id": 630, "headline": "Costco hearing.", "start_time": "6:30 PM",
                                          "location": None, "remote": None, "items": list(items), "caveats": list(caveats)})


def test_good_preview_passes():
    assert check_preview(preview(item()), ENTRY) == []


def test_quote_topic_date_and_figure_are_checked():
    bad = item(agenda_quote="Costco wants a gas station", topic_id="made-up", decision_due="2027-01-09",
               what="It costs $5,000,000.", packet=[{"page": 2, "what": "x", "quote": "not on the page"}])
    problems = " | ".join(check_preview(preview(bad), ENTRY))
    for want in ("agenda_quote is not in the agenda", "not in KNOWN TOPICS", "not printed in the agenda",
                 "$5,000,000", "quote not found on packet page 2"):
        assert want in problems


def test_no_packet_means_no_packet_refs():
    assert any("no packet" in p for p in check_preview(preview(item()), ENTRY | {"packet": None}))


def test_empty_agenda_needs_a_caveat():
    assert check_preview(preview(), ENTRY)
    assert check_preview(preview(caveats=["The agenda lists no items."]), ENTRY) == []
