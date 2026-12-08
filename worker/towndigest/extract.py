"""Get text out of a PDF on demand, and re-read stored PDFs that came back (nearly) empty, e.g. scans
stored before OCR was available.

  towndigest extract <file-or-url>               print JSON: per-page methods + text
  towndigest extract --missing --town X [--dry-run] [--limit N]
  towndigest extract --doc 91 [--doc 85] --town X
"""
from __future__ import annotations

import logging
import re
from pathlib import Path

from psycopg.types.json import Jsonb

from .http import PoliteClient
from .textutil import PdfText, extract_pdf, is_pdf, page_image_dir, sha256, write_raw

log = logging.getLogger(__name__)

_PAGE_MARK = re.compile(r"^--- page \d+(?: \([^)]*\))? ---$", re.M)
# A stored PDF with fewer words than this per page is probably (partly) a scan.
MIN_WORDS_PER_PAGE = 40


def extract_target(target: str, http: PoliteClient | None = None) -> dict:
    """Text of a local PDF file or a PDF URL."""
    if re.match(r"https?://", target):
        own = http is None
        http = http or PoliteClient(min_interval=3.0)
        try:
            data = http.get(target).content
        finally:
            if own:
                http.close()
    else:
        data = Path(target).read_bytes()
    if not is_pdf("", data):
        raise ValueError(f"{target}: not a PDF")
    r = extract_pdf(data)
    return {"source": target, **r.meta(),
            "pages": [vars(p) for p in r.pages], "text": r.text}


def word_count(body: str | None) -> int:
    return len(_PAGE_MARK.sub("", body or "").split())


def find_unread(conn, town_slug: str) -> list[dict]:
    """Stored PDFs whose text looks missing: flagged as scanned/unreadable, or too few words per page."""
    rows = conn.execute(
        """SELECT id, kind, title, url, chars, body, meta, text_path, meeting_id FROM documents
            WHERE town_slug=%s AND (content_type ILIKE '%%pdf%%' OR url ILIKE '%%.pdf')
              AND (chars < 4000 OR meta->>'scanned' = 'true' OR meta ? 'unreadable' OR meta ? 'ocr_unavailable'
                   OR meta ? 'warning')
            ORDER BY id""", (town_slug,)).fetchall()
    out = []
    for r in rows:
        meta = r["meta"] or {}
        if meta.get("text_method") in ("ocr", "mixed"):
            continue  # already OCR'd
        pages = len(_PAGE_MARK.findall(r["body"] or "")) or meta.get("pages") or 1
        if (meta.get("scanned") or meta.get("unreadable") or meta.get("ocr_unavailable")
                or word_count(r["body"]) < MIN_WORDS_PER_PAGE * pages):
            out.append(r)
    return out


def reextract_document(conn, http: PoliteClient, data_dir: Path, town_slug: str, doc: dict,
                       *, dry_run: bool = False, high_value: bool = False) -> dict:
    """Download a stored document's PDF again, extract (with OCR), and update its body and meta when that
    gives more text. The content hash stays the PDF's hash; the summary input hash picks up the change
    through meta.text_method (see ai.summarize.DOCS_JSON)."""
    f = http.get(doc["url"])
    if not is_pdf(f.content_type, f.content):
        return {"id": doc["id"], "status": "error", "error": f"not a PDF ({f.content_type})"}
    r: PdfText = extract_pdf(f.content, image_dir=None if dry_run else page_image_dir(data_dir, town_slug, sha256(f.content)),
                             high_value=high_value)
    before, after = word_count(doc["body"]), word_count(r.text)
    res = {"id": doc["id"], "title": doc["title"], "meeting_id": doc["meeting_id"], "words_before": before,
           "words_after": after, **r.meta(data_dir)}
    if after <= before:
        res["status"] = "no better"
        return res
    res["status"] = "would update" if dry_run else "updated"
    if dry_run:
        return res
    meta = {**r.meta(data_dir), "scanned": False, "reextracted": True}
    if doc["text_path"]:
        _rewrite_raw(data_dir, town_slug, doc["text_path"], r.text)
    conn.execute(
        """UPDATE documents SET body=%s, chars=%s, fetched_at=now(),
                  meta = (meta - 'warning' - 'unreadable' - 'ocr_unavailable' - 'empty_pages') || %s
            WHERE id=%s""",
        (r.text, len(r.text), Jsonb(meta), doc["id"]))
    return res


def reextract(conn, http: PoliteClient, data_dir: Path, town_slug: str, docs: list[dict],
              *, dry_run: bool = False, high_value: bool = False) -> list[dict]:
    out = []
    for d in docs:
        try:
            out.append(reextract_document(conn, http, data_dir, town_slug, d, dry_run=dry_run, high_value=high_value))
            conn.commit()
        except Exception as e:  # noqa: BLE001 - keep going; report per document
            conn.rollback()
            log.warning("re-extract %s failed: %s", d["id"], e)
            out.append({"id": d["id"], "title": d["title"], "status": "error", "error": str(e)[:300]})
    return out


def _rewrite_raw(data_dir: Path, town_slug: str, text_path: str, text: str) -> None:
    """Replace the text of a raw file, keeping its frontmatter."""
    path = data_dir / text_path
    front = {}
    if path.exists():
        m = re.match(r"---\n(.*?)\n---\n", path.read_text(), re.S)
        if m:
            for line in m.group(1).splitlines():
                k, _, v = line.partition(": ")
                front[k] = v.strip('"')
    rel = text_path.split("/raw/", 1)[1] if "/raw/" in text_path else text_path
    write_raw(data_dir, town_slug, rel, text, front or None)
