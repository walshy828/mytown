"""Build the /history page data: towns/<slug>/history.yaml -> web/content/history/history.json.

Hand-kept and cited, like golf.yaml: {doc, page[, label]} | {meeting[, label]} | {url, label}. With a database, a
document or meeting cite must exist and print the entry's year and dollar figures. Web pages are not checked, so read
them before citing them. (`history.py` is something else: department histories from the annual reports.)

Run:  cd worker && python -m towndigest.town_history            (add --check to validate without writing)
"""
from __future__ import annotations

import argparse
import json
import os
from datetime import date
from pathlib import Path
from typing import Any

import yaml

from .assets import check_cite, cite_link
from .golf import cited, figures, printed, source_text

THEMES = ("town", "people", "building", "school", "faith", "work", "travel", "water")


def build(raw: dict[str, Any], conn=None) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    eras = raw.get("eras") or []
    for i, e in enumerate(raw.get("events") or []):
        where = f"events[{i}]"
        if "cite" not in e:
            errors.append(f"{where}: missing cite")
        if e.get("theme") not in THEMES:
            errors.append(f"{where}: theme must be one of {', '.join(THEMES)}")
        if not any(x["from"] <= e["year"] <= x["to"] for x in eras):
            errors.append(f"{where}: {e['year']} falls in no era")
    for i, f in enumerate(raw.get("families") or []):
        for j, x in enumerate(f.get("items") or []):
            if "cite" not in x:
                errors.append(f"families[{i}].items[{j}]: missing cite")

    for path, e in list(cited(raw)):
        for key in ("cite", "also"):
            c = e.get(key)
            if c is None or not check_cite(c, f"{path}.{key}", errors) or conn is None or "url" in c:
                continue
            text = source_text(conn, c)
            if text is None:
                errors.append(f"{path}: cited source {c} not found")
                continue
            if key == "also":
                continue
            if isinstance(e.get("year"), int) and str(e["year"]) not in text:
                errors.append(f"{path}: {e['year']} is not printed on {c}")
            for v in sorted(figures(e)):
                if not printed(text, v):
                    errors.append(f"{path}: ${v:,} is not printed on {c}")

    if errors:
        return raw, errors
    for _, e in cited(raw):
        for key in ("cite", "also"):
            if key in e:
                c = e[key]
                link = cite_link(c)
                e[key] = {**link, "label": c.get("label") or link["label"]}
    out = {k: (str(v) if isinstance(v, date) else v) for k, v in raw.items()}
    out["events"] = sorted(raw["events"], key=lambda e: e["year"])   # stable: same-year entries keep file order
    return out, errors


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--src")
    ap.add_argument("--out", default="../web/content/history")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    src = Path(args.src or Path(__file__).resolve().parents[2] / "towns" / args.town / "history.yaml")
    raw = yaml.safe_load(src.read_text())
    url = os.environ.get("DATABASE_URL")
    if url:
        import psycopg
        from psycopg.rows import dict_row

        with psycopg.connect(url, row_factory=dict_row) as conn:
            out, errors = build(raw, conn)
    else:
        print("note: no DATABASE_URL, document and meeting cites not checked")
        out, errors = build(raw)
    for e in errors:
        print("ERROR", e)
    print(f"{len(raw.get('events') or [])} events, {len(list(cited(out)))} cited entries, {len(errors)} errors")
    if errors:
        return 1
    if not args.check:
        dest = Path(args.out)
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "history.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
        print("wrote", dest / "history.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
