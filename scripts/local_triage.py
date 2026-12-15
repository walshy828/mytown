#!/usr/bin/env python3
"""Triage catalog batches with a local Ollama model instead of a Haiku agent.

  local_triage.py run triage-in-001.json [-o triage-out-001.json] [--model qwen3:8b]
  local_triage.py sample DIR [-n 200]        # export rows Haiku already triaged, with its answers kept aside
  local_triage.py compare IN.json OUT.json   # agreement with the stored Haiku answers (needs the sample's ref file)

Input/output are the same files `towndigest catalog --export/--import` use, so the result can be imported the same way
(`towndigest catalog --import triage-out-*.json`). Needs `ollama serve` running (OLLAMA_HOST, default localhost:11434).
Dependencies: standard library only (`sample` also needs psycopg and DATABASE_URL).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

HOST = os.environ.get("OLLAMA_HOST", "http://localhost:11434")
if not HOST.startswith("http"):
    HOST = "http://" + HOST
CHUNK = 15  # rows per model call: small enough for a small model to stay on task


def _schema(doc_types: list[str], keys: list[str]) -> dict:
    return {"type": "object", "required": ["rows"], "properties": {"rows": {"type": "array", "items": {
        "type": "object",
        "required": ["key", "doc_type", "keep", "high_value", "board", "year", "note"],
        "properties": {
            "key": {"type": "string", "enum": keys},
            "doc_type": {"type": "string", "enum": doc_types},
            "keep": {"type": "boolean"},
            "high_value": {"type": "boolean"},
            "board": {"type": ["string", "null"]},
            "year": {"type": ["integer", "null"]},
            "note": {"type": ["string", "null"]},
        }}}}}


def _chat(model: str, system: str, user: str, schema: dict) -> dict:
    body = {"model": model, "stream": False, "think": False, "format": schema,
            "options": {"temperature": 0, "num_ctx": 8192},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    req = urllib.request.Request(f"{HOST}/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=900) as r:
        return json.loads(json.loads(r.read())["message"]["content"])


def run(inp: Path, out: Path, model: str) -> None:
    d = json.loads(inp.read_text())
    rows, types = d["rows"], d["doc_types"]
    result, t0 = [], time.time()
    for i in range(0, len(rows), CHUNK):
        chunk = rows[i:i + CHUNK]
        keys = [r["key"] for r in chunk]
        user = ("Classify these rows. Return one output row per input row, same keys, same order.\n\n"
                + json.dumps(chunk, ensure_ascii=False))
        got = {}
        for _ in range(2):  # one retry if the model skips or repeats a key
            got = {r["key"]: r for r in _chat(model, d["instructions"], user, _schema(types, keys))["rows"]}
            if set(got) == set(keys):
                break
        for r in chunk:  # keep every input row, in order
            g = got.get(r["key"]) or {"key": r["key"], "doc_type": "other", "keep": False, "high_value": False,
                                      "board": r.get("board_guess"), "year": r.get("year_guess"),
                                      "note": "local model gave no answer"}
            g["high_value"] = bool(g["high_value"] and g["keep"])
            result.append(g)
        print(f"{min(i + CHUNK, len(rows))}/{len(rows)}  {time.time() - t0:.0f}s", file=sys.stderr)
    out.write_text(json.dumps({"rows": result}, indent=1, ensure_ascii=False))
    print(f"wrote {out} ({len(result)} rows, {time.time() - t0:.0f}s, {model})")


def sample(dir_: Path, n: int) -> None:
    import psycopg
    from psycopg.rows import dict_row
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "worker"))
    from towndigest.catalog import DOC_TYPES, TRIAGE_INSTRUCTIONS

    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row) as c:
        rows = c.execute(
            """SELECT source, item_id, title, file_ext, collection, folder_path, description, board, year,
                      doc_type, keep, high_value FROM doc_catalog
                WHERE status='live' AND triage_by LIKE 'model:%%' ORDER BY md5(item_id::text || source) LIMIT %s""",
            (n,)).fetchall()
    dir_.mkdir(parents=True, exist_ok=True)
    (dir_ / "sample-in.json").write_text(json.dumps({
        "instructions": TRIAGE_INSTRUCTIONS, "doc_types": list(DOC_TYPES), "output_file": "sample-out.json",
        "rows": [{"key": f"{r['source']}:{r['item_id']}", "title": r["title"], "ext": r["file_ext"],
                  "collection": r["collection"] or r["folder_path"], "description": r["description"],
                  "board_guess": r["board"], "year_guess": r["year"]} for r in rows]}, indent=1, ensure_ascii=False))
    (dir_ / "sample-ref.json").write_text(json.dumps({f"{r['source']}:{r['item_id']}": {
        "doc_type": r["doc_type"], "keep": r["keep"], "high_value": r["high_value"]} for r in rows}, indent=1))
    print(f"wrote {len(rows)} rows to {dir_}/sample-in.json (+ sample-ref.json)")


def compare(inp: Path, out: Path) -> None:
    ref = json.loads((inp.parent / "sample-ref.json").read_text())
    got = {r["key"]: r for r in json.loads(out.read_text())["rows"]}
    n = len(ref)
    same_type = sum(got[k]["doc_type"] == v["doc_type"] for k, v in ref.items())
    same_keep = sum(bool(got[k]["keep"]) == bool(v["keep"]) for k, v in ref.items())
    same_hv = sum(bool(got[k]["high_value"]) == bool(v["high_value"]) for k, v in ref.items())
    # the costly mistakes: a file Haiku would keep that the local model skips
    missed = [k for k, v in ref.items() if v["keep"] and not got[k]["keep"]]
    print(f"rows {n}: doc_type agrees {same_type / n:.0%}, keep agrees {same_keep / n:.0%}, high_value agrees {same_hv / n:.0%}")
    print(f"kept by Haiku but skipped locally: {len(missed)}")
    titles = {r["key"]: r["title"] for r in json.loads(inp.read_text())["rows"]}
    for k, v in list((k, v) for k, v in ref.items() if got[k]["doc_type"] != v["doc_type"])[:15]:
        print(f"  {titles[k][:60]!r}: Haiku {v['doc_type']}, local {got[k]['doc_type']}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("run"); p.add_argument("input", type=Path); p.add_argument("-o", "--output", type=Path)
    p.add_argument("--model", default=os.environ.get("LOCAL_TRIAGE_MODEL", "qwen3:8b"))
    p = sub.add_parser("sample"); p.add_argument("dir", type=Path); p.add_argument("-n", type=int, default=200)
    p = sub.add_parser("compare"); p.add_argument("input", type=Path); p.add_argument("output", type=Path)
    a = ap.parse_args()
    if a.cmd == "run":
        run(a.input, a.output or a.input.with_name(a.input.name.replace("-in-", "-out-").replace("sample-in", "sample-out")), a.model)
    elif a.cmd == "sample":
        sample(a.dir, a.n)
    else:
        compare(a.input, a.output)


if __name__ == "__main__":
    main()
