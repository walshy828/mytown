"""Sort document titles with the API (enrich step `sort-titles`): the rows no rule in catalog.py could place, a few dozen
per call, on the lite model (get_provider("triage"), AI_PROFILES_TRIAGE order).

Same policy (catalog.TRIAGE_POLICY) and same storing (catalog.store_triage) as the town-triage hand-off, which still works
for big backlogs. Only unsorted rows are touched, never one a person sorted.

Answers apply at once; the ones worth a second look (`needs_look`) also wait in Admin → Document catalog. Measured
2026-12-23 on titles the rules can't place (`--sort-test`): gemini-flash-lite agreed with Haiku on 86% and with the
editor's own review on 63%, nearly always by keeping too much, and it hardly ever said it was unsure. So the look-again
list goes by the answer, not only by the model's doubt.

`compare` runs the model over titles people sorted and counts where it differs (towndigest catalog --sort-test N). It
stores nothing.
"""
from __future__ import annotations

import json
from collections import Counter
from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from .. import catalog

BATCH = 40
MAX_TITLES = 400      # per run; the rest wait for the next one

SYSTEM = "\n".join((
    "You sort files from a town's website by title, for a site that helps residents follow what the town is deciding.",
    catalog.TRIAGE_ROWS,
    "Return one row per input row, same key, same order. unsure: true when the title could reasonably go the other way "
    "(read, search only or leave out) and a person should check it; false for clear cases. note: a few words, only when "
    "unsure, else null.",
    catalog.TRIAGE_POLICY))


# Left out, though this kind of file usually matters: a wrong "leave out" is the mistake nobody would notice.
WEIGHTY = {"plan", "report", "study", "budget", "audit", "decision", "warrant"}


def needs_look(r: dict) -> bool:
    """An editor should check this answer: the model doubts it, AI passes would read the file, or a weighty kind is left out."""
    return bool(r["unsure"] or (r["keep"] and not r["search_only"] and r["doc_type"] != "contract")
                or (not r["keep"] and r["doc_type"] in WEIGHTY))


class SortedTitle(BaseModel):
    key: str
    doc_type: Literal[catalog.DOC_TYPES]  # type: ignore[valid-type]
    keep: bool
    search_only: bool
    high_value: bool
    board: str | None
    year: int | None
    unsure: bool = Field(description="true when a person should check this one")
    note: str | None


class SortedTitles(BaseModel):
    rows: list[SortedTitle]


def ask(provider, rows: list[dict], *, today: date, on_result=None, thinking: str = "default") -> tuple[dict[str, dict], str]:
    """Answers by key, and the model. Rows the model left out are asked for once more; ones it made up are dropped."""
    got: dict[str, dict] = {}
    model = provider.model
    for _ in range(2):
        todo = [r for r in rows if r["key"] not in got]
        if not todo:
            break
        prompt = f"Today is {today.isoformat()}.\nROWS:\n" + json.dumps(todo, ensure_ascii=False)
        res = provider.generate(SYSTEM, prompt, SortedTitles, max_output_tokens=12000, thinking=thinking)
        model = res.model
        if on_result:
            on_result(res, len(prompt) + len(SYSTEM))
        wanted = {r["key"] for r in todo}
        got.update({r.key: r.model_dump() for r in res.data.rows if r.key in wanted})
    return got, model


