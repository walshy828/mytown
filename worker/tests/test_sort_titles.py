"""Sorting document titles with the API: what is asked, stored and put aside for an editor."""
from __future__ import annotations

import json
from datetime import date

import pytest
from test_collect_db import settings  # noqa: F401  (pytest fixture)
from test_topics_db import _town

from towndigest import catalog, db, enrich
from towndigest.ai import sort_titles
from towndigest.ai.providers import Result

TODAY = date(2026, 12, 23)


class Sorter:
    name, model = "fake", "fake-lite"

    def __init__(self, answers, forget=()):
        self.answers, self.forget, self.asked = answers, set(forget), []

    def generate(self, system, prompt, schema, *, max_output_tokens=0, thinking="default"):
        assert schema is sort_titles.SortedTitles and "Today is 2026" in prompt and "triage-out" not in system
        keys = [r["key"] for r in json.loads(prompt.split("ROWS:\n")[1])]
        self.asked.append(keys)
        rows = [{"key": k, "doc_type": "other", "keep": False, "search_only": False, "high_value": False, "board": None,
                 "year": None, "unsure": False, "note": None, **self.answers.get(k, {})} for k in keys if k not in self.forget]
        self.forget = set()
        rows.append({**rows[0], "key": "documentcenter:999999"})      # a row nobody asked about
        return Result(schema.model_validate({"rows": rows}), self.name, self.model, {"input_tokens": 10, "output_tokens": 5})


def _add(conn, slug, item, title):
    conn.execute("""INSERT INTO doc_catalog (town_slug, source, item_id, url, title, folder_path)
                    VALUES (%s,'documentcenter',%s,%s,%s,'Departments')""",
                 (slug, item, f"https://x/{item}", title))


def _rows(conn):
    return {r["item_id"]: r for r in conn.execute("SELECT * FROM doc_catalog").fetchall()}


@pytest.fixture
def town(settings):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        t = _town(conn)
        for i, title in enumerate(["A study", "A flyer", "Vendor contract", "By hand", "A big plan", "Old policy"], 1):
            _add(conn, t.slug, i, title)
        catalog.set_triage(conn, t.slug, "documentcenter", 4, doc_type="map", keep=False, board=None, year=None, by="human", note=None)
        conn.commit()
    return t


ANSWERS = {"documentcenter:1": {"doc_type": "study", "keep": True}, "documentcenter:3": {"doc_type": "contract"},
           "documentcenter:5": {"doc_type": "plan"}, "documentcenter:6": {"doc_type": "policy", "keep": True, "search_only": True}}


def test_sort_step_stores_and_lists_what_to_check(settings, town):  # noqa: F811
    fake = Sorter(ANSWERS, forget=["documentcenter:2"])
    out = enrich.run_enrich(settings, town, steps=["sort-titles"], trigger="test", provider=fake)
    assert out["status"] == "ok" and out["counts"] == {"titles_sorted": 5, "titles_to_check": 2}
    assert fake.asked[0] == [f"documentcenter:{i}" for i in (1, 2, 3, 5, 6)]    # not the one sorted by hand
    assert fake.asked[1] == ["documentcenter:2"]                                # forgotten, so asked again
    with db.connect(settings.database_url) as conn:
        r = _rows(conn)
        assert (r[1]["keep"], r[1]["sort_review"], r[1]["triage_by"]) == (True, True, "model:fake-lite")
        assert (r[5]["keep"], r[5]["sort_review"]) == (False, True)             # a plan left out: worth a look
        assert not r[2]["sort_review"] and not r[6]["sort_review"]
        assert (r[3]["keep"], r[3]["search_only"], r[3]["sort_review"]) == (True, True, False)   # contracts: fixed rule
        assert r[4]["triage_by"] == "human"
        assert conn.execute("SELECT count(*) AS n FROM ai_usage WHERE pass='triage'").fetchone()["n"] == 2
        # an editor's answers
        catalog.review(conn, town.slug, "documentcenter:5", "read")
        assert catalog.accept_sorting(conn, town.slug, ["documentcenter:1", "documentcenter:4"]) == {"accepted": 1}
        r = _rows(conn)
        assert (r[5]["keep"], r[5]["search_only"], r[5]["triage_by"], r[5]["sort_review"]) == (True, False, "human", False)
        assert (r[1]["triage_by"], r[1]["sort_review"]) == ("model:fake-lite", False)
        for bad in (("documentcenter:5", "maybe"), ("documentcenter:x", "out"), ("", "out")):
            with pytest.raises(ValueError):
                catalog.review(conn, town.slug, *bad)


def test_a_failing_batch_leaves_its_titles_waiting(settings, town):  # noqa: F811
    class Broken(Sorter):
        def generate(self, *a, **k):
            raise RuntimeError("503")
    out = enrich.run_enrich(settings, town, steps=["sort-titles"], trigger="test", provider=Broken({}))
    assert out["status"] == "partial"
    with db.connect(settings.database_url) as conn:
        assert len(catalog.untriaged(conn, town.slug)) == 5


def test_a_title_sorted_meanwhile_is_left_alone(settings, town):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        catalog.set_triage(conn, town.slug, "documentcenter", 1, doc_type="map", keep=False, board=None, year=None,
                           by="rule:x", note=None)
        got = catalog.store_triage(conn, town.slug, [{"key": "documentcenter:1", "doc_type": "study", "keep": True}],
                                   by="model:x", only_unsorted=True)
        assert got["stored"] == 0 and got["skipped"] == 1


def test_compare_stores_nothing(settings, town):  # noqa: F811
    with db.connect(settings.database_url) as conn:
        out = sort_titles.compare(conn, town.slug, Sorter({}), today=TODAY, limit=10)
        assert out["compared"] == out["same"] == 1
        assert _rows(conn)[4]["triage_by"] == "human"


def test_download_step_uses_the_catalog_source(settings, town, monkeypatch):  # noqa: F811
    monkeypatch.setattr("towndigest.catalog.download_step",
                        lambda s, t, schedule=None: {"run_id": 7, "queued": 3, "errors": [], "notices": []})
    out = enrich.run_enrich(settings, town, steps=["download"], trigger="test", schedule="sort")
    assert out["counts"] == {"files_downloaded": 3}
    with db.connect(settings.database_url) as conn:
        assert conn.execute("SELECT options->>'schedule' AS s FROM runs WHERE id=%s", (out["run_id"],)).fetchone()["s"] == "sort"


def test_env_file_comments_are_not_part_of_the_value(tmp_path, monkeypatch):
    from towndigest.config import _load_dotenv
    for k in ("T_A", "T_B", "T_C", "T_D"):
        monkeypatch.delenv(k, raising=False)
    (tmp_path / ".env").write_text('T_A=gemini # main account\nT_B="a # b"\nT_C=p#ss\nT_D=  # nothing yet\n')
    _load_dotenv(tmp_path / ".env")
    import os
    got = [os.environ.pop(k) for k in ("T_A", "T_B", "T_C", "T_D")]
    assert got == ["gemini", "a # b", "p#ss", ""]
