"""Pictures of PDF pages an editor picked to show on a topic (docs/admin-curation-design.md, build step 5).

The worker keeps a document's text, not usually its PDF. When an editor picks slides, this finds the PDF (a copy kept
by extraction, original.pdf beside the page images, or one fetched now at the site's polite pace and kept there for
next time), checks it is the same file the text came from (content hash), renders each picked page to a JPEG with
pdftoppm, and stores it in `page_images` for the web app to serve (/api/page-image/<doc>/<page>).
"""
from __future__ import annotations

import logging
import re
import shutil
import subprocess
import tempfile
import threading
from collections.abc import Callable
from pathlib import Path

from .http import FetchError, PoliteClient
from .office import as_pdf, is_readable
from .textutil import page_image_dir, sha256

log = logging.getLogger(__name__)

WIDTH = 1400              # px: sharp on a laptop, about 150-300 KB a slide
MAX_PDF_BYTES = 80 * 1024 * 1024
Renderer = Callable[[Path, int], tuple[bytes, int, int]]


def render_page(pdf: Path, page: int) -> tuple[bytes, int, int]:
    """One page as JPEG bytes, with its width and height."""
    if not shutil.which("pdftoppm"):
        raise ValueError("pdftoppm isn't installed on the worker (poppler-utils)")
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "p"
        r = subprocess.run(["pdftoppm", "-f", str(page), "-l", str(page), "-singlefile", "-jpeg", "-jpegopt", "quality=85",
                            "-scale-to-x", str(WIDTH), "-scale-to-y", "-1", str(pdf), str(out)],
                           capture_output=True, timeout=120)
        jpg = out.with_suffix(".jpg")
        if r.returncode or not jpg.exists():
            raise ValueError(f"couldn't draw page {page}: {r.stderr.decode(errors='replace')[:200]}")
        data = jpg.read_bytes()
    w, h = jpeg_size(data)
    return data, w, h


def jpeg_size(data: bytes) -> tuple[int, int]:
    """Width and height from a JPEG's start-of-frame marker (no imaging library needed)."""
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        marker, length = data[i + 1], int.from_bytes(data[i + 2:i + 4], "big")
        if marker in (0xC0, 0xC1, 0xC2):
            return int.from_bytes(data[i + 7:i + 9], "big"), int.from_bytes(data[i + 5:i + 7], "big")
        i += 2 + length
    raise ValueError("not a JPEG")


_DRIVE_FILE = re.compile(r"https://drive\.google\.com/(?:file/d/|open\?id=)([\w-]+)")


def download_url(url: str) -> str:
    """Where the file itself is: a Google Drive viewer link becomes Drive's download link (as the Drive collector uses)."""
    from .adapters.drive_meeting_folders import DOWNLOAD

    m = _DRIVE_FILE.match(url or "")
    return DOWNLOAD.format(id=m.group(1)) if m else url


def find_pdf(conn, data_dir: Path, town_slug: str, doc: dict, *, fetch: bool = True) -> Path:
    """The document's PDF on disk, fetching it once if no copy is kept."""
    candidates = []
    if (doc["meta"] or {}).get("original_pdf"):
        candidates.append(data_dir / doc["meta"]["original_pdf"])
    keep = page_image_dir(data_dir, town_slug, doc["content_hash"]) / "original.pdf"
    candidates.append(keep)
    for p in candidates:
        if p.exists():
            return p
    if not fetch:
        raise ValueError(f"no copy of document {doc['id']}'s PDF is kept")
    try:
        with PoliteClient(min_interval=3.0) as http:
            f = http.get(download_url(doc["url"]), max_bytes=MAX_PDF_BYTES)
    except FetchError as e:
        raise ValueError(f"couldn't download document {doc['id']}'s PDF: {e}") from e
    if not is_readable(f.content_type, f.content):
        raise ValueError(f"couldn't get document {doc['id']} as a PDF: the site sent {f.content_type or 'something else'} "
                         "(a file too large for Drive's direct download comes back as a web page)")
    if sha256(f.content) != doc["content_hash"]:
        # The town replaced the file since it was read: page numbers may no longer match the stored text.
        raise ValueError(f"document {doc['id']} has changed on the town site since it was read; wait for the next "
                         "collection run to re-read it, then pick the slides")
    keep.parent.mkdir(parents=True, exist_ok=True)
    keep.write_bytes(as_pdf(f.content_type, f.content)[0])
    return keep