def sort_with_api(conn, town_slug: str, provider, *, today: date, limit: int = MAX_TITLES, batch: int = BATCH,
                  progress=None) -> dict:
    from .usage import record

    todo = catalog.untriaged(conn, town_slug)
    out = {"sorted": 0, "kept": 0, "to_check": 0, "waiting": max(0, len(todo) - limit), "errors": []}
    todo = todo[:limit]
    batches = [todo[i:i + batch] for i in range(0, len(todo), batch)]
    if progress:
        progress.queue(len(batches), "batches of titles")
    for n, rows in enumerate(batches, 1):
        if progress:
            if progress.stop_requested():
                break
            progress.item(f"{len(rows)} titles")

        def used(res, chars, ref=rows[0]["key"]):
            record(conn, town_slug, "triage", ref, source="api", model=res.model, usage=res.usage, in_chars=chars,
                   out=res.data.model_dump())
        try:
            got, model = ask(provider, rows, today=today, on_result=used)
            answers = [{**r, "review": needs_look(r)} for r in got.values()]
            s = catalog.store_triage(conn, town_slug, answers, by=f"model:{model}", only_unsorted=True)
            conn.commit()
            missing = len(rows) - len(got)
            out["sorted"] += s["stored"]
            out["kept"] += sum(1 for r in got.values() if r["keep"])
            out["to_check"] += sum(1 for r in answers if r["review"])
            out["errors"] += [{"batch": n, "error": f"{e['row']}: {e['error']}"} for e in s["errors"]]
            if missing:
                out["errors"].append({"batch": n, "error": f"the model gave no answer for {missing} titles; they stay in the queue"})
            if progress:
                progress.done_item(f"{'✕' if missing or s['errors'] else '✓'} {s['stored']} titles sorted",
                                   "error" if missing or s["errors"] else "info")
        except Exception as e:  # noqa: BLE001  one bad batch never stops the rest
            conn.rollback()
            out["errors"].append({"batch": n, "error": f"{type(e).__name__}: {str(e)[:300]}"})
            if progress:
                progress.done_item(f"✕ {type(e).__name__}: {str(e)[:140]}", "error")
    return out


def level(keep, search_only) -> str:
    return "out" if not keep else "search" if search_only else "read"


def compare(conn, town_slug: str, provider, *, today: date, limit: int, by: str = "human", batch: int = BATCH,
            thinking: str = "default") -> dict:
    """The model against titles sorted `by` (a triage_by value, or a LIKE pattern) that today's rules can't place: the kind
    it would really be asked about. Reads only."""
    db_rows = conn.execute(
        """SELECT * FROM doc_catalog WHERE town_slug=%s AND triage_by LIKE %s AND status='live' AND doc_type IS NOT NULL
            ORDER BY md5(source || item_id)""", (town_slug, by)).fetchall()   # md5: a fixed shuffle
    conn.commit()
    db_rows = [r for r in db_rows if catalog.rule_triage(
        r["title"], r["file_ext"], r["collection"], r["folder_path"], r["source"], dated=r["modified_on"],
        linked=bool(r["linked_at"]), today=today)[1]["doc_type"] is None][:limit]
    truth = {f"{r['source']}:{r['item_id']}": r for r in db_rows}
    tasks = [catalog.task_row(r) for r in db_rows]
    table, differ, usage, errors, n = Counter(), [], Counter(), [], 0

    def used(res, _chars):
        usage.update({k: v or 0 for k, v in res.usage.items()})
        usage["calls"] += 1
    for i in range(0, len(tasks), batch):
        try:
            got, _ = ask(provider, tasks[i:i + batch], today=today, on_result=used, thinking=thinking)
        except Exception as e:  # noqa: BLE001
            errors.append(f"batch {i // batch + 1}: {type(e).__name__}: {str(e)[:200]}")
            continue
        for key, a in got.items():
            t = truth[key]
            was = level(t["keep"], t["search_only"])
            now = level(**catalog.settle(a, t["title"]))
            n += 1
            table[f"{was} -> {now}{' (unsure)' if a['unsure'] and was != now else ''}"] += 1
            usage["to_check"] += needs_look(a)
            if was != now:
                differ.append({"title": t["title"], "folder": t["collection"] or t["folder_path"], "was": was, "now": now,
                               "type_was": t["doc_type"], "type_now": a["doc_type"], "unsure": a["unsure"], "note": a["note"]})
    return {"model": provider.model, "compared": n, "same": n - len(differ), "table": dict(table.most_common()),
            "usage": dict(usage), "errors": errors, "differ": differ}
