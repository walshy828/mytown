"""Document cards (Pass A): splitting, quote checks, and the export -> validate -> import round trip."""
from __future__ import annotations

import json

from towndigest import db
from towndigest.ai import cards
from towndigest.ai.schemas import DocumentCard, MeetingSummary, strict_schema
from towndigest.config import load_town
from test_collect_db import ROOT, settings  # noqa: F401 - pytest fixture

BODY = ("--- page 1 ---\nANNUAL REPORT 2025\n"
        "--- page 2 ---\nPUBLIC WORKS\nThe department plowed 85 miles of road and resurfaced Main Street.\n"
        "Next year we will replace the Atwood tank.\n"
        "--- page 3 ---\nLIBRARY\nCirculation reached 120,400 items in FY2025.\n")


def card(quote="Circulation reached 120,400 items", page=3, goal_ids=()) -> dict:
    return {
        "doc_type": "report", "title": "Annual Town Report 2025", "issued_by": None, "date": "2025", "period": "calendar 2025",
        "headline": "Libraries busy", "summary": "A report.", "importance": "medium",
        "sections": [{
            "name": "Library", "body": "library", "pages": [3, 3], "continues": False, "summary": "Lent books.",
            "staff": [], "money": [], "commitments": [], "accomplishments": [], "challenges": [], "initiatives": [],
            "goal_ids": list(goal_ids),
            "metrics": [{"label": "Circulation", "value": 120400, "unit": "count", "period": "FY2025", "is_estimate": False,
                         "source": {"page": page, "quote": quote}}],
        }],
        "places": [], "deadlines": [], "caveats": [],
    }


def test_split_parts_whole_pages():
    pages = cards.split_pages(BODY)
    assert list(pages) == [1, 2, 3]
    assert cards.split_parts(BODY, max_chars=10_000) == [(1, 3)]
    assert cards.split_parts(BODY, max_chars=100) == [(1, 1), (2, 2), (3, 3)]
    assert cards.split_parts("no markers here") == [(1, 1)]
    ocr = cards.split_pages("--- page 1 (scanned; text read by OCR) ---\nCOVER\n--- page 2 ---\nText\n")
    assert ocr == {1: "\nCOVER\n", 2: "\nText\n"}
    # spacing alone doesn't change a part
    assert cards.part_hash({1: "OPEN  SPACE\n"}, 1, 1) == cards.part_hash({1: "OPEN SPACE "}, 1, 1)


def test_check_card_quotes_and_pages():
    pages = cards.split_pages(BODY)
    ok = DocumentCard.model_validate(card())
    assert cards.check_card(ok, pages, 1, 3) == []
    # case and punctuation around words don't matter, and "..." joins fragments; digits must match as written
    assert cards.check_card(DocumentCard.model_validate(card(quote="circulation reached 120400 ITEMS")), pages, 1, 3) != []
    assert cards.check_card(DocumentCard.model_validate(card(quote="CIRCULATION reached 120,400 items...FY2025")), pages, 1, 3) == []
    made_up = cards.check_card(DocumentCard.model_validate(card(quote="Circulation fell to 90,000")), pages, 1, 3)
    assert made_up and "quote not found" in made_up[0]
    assert "outside this part" in cards.check_card(ok, pages, 1, 2)[0]
    # goal tagging stopped: an older file that still has goal ids loads, and they aren't checked
    assert cards.check_card(DocumentCard.model_validate(card(goal_ids=["nope"])), pages, 1, 3) == []


def test_card_schema_is_strict():
    s = strict_schema(DocumentCard)
    assert "$ref" not in json.dumps(s)
    assert "goal_ids" not in json.dumps(s) and "goal_ids" not in json.dumps(strict_schema(MeetingSummary))
    sec = s["properties"]["sections"]["items"]
    assert sec["additionalProperties"] is False and "metrics" in sec["required"]


