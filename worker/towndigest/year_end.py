"""Year-end department readouts: towns/<slug>/year_end.yaml -> web/content/government/year-end.json.

A board meeting sometimes has each department's own list of the year's accomplishments read aloud (Select Board,
2026-12-15). Each entry is one thing a department reported, with a verbatim quote from the transcript. The file feeds
the "Reported at the year-end readout" block on /departments/<body> (not the annual report, which comes later).

Checks (no AI): the body id exists in the department histories; every quote is in the transcript text; every figure in
`what` is also in the quote, unless the entry is `corrected: true` (a person fixed a caption).

Run:  python -m towndigest.year_end [--town southborough-ma] [--check]      (needs DATABASE_URL for the quote check)
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\[\d+:\d\d:\d\d\]", " ", s)).strip().lower()


def _figures(s: str) -> set[str]:
    return {m.replace(",", "").rstrip(".") for m in re.findall(r"\$?\d[\d,]*(?:\.\d+)?%?", s)}


def check(raw: dict, transcript: str | None, body_ids: set[str]) -> list[str]:
    errors: list[str] = []
    hay = _norm(transcript) if transcript else None
    seen: set[str] = set()
    for d in raw.get("departments", []):
        b = d.get("body", "?")
        if b in seen:
            errors.append(f"{b}: listed twice")
        seen.add(b)
        if b not in body_ids:
            errors.append(f"{b}: not a department history id")
        for i, it in enumerate(d.get("items", [])):
            w = f"{b}[{i}]"
            if not it.get("what") or not it.get("quote"):
                errors.append(f"{w}: needs what and quote")
                continue
            if hay is not None and _norm(it["quote"]) not in hay:
                errors.append(f"{w}: quote not in the transcript: {it['quote'][:70]}")
            if not it.get("corrected"):
                missing = _figures(it["what"]) - _figures(it["quote"])
                missing = {m for m in missing if not re.fullmatch(r"20\d\d", m)}  # a year is not a figure
                if missing:
                    errors.append(f"{w}: figure {sorted(missing)} not in its quote")
    return errors


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--out", default=str(ROOT / "web" / "content" / "government"))
    a = ap.parse_args()
    raw = yaml.safe_load((ROOT / "towns" / a.town / "year_end.yaml").read_text())
    hist = json.loads((Path(a.out) / "history.json").read_text())
    ids = set(hist["bodies"]) | set(hist.get("aliases", {}))
    transcript = None
    if os.environ.get("DATABASE_URL"):
        import psycopg
        with psycopg.connect(os.environ["DATABASE_URL"]) as c:
            rows = c.execute("select text from doc_chunks where document_id=%s order by seq", (raw["transcript_doc"],)).fetchall()
        transcript = "\n".join(r[0] for r in rows)
    else:
        print("note: no DATABASE_URL, quotes not checked", file=sys.stderr)
    errors = check(raw, transcript, ids)
    if errors:
        print("\n".join(errors))
        return 1
    n = sum(len(d["items"]) for d in raw["departments"])
    print(f"OK: {len(raw['departments'])} departments, {n} items")
    if not a.check:
        out = {
            "meeting": raw["meeting"], "year": raw["year"], "heard": raw["heard"],
            "bodies": {d["body"]: {"name": d["name"], "t": d.get("t"), "items": [
                {k: it[k] for k in ("what", "quote", "note", "corrected") if k in it} for it in d["items"]]}
                for d in raw["departments"]},
        }
        p = Path(a.out) / "year-end.json"
        p.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
        print("wrote", p)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
