"""Document cards (Pass A): splitting, quote checks, and the export -> validate -> import round trip."""
from __future__ import annotations

import json

from towndigest import db
from towndigest.ai import cards
from towndigest.ai.schemas import DocumentCard, strict_schema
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
    assert "unknown goal ids" in cards.check_card(DocumentCard.model_validate(card(goal_ids=["nope"])), pages, 1, 3, set())[-1]


def test_card_schema_is_strict():
    s = strict_schema(DocumentCard)
    assert "$ref" not in json.dumps(s)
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