def test_export_validate_import(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        doc_id, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="ar:2025",
                                    url="https://x/ar2025", content_hash="c1", body=BODY, meta={"pages": 3})
        conn.commit()
        out = tmp_path / "cards"
        written = cards.export_cards(conn, town.slug, town.name, out, doc_ids=[doc_id])
        assert [(w["part"], w["page_from"], w["page_to"]) for w in written] == [(1, 1, 3)]
        name = f"{doc_id}-1"
        assert "--- page 3 ---" in (out / f"card-in-{name}.md").read_text()

        good = out / f"card-out-{name}.json"
        good.write_text(json.dumps(card()))
        assert cards.validate_file(good) == []
        res = cards.import_cards(conn, town.slug, [good])
        assert res == {"imported": [name], "rejected": []}
        row = conn.execute("SELECT parts, page_from, page_to, card FROM document_cards WHERE document_id=%s", (doc_id,)).fetchone()
        assert (row["parts"], row["page_from"], row["page_to"]) == (1, 1, 3)
        assert row["card"]["sections"][0]["metrics"][0]["value"] == 120400

        # a current card is not exported again; an invented quote is rejected
        assert cards.export_cards(conn, town.slug, town.name, out, doc_ids=[doc_id]) == []
        good.write_text(json.dumps(card(quote="Circulation fell to 90,000")))
        assert cards.validate_file(good)
        assert cards.import_cards(conn, town.slug, [good])["rejected"]


def test_doc_parts_keeps_carded_ranges():
    assert cards.doc_parts(BODY, [(1, 2), (3, 3)]) == [(1, 2), (3, 3)]
    assert cards.doc_parts(BODY, [(2, 3)]) == [(1, 1), (2, 3)]                    # the gap before is split afresh
    assert cards.doc_parts(BODY, [(3, 3)], max_chars=10_000) == [(1, 2), (3, 3)]
    assert cards.doc_parts(BODY, [(1, 2), (2, 3)]) == [(1, 2), (3, 3)]             # an overlapping range is dropped
    assert cards.doc_parts(BODY, [(4, 9)]) == cards.split_parts(BODY)              # pages that don't exist
    # a change on page 3 changes only the part that holds page 3
    pages, changed = cards.split_pages(BODY), cards.split_pages(BODY.replace("120,400", "121,000"))
    assert cards.part_hash(pages, 1, 2) == cards.part_hash(changed, 1, 2)
    assert cards.part_hash(pages, 3, 3) != cards.part_hash(changed, 3, 3)


def test_reread_redoes_only_changed_parts(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        doc_id, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="ar:2025",
                                       url="https://x/ar2025", content_hash="c1", body=BODY, meta={})
        conn.commit()
        out = tmp_path / "cards"
        cards.PART_CHARS, old = 120, cards.PART_CHARS
        try:
            assert [(w["page_from"], w["page_to"]) for w in cards.export_cards(conn, town.slug, town.name, out, doc_ids=[doc_id])] \
                == [(1, 1), (2, 2), (3, 3)]
            for n in (1, 2, 3):   # page 3's card cites page 3; the others carry no facts
                c = card() if n == 3 else {**card(), "sections": []}
                (out / f"card-out-{doc_id}-{n}.json").write_text(json.dumps(c))
            assert len(cards.import_cards(conn, town.slug, sorted(out.glob("card-out-*.json")))["imported"]) == 3
            # OCR adds text to page 1 only: only part 1 is exported again, and parts keep their numbers
            conn.execute("UPDATE documents SET body=%s WHERE id=%s",
                         (BODY.replace("ANNUAL REPORT 2025", "ANNUAL REPORT 2025 with a table read by OCR"), doc_id))
            conn.commit()
            again = cards.export_cards(conn, town.slug, town.name, out, doc_ids=[doc_id])
            assert [(w["part"], w["page_from"], w["page_to"]) for w in again] == [(1, 1, 1)]
            assert conn.execute("SELECT count(*) AS n FROM document_cards WHERE document_id=%s", (doc_id,)).fetchone()["n"] == 3
        finally:
            cards.PART_CHARS = old


def test_number_must_be_in_its_quote():
    n = cards.number_in_quote
    assert n(2498035, "POLICE DEPARTMENT TOTAL 2,157,145 2.422.334 2.498.035")
    assert n(7, "marking the seven entry points") and n(5, "for the fifth consecutive year")
    assert n(3.788e9, "increased from $3.567 billion to $3.788 billion") and n(327e6, "compare to 327 MG in 2023")
    assert n(241000, "totaled $241k in actual monies") and n(75.5, "oversees 75.5 acres") and n(240819.82, "240,819.82")
    assert not n(33069615, "Cash and cash equivalents 10,607,601")
    assert not n(558023, "PUBLIC SAFETY COMMUNICATIONS TOTAL 358.156 554.891")
    pages = cards.split_pages(BODY)
    wrong = card(quote="Circulation reached 120,400 items")
    wrong["sections"][0]["metrics"][0]["value"] = 121000
    assert "is not in its quote" in cards.check_card(DocumentCard.model_validate(wrong), pages, 1, 3)[0]
    wrong["sections"][0]["metrics"][0]["source"]["read_from"] = "page_image"
    assert cards.check_card(DocumentCard.model_validate(wrong), pages, 1, 3) == []


