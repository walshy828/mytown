"""Build the /assets/golf page data: towns/<slug>/golf.yaml -> web/content/golf/golf.json.

Hand-kept and cited, like schools.yaml. Every entry with a `cite` gets a link; with a database, the check also
confirms that the document page (or meeting) exists and that each dollar figure in the entry is printed there.
Figures on a `url` cite (local news, the town records portal) are not checked.

Run:  cd worker && python -m towndigest.golf            (add --check to validate without writing)
      DATABASE_URL set = figures are checked against the sources.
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

from .assets import check_cite, cite_link
from .schools import pages_of

MONEY = ("gross", "share_printed", "usd", "total", "balance", "received")
DOLLARS = re.compile(r"\$\s?(\d[\d,]*(?:\.\d+)?)(\s+million)?")


def figures(node: dict[str, Any]) -> set[int]:
    """Whole-dollar figures in an entry's text and its number fields (MONEY), nested ones without a cite of their own included."""
    out: set[int] = set()
    for k, v in node.items():
        if k in ("cite", "also"):
            continue
        if isinstance(v, str):
            for m in DOLLARS.finditer(v):
                n = float(m.group(1).replace(",", "").rstrip("."))
                out.add(round(n * 1_000_000 if m.group(2) else n))
        elif k in MONEY and isinstance(v, int):
            out.add(v)
        elif isinstance(v, list):
            for x in v:
                if isinstance(x, dict) and "cite" not in x:
                    out |= figures(x)
    return out


def printed(text: str, v: int) -> bool:
    flat = re.sub(r"\s+", " ", text)
    if f"{v:,}" in flat or re.search(rf"\${v}(?![\d,])", flat):
        return True
    if v >= 100_000 and (f"{v / 1e6:g} million" in flat or f"${v / 1e6:g}M" in flat):
        return True
    return v % 1000 == 0 and re.search(rf"\${v // 1000}\s?[Kk]\b", flat) is not None


def cited(node: Any, path: str = ""):
    """Every (path, entry) that carries a `cite`."""
    if isinstance(node, dict):
        if "cite" in node:
            yield path or "top", node
        for k, v in node.items():
            if k not in ("cite", "also"):
                yield from cited(v, f"{path}.{k}".lstrip("."))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from cited(v, f"{path}[{i}]")


def source_text(conn, cite: dict[str, Any]) -> str | None:
    """The cited page's text, or a meeting's summary and transcripts; None = no such source."""
    if "doc" in cite:
        r = conn.execute("SELECT body FROM documents WHERE id = %s", (cite["doc"],)).fetchone()
        if not r:
            return None
        page = pages_of(r["body"] or "").get(cite["page"])
        if page is None:
            rows = conn.execute("SELECT text FROM doc_chunks WHERE document_id = %s AND page = %s ORDER BY seq",
                                (cite["doc"], cite["page"])).fetchall()
            page = "\n".join(x["text"] for x in rows) or None
        return page
    r = conn.execute("SELECT 1 FROM meetings WHERE id = %s", (cite["meeting"],)).fetchone()
    if not r:
        return None
    rows = conn.execute("SELECT summary::text AS t FROM meeting_summaries WHERE meeting_id = %s "
                        "UNION ALL SELECT body FROM documents WHERE meeting_id = %s",
                        (cite["meeting"], cite["meeting"])).fetchall()
    return "\n".join(x["t"] or "" for x in rows)


def build(raw: dict[str, Any], conn=None) -> tuple[dict[str, Any], list[str]]:
    errors: list[str] = []
    entries = list(cited(raw))
    for path, e in entries:
        c = e["cite"]
        if not check_cite(c, path, errors):
            continue
        also = e.get("also")   # a second source, when one entry sets two documents against each other
        if also is not None and not check_cite(also, f"{path}.also", errors):
            continue
        if conn is not None and "url" not in c:
            texts = [source_text(conn, x) for x in (c, also) if x is not None]
            if None in texts:
                errors.append(f"{path}: cited source {c} not found")
                continue
            text = "\n".join(texts)
            for v in sorted(figures(e)):
                if not printed(text, v):
                    errors.append(f"{path}: ${v:,} is not printed on {c}")
    if not errors:
        for _, e in entries:
            for k in ("cite", "also"):
                if k in e:
                    e[k] = cite_link(e[k])
    out = {k: (str(v) if isinstance(v, date) else v) for k, v in raw.items()}
    return out, errors


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--src", help="golf.yaml path (default towns/<town>/golf.yaml)")
    ap.add_argument("--out", default="../web/content/golf")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    src = Path(args.src or Path(__file__).resolve().parents[2] / "towns" / args.town / "golf.yaml")
    raw = yaml.safe_load(src.read_text())
    url = os.environ.get("DATABASE_URL")
    if url:
        import psycopg
        from psycopg.rows import dict_row

        with psycopg.connect(url, row_factory=dict_row) as conn:
            out, errors = build(raw, conn)
    else:
        print("note: no DATABASE_URL, figures not checked against sources")
        out, errors = build(raw)
    for e in errors:
        print("ERROR", e)
    print(f"{len(list(cited(out)))} cited entries, {len(errors)} errors")
    if errors:
        return 1
    if not args.check:
        dest = Path(args.out)
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "golf.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
        print("wrote", dest / "golf.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