def ensure(conn, data_dir: Path, town_slug: str, doc_id: int, pages: list[int], *,
           render: Renderer = render_page, fetch: bool = True) -> dict:
    """Make sure every page has a stored picture. Returns {"rendered": [...], "kept": [...]}."""
    have = {r["page"] for r in conn.execute("SELECT page FROM page_images WHERE document_id=%s AND page = ANY(%s)",
                                            (doc_id, pages)).fetchall()}
    todo = [p for p in pages if p not in have]
    if not todo:
        return {"rendered": [], "kept": sorted(have)}
    doc = conn.execute("SELECT id, url, content_hash, meta FROM documents WHERE id=%s AND town_slug=%s",
                       (doc_id, town_slug)).fetchone()
    if doc is None:
        raise ValueError(f"no document {doc_id}")
    pdf = find_pdf(conn, data_dir, town_slug, doc, fetch=fetch)
    for p in todo:
        data, w, h = render(pdf, p)
        conn.execute("""INSERT INTO page_images (document_id, page, width, height, bytes) VALUES (%s,%s,%s,%s,%s)
                        ON CONFLICT (document_id, page) DO UPDATE SET width=EXCLUDED.width, height=EXCLUDED.height,
                          bytes=EXCLUDED.bytes, created_at=now()""", (doc_id, p, w, h, data))
    conn.commit()
    log.info("page images: document %s pages %s", doc_id, todo)
    return {"rendered": todo, "kept": sorted(have)}


# --- Pictures for the site's document reader (docs/ui-review-2026-12.md §1e) -------------------------------------
# The reader shows the page itself beside its text. Never fetches anything on a reader's request: it uses a stored
# slide, a page image kept at extraction (OCR pages, page-<n>.jpg), or draws the page from a kept PDF and caches it
# beside the other images as view-<n>.jpg.

def _reader_doc(conn, town_slug: str, doc_id: int) -> dict | None:
    return conn.execute("SELECT id, url, content_hash, meta FROM documents WHERE id=%s AND town_slug=%s",
                        (doc_id, town_slug)).fetchone()


def reader_info(conn, data_dir: Path, town_slug: str, doc_id: int) -> dict:
    """Which pages of a document have a picture: {"all": true} when a PDF is kept, else the pages with one."""
    doc = _reader_doc(conn, town_slug, doc_id)
    if doc is None:
        return {"all": False, "pages": []}
    try:
        find_pdf(conn, data_dir, town_slug, doc, fetch=False)
        return {"all": True, "pages": []}
    except ValueError:
        pass
    pages = {r["page"] for r in conn.execute("SELECT page FROM page_images WHERE document_id=%s", (doc_id,)).fetchall()}
    d = page_image_dir(data_dir, town_slug, doc["content_hash"])
    if d.is_dir():
        for f in d.glob("*.jpg"):
            m = re.fullmatch(r"(?:page|view)-(\d+)\.jpg", f.name)
            if m:
                pages.add(int(m.group(1)))
    return {"all": False, "pages": sorted(pages)}


# Readers' requests draw at most this many pages at once: anyone can ask for any page, and each takes a CPU core.
_drawing = threading.BoundedSemaphore(2)
DRAW_WAIT = 20   # seconds to wait for a turn (the site gives up after 30)


def reader_page(conn, data_dir: Path, town_slug: str, doc_id: int, page: int, *,
                render: Renderer = render_page) -> bytes | None:
    """JPEG bytes of one page for the reader, or None when we hold no picture and no PDF."""
    row = conn.execute("SELECT bytes FROM page_images WHERE document_id=%s AND page=%s", (doc_id, page)).fetchone()
    if row:
        return bytes(row["bytes"])
    doc = _reader_doc(conn, town_slug, doc_id)
    if doc is None:
        return None
    d = page_image_dir(data_dir, town_slug, doc["content_hash"])
    for name in (f"view-{page}.jpg", f"page-{page}.jpg"):
        if (d / name).exists():
            return (d / name).read_bytes()
    try:
        pdf = find_pdf(conn, data_dir, town_slug, doc, fetch=False)
    except ValueError:
        return None
    if not _drawing.acquire(timeout=DRAW_WAIT):
        log.warning("reader page %s/%s: too many pages being drawn", doc_id, page)
        return None
    try:
        data, _, _ = render(pdf, page)
    except ValueError as e:
        log.warning("reader page %s/%s: %s", doc_id, page, e)
        return None
    finally:
        _drawing.release()
    d.mkdir(parents=True, exist_ok=True)
    (d / f"view-{page}.jpg").write_bytes(data)
    return data