def test_number_in_quote_negative_amount():
    assert cards.number_in_quote(-1234567, "Change in net position (1,234,567)")
    assert cards.number_in_quote(-5, "a loss of -5 positions")
    assert not cards.number_in_quote(-999, "no such figure here")


def test_number_in_quote_cents_without_leading_zero():
    assert cards.number_in_quote(0.5, "shift differential of $.50/hour")
    assert cards.number_in_quote(0.6, "$.60 per hour")
    assert not cards.number_in_quote(0.5, "$.75/hour")


def test_format_chunk_row_providers():
    schema = strict_schema(DocumentCard)
    entry = {"document_id": 10, "part": 1, "parts": 1, "page_from": 1, "page_to": 3,
             "input_hash": "abc", "title": "Report", "chars": 100}

    can = cards.format_chunk_row("canonical", "10-1", "PROMPT", schema, entry)
    assert can["id"] == "10-1" and can["prompt"] == "PROMPT" and can["schema"] == schema and can["meta"] == entry

    gem = cards.format_chunk_row("gemini", "10-1", "PROMPT", schema, entry)
    assert gem["key"] == "10-1"
    req = gem["request"]
    assert req["systemInstruction"]["parts"][0]["text"]
    assert req["contents"][0]["parts"][0]["text"] == "PROMPT"
    assert req["generationConfig"]["responseMimeType"] == "application/json"
    assert req["generationConfig"]["responseJsonSchema"] == schema

    oai = cards.format_chunk_row("openai", "10-1", "PROMPT", schema, entry)
    assert oai["custom_id"] == "10-1" and oai["body"]["model"] == "gpt-5-mini"
    assert oai["body"]["response_format"]["json_schema"]["strict"] is True

    grk = cards.format_chunk_row("grok", "10-1", "PROMPT", schema, entry, model="grok-4-fast")
    assert grk["custom_id"] == "10-1" and grk["body"]["model"] == "grok-4-fast"
    assert grk["body"]["response_format"]["json_schema"]["schema"] == schema


def test_parse_jsonl_line_all_providers():
    payload = card()

    # Canonical with markdown fences
    name, parsed, meta = cards.parse_jsonl_line(json.dumps({
        "id": "10-1", "provider": "custom", "model": "m1",
        "card": "```json\n" + json.dumps(payload) + "\n```",
    }))
    assert name == "10-1" and parsed.headline == "Libraries busy"
    assert meta["provider"] == "custom" and meta["model"] == "m1"

    # Gemini batch output (skips thought parts)
    name, parsed, meta = cards.parse_jsonl_line(json.dumps({
        "key": "10-2",
        "response": {
            "modelVersion": "gemini-2.5-flash",
            "candidates": [{"content": {"parts": [
                {"thought": True, "text": "thinking..."},
                {"text": json.dumps(payload)},
            ]}}],
            "usageMetadata": {"promptTokenCount": 100, "candidatesTokenCount": 50, "totalTokenCount": 150},
        },
    }))
    assert name == "10-2" and meta["provider"] == "gemini" and meta["model"] == "gemini-2.5-flash"
    assert meta["usage"] == {"input_tokens": 100, "output_tokens": 50, "total_tokens": 150}

    # OpenAI chat completions batch output
    name, parsed, meta = cards.parse_jsonl_line(json.dumps({
        "custom_id": "10-3",
        "response": {"status_code": 200, "body": {
            "model": "gpt-5-mini-2026-01-01",
            "choices": [{"message": {"content": json.dumps(payload)}}],
            "usage": {"prompt_tokens": 200, "completion_tokens": 80, "total_tokens": 280},
        }},
    }))
    assert name == "10-3" and meta["provider"] == "openai" and meta["model"] == "gpt-5-mini-2026-01-01"
    assert meta["usage"] == {"input_tokens": 200, "output_tokens": 80, "total_tokens": 280}

    # Grok batch output (infers provider='grok' from model name)
    name, parsed, meta = cards.parse_jsonl_line(json.dumps({
        "custom_id": "10-4",
        "response": {"status_code": 200, "body": {
            "model": "grok-3-fast",
            "choices": [{"message": {"content": json.dumps(payload)}}],
            "usage": {"prompt_tokens": 90, "completion_tokens": 40},
        }},
    }))
    assert name == "10-4" and meta["provider"] == "grok" and meta["model"] == "grok-3-fast"


