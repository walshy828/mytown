"""Build the Schools page's planning layer: towns/<slug>/schools.yaml -> web/content/schools/schools.json.

The tables behind the Schools page (budgets by year, enrollment, staff, state comparisons) are read live from the
database. What only the School Committee's packets say (the budget being built, its drivers, offsets, priorities,
projects, risks and calendar) is kept in schools.yaml, one cited entry at a time. This step checks the citations
and resolves them to links:

* `cite: {doc: ID, page: N}` must name a stored document that has page N. A link to the file at that page is added.
* `cite: {meeting: ID}` must name a stored meeting. A link to its page on the site is added.
* Whole-dollar figures of $10,000 or more next to a document cite should be printed on that page (as 1,234,567).
  A figure that isn't is reported as a warning, since it may be a sum or a rounding; check it by hand.

Run:  python -m towndigest.schools --town southborough-ma --out ../web/content/schools     (needs DATABASE_URL)
      add --check to validate without writing.
"""
from __future__ import annotations

import argparse
import json
import os
import re
from datetime import date
from pathlib import Path
from typing import Any

import yaml

MONEY_KEYS = {"amount", "recommended", "appropriated", "increase", "total", "allocated", "spent", "committed",
              "fy27", "fy28", "ending_balance", "one_percent", "level_funded_cut"}


def pages_of(body: str) -> dict[int, str]:
    """{page number: text} from the extractor's '--- page N ---' markers."""
    parts = re.split(r"^--- page (\d+) ---$", body or "", flags=re.M)
    return {int(parts[i]): parts[i + 1] for i in range(1, len(parts) - 1, 2)}


def _cites(node: Any, path: str = ""):
    """Every (path, dict holding the cite, cite key, cite) in the tree."""
    if isinstance(node, dict):
        for k, v in node.items():
            if k == "cite" or k.endswith("_cite"):
                if isinstance(v, dict):
                    yield f"{path}.{k}".lstrip("."), node, k, v
            else:
                yield from _cites(v, f"{path}.{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from _cites(v, f"{path}[{i}]")


def _money(node: dict) -> list[int]:
    out = []
    for k, v in node.items():
        if k in MONEY_KEYS and f"{k}_cite" not in node and isinstance(v, (int, float)) and not isinstance(v, bool) and abs(v) >= 10000 and float(v).is_integer():
            out.append(int(v))
    for k, v in node.items():   # lists of rows under the same cite (stages, lines, offsets...), unless cited apart
        if isinstance(v, list) and f"{k}_cite" not in node:
            for x in v:
                if isinstance(x, dict) and not any(k == "cite" or k.endswith("_cite") for k in x):
                    out += _money(x)
    return out


def resolve(data: dict, docs: dict[int, dict], meetings: dict[int, dict]) -> tuple[list[str], list[str]]:
    """Check every cite and add its link in place. Returns (errors, warnings)."""
    errors, warnings = [], []
    for path, holder, key, c in _cites(data):
        if "doc" in c:
            d = docs.get(int(c["doc"]))
            if not d:
                errors.append(f"{path}: document {c['doc']} not found")
                continue
            pg = pages_of(d["body"])
            n = c.get("page")
            if n is not None and pg and int(n) not in pg:
                errors.append(f"{path}: document {c['doc']} has no page {n} (it has {len(pg)})")
                continue
            c["url"] = d["url"] + (f"#page={n}" if n else "")
            c["label"] = d["title"] or "Document"
            if d.get("meeting_date"):
                c["date"] = d["meeting_date"]
            text = pg.get(int(n), "") if n is not None else (d["body"] or "")
            # Only the figures that belong to this cite: the holder's own fields when the cite is `cite`, or the
            # sibling block a `<name>_cite` points at (e.g. stages_cite -> stages).
            scope = holder if key == "cite" else {key[:-5]: holder.get(key[:-5])} if key[:-5] in holder else {}
            flat = re.sub(r"\s+", " ", text)
            for v in _money(scope) if isinstance(scope, dict) else []:
                if f"{v:,}" not in flat and not (v % 100000 == 0 and f"${v / 1e6:g} million" in flat):
                    warnings.append(f"{path}: ${v:,} is not printed on document {c['doc']} page {n}")
        elif "meeting" in c:
            m = meetings.get(int(c["meeting"]))
            if not m:
                errors.append(f"{path}: meeting {c['meeting']} not found")
                continue
            c["url"] = f"/meetings/{m['id']}"
            c["label"] = f"{m['board']}, {m['meeting_date']}"
            c["date"] = m["meeting_date"]
        else:
            errors.append(f"{path}: a cite needs doc or meeting")
    return errors, warnings


def split_keys(node: Any, path: str = "") -> list[str]:
    """Keys with a space and no value: the sign of an unquoted comma inside a YAML flow mapping
    ({name: A, b and c} reads as name 'A' plus an empty key 'b and c')."""
    out = []
    if isinstance(node, dict):
        for k, v in node.items():
            if v is None and " " in str(k):
                out.append(f"{path}: '{k}' looks like text cut at a comma; quote the value before it")
            out += split_keys(v, f"{path}.{k}".lstrip("."))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            out += split_keys(v, f"{path}[{i}]")
    return out


def _ids(data: dict, kind: str) -> set[int]:
    return {int(c[kind]) for _, _, _, c in _cites(data) if kind in c}


def load(conn, data: dict) -> tuple[dict[int, dict], dict[int, dict]]:
    docs = {r["id"]: r for r in conn.execute(
        """SELECT d.id, d.title, d.url, d.body, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date
             FROM documents d LEFT JOIN meetings m ON m.id = d.meeting_id WHERE d.id = ANY(%s)""",
        (list(_ids(data, "doc")),))}
    meetings = {r["id"]: r for r in conn.execute(
        """SELECT m.id, b.name AS board, to_char(m.meeting_date,'YYYY-MM-DD') AS meeting_date
             FROM meetings m JOIN boards b ON b.id = m.board_id WHERE m.id = ANY(%s)""",
        (list(_ids(data, "meeting")),))}
    return docs, meetings


def _plain(o: Any) -> Any:
    """YAML dates -> ISO strings; integer-keyed maps -> string keys (for JSON)."""
    if isinstance(o, dict):
        return {str(k): _plain(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_plain(v) for v in o]
    if isinstance(o, date):
        return o.isoformat()
    return o


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="towndigest.schools", description=__doc__.split("\n\n")[0])
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--towns-dir", type=Path, default=Path(os.environ.get("TOWNS_DIR", Path(__file__).resolve().parents[2] / "towns")))
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[2] / "web" / "content" / "schools")
    ap.add_argument("--check", action="store_true", help="validate the citations only")
    args = ap.parse_args(argv)
    data = _plain(yaml.safe_load((args.towns_dir / args.town / "schools.yaml").read_text()))
    from .db import connect
    with connect(os.environ["DATABASE_URL"]) as conn:
        docs, meetings = load(conn, data)
    errors, warnings = resolve(data, docs, meetings)
    errors += split_keys(data)
    for w in warnings:
        print("warning:", w)
    for e in errors:
        print("error:", e)
    if errors:
        return 1
    if not args.check:
        args.out.mkdir(parents=True, exist_ok=True)
        (args.out / "schools.json").write_text(json.dumps(data, indent=1) + "\n")
        print(f"wrote {args.out / 'schools.json'} ({sum(1 for _ in _cites(data))} citations, {len(warnings)} warnings)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
