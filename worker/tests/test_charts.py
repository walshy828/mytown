"""Chart blocks from pasted rows (docs/admin-curation-design.md §13)."""
from __future__ import annotations

import pytest
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_curation import TID, _topic_with_summary

from towndigest import db, editor_content

PAGE = ("--- page 1 ---\nFY28 request by line\nSalaries $18,204,512 $18,960,330\n"
        "Transportation $1,104,200 $1,151,000\nTotal increase 4.2%\n")


def test_parse_rows_from_commas_tabs_and_pipes():
    assert editor_content.parse_rows("Line, FY27, FY28\nSalaries, $18,204,512, $18,960,330\nBus\t(1,000)\t2.5%", 2) == (
        ["FY27", "FY28"], [{"label": "Salaries", "values": [18204512, 18960330]}, {"label": "Bus", "values": [-1000, 2.5]}])
    assert editor_content.parse_rows("K | 120\n1 | $2.61M", 1) == ([], [{"label": "K", "values": [120]}, {"label": "1", "values": [2_610_000]}])
    with pytest.raises(ValueError, match="label and 2 values"):
        editor_content.parse_rows("Salaries, 5", 2)
    with pytest.raises(ValueError, match="not a number"):
        editor_content.parse_rows("Salaries, 5\nBus, lots", 1)
    with pytest.raises(ValueError, match="same label"):
        editor_content.parse_rows("A, 1\nA, 2", 1)


def test_chart_values_must_be_printed_on_cited_pages(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        town, _ = _topic_with_summary(conn)
        doc, _ = db.upsert_document(conn, town.slug, source_id="town_docs", kind="town_doc", external_key="deck:lines",
                                    url="https://x/lines", content_hash="l1", body=PAGE, title="FY28 lines")
        conn.commit()
        base = {"topic_id": TID, "kind": "chart", "title": "FY28 by line", "citations": f"doc {doc} p 1",
                "data": {"form": "compare", "unit": "usd",
                         "rows": "Line, FY27, FY28\nSalaries, $18,204,512, $18,960,330\nTransportation, 1104200, 1151000"}}
        assert editor_content.check(conn, town.slug, dict(base)) == []
        bad = {**base, "data": {**base["data"], "rows": "Line, FY27, FY28\nSalaries, 18204512, 18960330\nTotal, 19308712, 20111330"}}
        [msg] = editor_content.check(conn, town.slug, bad)
        assert "Total: 19308712" in msg and "Total: 20111330" in msg and "Salaries" not in msg
        assert "header row" in editor_content.check(conn, town.slug, {**base, "data": {**base["data"], "rows": "Salaries, 18204512, 18960330\nBus, 1104200, 1151000"}})[0]
        assert "title" in editor_content.check(conn, town.slug, {**base, "title": ""})[0]
        assert "source" in editor_content.check(conn, town.slug, {**base, "citations": ""})[0]
        assert "2 to 24 rows" in editor_content.check(conn, town.slug, {**base, "data": {**base["data"], "form": "bars", "rows": "Salaries, 18204512"}})[0]

        editor_content.save(conn, town.slug, {**base, "also_on": ["page:budget"]}, author="ed@x.org")
        row = editor_content.live(conn, town.slug, TID)[0]
        assert row["data"] == {"form": "compare", "unit": "usd", "series": ["FY27", "FY28"], "rows": [
            {"label": "Salaries", "values": [18204512, 18960330]}, {"label": "Transportation", "values": [1104200, 1151000]}]}
        assert "chart shown on the page: FY28 by line (FY27 / FY28, usd): Salaries 18204512 / 18960330; " \
               "Transportation 1104200 / 1151000" in editor_content.prompt_block([row])