def test_validate_jsonl_offline(tmp_path):
    chunk_dir = tmp_path / "chunk"
    chunk_dir.mkdir()
    prompt = "TOWN: Southborough\n\n===== TEXT (pages 1-3) =====\n" + BODY
    schema = strict_schema(DocumentCard)
    entry = {"document_id": 10, "part": 1, "parts": 1, "page_from": 1, "page_to": 3,
             "input_hash": "h1", "title": "Report", "chars": len(prompt)}
    (chunk_dir / cards.MANIFEST).write_text(json.dumps({"10-1": entry}))
    (chunk_dir / cards.CHUNK_FILE).write_text(
        json.dumps(cards.format_chunk_row("gemini", "10-1", prompt, schema, entry)) + "\n"
    )

    out_file = tmp_path / "downloads" / "gemini-results.jsonl"
    out_file.parent.mkdir()
    out_file.write_text(json.dumps({
        "key": "10-1",
        "response": {"candidates": [{"content": {"parts": [{"text": json.dumps(card())}]}}]},
    }) + "\n")
    assert cards.validate_file(out_file, manifest_path=chunk_dir / cards.MANIFEST) == []

    bad_file = chunk_dir / "bad-out.jsonl"
    bad_file.write_text(json.dumps({"id": "10-1", "card": card(quote="Invented quote 999")}) + "\n")
    probs = cards.validate_file(bad_file)
    assert probs and "10-1:" in probs[0] and "quote not found" in probs[0]

    prompt_md = cards.build_chunk_prompt("gemini", "southborough-ma", "Southborough", [entry])
    assert "Gemini Batch API" in prompt_md
    assert "cards-out.jsonl" in prompt_md
    assert "TOWN GOALS" not in prompt_md
    assert "document_card.schema.json" in prompt_md


def test_export_chunk_and_import_db(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        d1, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="ar:2025",
                                    url="https://x/ar2025", content_hash="c1", body=BODY, meta={"pages": 3})
        d2, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="ar:2024",
                                    url="https://x/ar2024", content_hash="c2", body=BODY,
                                    meta={"pages": 3, "low_confidence_pages": [2]})
        conn.commit()

        chunk_dir = tmp_path / "chunk"
        # --skip-low-ocr skips d2 (has low_confidence_pages=[2]); --max-files 1 caps output
        written = cards.export_chunk(conn, town.slug, town.name, chunk_dir, fmt="openai",
                                     doc_ids=[d1, d2], max_files=1, skip_low_ocr=True)
        assert [w["document_id"] for w in written] == [d1]
        assert (chunk_dir / cards.CHUNK_PROMPT).exists()
        assert "OpenAI Batch API" in (chunk_dir / cards.CHUNK_PROMPT).read_text()
        lines = (chunk_dir / cards.CHUNK_FILE).read_text().splitlines()
        assert len(lines) == 1
        req = json.loads(lines[0])
        assert req["custom_id"] == f"{d1}-1"
        assert "KNOWN TOPICS" in req["body"]["messages"][1]["content"] and "TOWN GOALS" not in json.dumps(req)

        # Import mixed valid + invalid JSONL lines: valid stores provider/model/usage, invalid rejects per-line
        out_jsonl = chunk_dir / "results.jsonl"
        out_jsonl.write_text("\n".join([
            json.dumps({
                "custom_id": f"{d1}-1",
                "response": {"status_code": 200, "body": {
                    "model": "gpt-5-mini",
                    "choices": [{"message": {"content": json.dumps(card())}}],
                    "usage": {"prompt_tokens": 50, "completion_tokens": 25},
                }},
            }),
            json.dumps({"custom_id": f"{d2}-1", "error": {"message": "rate limit"}}),
        ]) + "\n")
        res = cards.import_cards(conn, town.slug, [out_jsonl])
        assert res["imported"] == [f"{d1}-1"]
        assert len(res["rejected"]) == 1 and f"{d2}-1" in res["rejected"][0]["file"]
        row = conn.execute("SELECT source, provider, model, usage FROM document_cards WHERE document_id=%s",
                           (d1,)).fetchone()
        assert row == {
            "source": "external_api",
            "provider": "openai",
            "model": "gpt-5-mini",
            "usage": {"input_tokens": 50, "output_tokens": 25},
        }
