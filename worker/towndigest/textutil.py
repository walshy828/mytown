"""Text extraction and raw-file storage."""
from __future__ import annotations

import hashlib
import io
import logging
import re
import shutil
import subprocess
import tempfile
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

log = logging.getLogger(__name__)


def clean_text(text: str) -> str:
    """Text that can be encoded as UTF-8. Some PDFs' text layers carry surrogate code points, which raise on encode:
    a high + low pair becomes its character, a lone one becomes U+FFFD."""
    return text.encode("utf-16", "surrogatepass").decode("utf-16", "replace")


def news_publisher(kind: str | None, url: str | None) -> str | None:
    """How a local news article (documents.kind 'news', from an RSS source) is labeled wherever a model reads topic
    evidence, so a writer can tell a blog's reporting and views from a town record. None for everything else."""
    if kind != "news":
        return None
    host = (urlsplit(url or "").hostname or "").removeprefix("www.")
    return f"{host or 'local news'} (local news site, not a town record)"


def sha256(data: bytes | str) -> str:
    if isinstance(data, str):
        data = clean_text(data).encode()
    return hashlib.sha256(data).hexdigest()


def pdf_to_text(data: bytes) -> str:
    return extract_pdf(data).text


# Some fonts have no usable map back to Unicode, so the text layer is noise although the page prints fine:
# glyph codes ("/0/1 /2/3 /i255", "/gid00050/gid00028"), private-use characters, or shifted letters with control
# characters for spaces ("3DUFHO\x03%RXQGDU\\"). Such a page is OCR'd like a scan.
# A code never starts inside a word or number, so dates ("6/10/2025") and URL paths don't count.
_GLYPH_CODES = re.compile(r"(?<![A-Za-z0-9/])(?:/(?:gid|[iaGCcg])?\d{1,5}(?![A-Za-z0-9.,%-]))+")
_BAD_CHAR = re.compile(r"[\x01-\x08\x0e-\x1f\ue000-\uf8ff\ufffd]")
_PLAIN_WORD = re.compile(r"""[("'\u201c\u2018]?(?:[A-Z]?[a-z]+(?:['\u2019-][A-Za-z]+)?|[A-Z]+|\$?\d[\d,./:-]*%?)[.,;:!?)"'\u201d\u2019]*""")
GLYPH_SHARE = 0.3       # share of a page's non-space characters that are glyph codes
BAD_CHAR_SHARE = 0.08   # ... or control / private-use / replacement characters (a few bullet glyphs are normal)
GARBLED_MIN_CHARS = 40  # too little text to judge below this


def is_garbled(text: str) -> bool:
    """True when a page's text is unreadable font output rather than words."""
    chars = sum(len(w) for w in text.split())
    if chars < GARBLED_MIN_CHARS:
        return False
    return (sum(len(m.group()) for m in _GLYPH_CODES.finditer(text)) >= GLYPH_SHARE * chars
            or len(_BAD_CHAR.findall(text)) >= BAD_CHAR_SHARE * chars)


def readable_words(text: str) -> int:
    """Words a reader could use: for comparing a garbled text layer with what OCR got."""
    return sum(1 for w in text.split() if _PLAIN_WORD.fullmatch(w))


# A page with fewer words than this in its text layer is treated as a scan and OCR'd.
OCR_MIN_WORDS = 20
OCR_MAX_PAGES = 300
OCR_DPI = 300
OCR_TIMEOUT = 120  # seconds per page, per tool
# OCR pages below this mean word confidence are listed in meta.low_confidence_pages (and their images kept),
# so a person or a vision model can check them.
OCR_LOW_CONFIDENCE = 80.0
# Kept page images: smaller than the OCR render (150 dpi JPEG, ~0.15 MB a page) and capped per document,
# except for high-value documents (annual reports, plans, budgets...), which keep every scanned page.
IMAGE_DPI = 150
IMAGE_JPEG_QUALITY = 75
MAX_PAGE_IMAGES = 20


@dataclass
class PageText:
    n: int
    method: str  # text | ocr | none
    words: int
    confidence: float | None = None  # mean Tesseract word confidence, 0-100 (OCR pages only)
    garbled: bool = False            # the text layer was unreadable font output


@dataclass
class PdfText:
    text: str
    pages: list[PageText] = field(default_factory=list)
    ocr_unavailable: bool = False
    image_dir: str | None = None  # where kept page images are (page-<n>.jpg)
    image_pages: list[int] = field(default_factory=list)
    images_capped: bool = False   # more pages qualified than the cap allowed
    original: str | None = None   # the original PDF, kept for must-read (high_value) documents

    @property
    def method(self) -> str:
        """text / ocr / mixed / none, over the pages that gave back any text."""
        used = {p.method for p in self.pages if p.method != "none"}
        if not used:
            return "none"
        return used.pop() if len(used) == 1 else "mixed"

    @property
    def ocr_pages(self) -> list[int]:
        return [p.n for p in self.pages if p.method == "ocr"]

    @property
    def low_confidence_pages(self) -> list[int]:
        return [p.n for p in self.pages
                if p.method == "ocr" and p.confidence is not None and p.confidence < OCR_LOW_CONFIDENCE]

    def meta(self, root: Path | None = None) -> dict:
        """Fields to merge into documents.meta, so later steps know how the text was got.
        `root` (the DATA_DIR) makes the page-image folder a relative path, like documents.text_path."""
        out: dict = {"text_method": self.method, "page_count": len(self.pages)}
        if self.ocr_pages:
            confs = [p.confidence for p in self.pages if p.method == "ocr" and p.confidence is not None]
            out["ocr_pages"] = self.ocr_pages
            if confs:
                out["ocr_confidence"] = round(sum(confs) / len(confs), 1)
        low = self.low_confidence_pages
        if low:
            out["low_confidence_pages"] = low
        if self.image_dir:
            d = Path(self.image_dir)
            out["page_images"] = str(d.relative_to(root)) if root and d.is_relative_to(root) else str(d)
            out["image_pages"] = self.image_pages
            if self.images_capped:
                out["images_capped"] = True
        if self.original:
            o = Path(self.original)
            out["original_pdf"] = str(o.relative_to(root)) if root and o.is_relative_to(root) else str(o)
        garbled = [p.n for p in self.pages if p.garbled]
        if garbled:
            out["garbled_pages"] = garbled
        empty = [p.n for p in self.pages if p.method == "none"]
        if empty:
            out["empty_pages"] = empty
        if self.ocr_unavailable:
            out["ocr_unavailable"] = True
        if self.method == "none":
            out["unreadable"] = True
        return out


def ocr_available() -> bool:
    return bool(shutil.which("pdftoppm") and shutil.which("tesseract"))


def extract_pdf(data: bytes, *, ocr: bool = True, min_words: int = OCR_MIN_WORDS,
                max_ocr_pages: int = OCR_MAX_PAGES, image_dir: Path | None = None,
                high_value: bool = False, page_threads: int = 1,
                progress: Callable[[int, int], None] | None = None) -> PdfText:
    """Text of every page. Uses the PDF's own text layer, and OCRs (poppler + Tesseract) any page whose
    text layer has fewer than `min_words` words, i.e. a scanned page, or is unreadable font output (`is_garbled`).
    Decided per page, because typed minutes often come with scanned attachments. A garbled layer that OCR can't
    replace is dropped, so glyph codes are never stored as text.

    With `image_dir`, page images are kept there as page-<n>.jpg (150 dpi) for a person or a vision model:
    - normally only OCR pages with low confidence or no text, at most MAX_PAGE_IMAGES per document;
    - with `high_value` (annual reports, plans, budgets...), every scanned page, with no cap, and up to
      3x the usual OCR page limit, so the full document is captured; the original PDF is kept there too,
      as original.pdf, scanned or not.

    `page_threads` OCRs that many scanned pages at once (each is its own pdftoppm + tesseract process, so threads
    are enough). `progress(done, total)` is called from this thread after each scanned page."""
    if high_value:
        max_ocr_pages *= 3
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    texts: list[str] = []
    pages: list[PageText] = []
    original: str | None = None
    if high_value and image_dir:
        try:
            image_dir.mkdir(parents=True, exist_ok=True)
            (image_dir / "original.pdf").write_bytes(data)
            original = str(image_dir / "original.pdf")
        except OSError as e:
            log.warning("could not keep the original pdf: %s", e)
    for i, page in enumerate(reader.pages, 1):
        try:
            t = _text_layer(page)
        except Exception as e:  # noqa: BLE001 - one broken page must not lose the rest
            log.warning("pdf page %s: text layer failed: %s", i, e)
            t = ""
        texts.append(t)
        if is_garbled(t):
            words = readable_words(t)
            pages.append(PageText(i, "text" if words else "none", words, garbled=True))
        else:
            pages.append(PageText(i, "text" if t.split() else "none", len(t.split())))

    result = PdfText("", pages, original=original)
    scans = [p for p in pages if p.words < min_words or p.garbled]
    if ocr and scans:
        if not ocr_available():
            log.warning("pdf has %d page(s) with no text layer, but pdftoppm/tesseract are not installed", len(scans))
            result.ocr_unavailable = True
        else:
            with tempfile.TemporaryDirectory(prefix="towndigest-ocr-") as tmp:
                pdf_path = Path(tmp) / "in.pdf"
                pdf_path.write_bytes(data)
                todo = scans[:max_ocr_pages]

                def read(p: PageText) -> tuple[PageText, str | None, float | None]:
                    try:
                        text, conf = _ocr_page(pdf_path, p.n, Path(tmp))
                    except (subprocess.SubprocessError, OSError) as e:
                        log.warning("ocr page %s failed: %s", p.n, e)
                        return p, None, None
                    finally:
                        (Path(tmp) / f"p{p.n}.png").unlink(missing_ok=True)   # the 300 dpi OCR render
                    return p, text, conf

                with ThreadPoolExecutor(max_workers=max(1, page_threads)) as pool:
                    for k, (p, text, conf) in enumerate(pool.map(read, todo), 1):
                        # Keep the OCR only when it beats the (thin or garbled) text layer.
                        if text is not None and len(text.split()) > p.words and not is_garbled(text):
                            texts[p.n - 1] = text
                            p.method, p.words, p.confidence = "ocr", len(text.split()), conf
                        if progress:
                            progress(k, len(todo))
                    # Page images, chosen in page order (so the cap keeps the first hard pages), rendered in parallel.
                    keep_images: list[int] = []
                    for p in todo:
                        hard = p.method == "none" or (p.confidence is not None and p.confidence < OCR_LOW_CONFIDENCE)
                        if not image_dir or not (high_value or hard):
                            continue
                        if not high_value and len(keep_images) >= MAX_PAGE_IMAGES:
                            result.images_capped = True
                            continue
                        keep_images.append(p.n)
                    if keep_images:
                        image_dir.mkdir(parents=True, exist_ok=True)

                        def render(n: int) -> int | None:
                            try:
                                _render_image(pdf_path, n, image_dir / f"page-{n}")
                                return n
                            except (subprocess.SubprocessError, OSError) as e:
                                log.warning("page image %s failed: %s", n, e)
                                return None
                        result.image_pages = [n for n in pool.map(render, keep_images) if n is not None]
                        if result.image_pages:
                            result.image_dir = str(image_dir)
            if len(scans) > max_ocr_pages:
                log.warning("pdf has %d scanned pages; OCR'd the first %d", len(scans), max_ocr_pages)

    # A garbled layer OCR didn't replace, with next to nothing readable in it: better empty (and flagged) than noise.
    for p in pages:
        if p.garbled and p.method != "ocr" and p.words < min_words:
            texts[p.n - 1] = ""
            p.method, p.words = "none", 0

    parts = []
    for p, t in zip(pages, texts):
        label = f"--- page {p.n} (scanned; text read by OCR) ---" if p.method == "ocr" else f"--- page {p.n} ---"
        parts.append(f"{label}\n{_tidy(t)}")
    result.text = "\n\n".join(parts).strip()
    return result


def _text_layer(page) -> str:
    plain = page.extract_text() or ""
    try:
        # Layout mode keeps table columns aligned but returns nothing for rotated pages.
        layout = page.extract_text(extraction_mode="layout") or ""
    except Exception:  # noqa: BLE001
        layout = ""
    return layout if len(layout.split()) >= 0.9 * len(plain.split()) and layout.strip() else plain


def _render_image(pdf_path: Path, n: int, stem: Path) -> None:
    """Save one page as <stem>.jpg at IMAGE_DPI: small enough to keep, sharp enough to read."""
    subprocess.run(["pdftoppm", "-r", str(IMAGE_DPI), "-f", str(n), "-l", str(n), "-jpeg",
                    "-jpegopt", f"quality={IMAGE_JPEG_QUALITY}", "-singlefile", str(pdf_path), str(stem)],
                   check=True, capture_output=True, timeout=OCR_TIMEOUT)


def _ocr_page(pdf_path: Path, n: int, tmp: Path) -> tuple[str, float | None]:
    """Render one page with pdftoppm and read it with Tesseract. Returns (text, mean word confidence)."""
    stem = tmp / f"p{n}"
    subprocess.run(["pdftoppm", "-r", str(OCR_DPI), "-f", str(n), "-l", str(n), "-png", "-singlefile",
                    str(pdf_path), str(stem)], check=True, capture_output=True, timeout=OCR_TIMEOUT)
    img = stem.with_suffix(".png")
    out = tmp / f"o{n}"
    # --psm 1: detect page orientation (scans are often rotated), then segment automatically.
    # Falls back to the default mode when the orientation model (osd) is not installed.
    for psm in ("1", "3"):
        r = subprocess.run(["tesseract", str(img), str(out), "--psm", psm, "txt", "tsv"],
                           capture_output=True, timeout=OCR_TIMEOUT)
        if r.returncode == 0:
            break
    else:
        raise subprocess.CalledProcessError(r.returncode, "tesseract", stderr=r.stderr)
    text = out.with_suffix(".txt").read_text(errors="replace")
    return text, _tsv_confidence(out.with_suffix(".tsv").read_text(errors="replace"))


def _tsv_confidence(tsv: str) -> float | None:
    """Mean confidence of recognized words in Tesseract's TSV output (level 5 rows with text)."""
    confs = []
    for line in tsv.splitlines()[1:]:
        cols = line.split("\t")
        if len(cols) >= 12 and cols[0] == "5" and cols[11].strip():
            try:
                c = float(cols[10])
            except ValueError:
                continue
            if c >= 0:
                confs.append(c)
    return round(sum(confs) / len(confs), 1) if confs else None


def _tidy(t: str) -> str:
    # Some PDFs' text layers carry NUL characters, which Postgres text columns refuse.
    t = clean_text(t.replace("\x00", ""))
    lines = [ln.rstrip() for ln in t.splitlines()]
    out = "\n".join(lines)
    return re.sub(r"\n{3,}", "\n\n", out).strip()


def page_image_dir(data_dir: Path, town_slug: str, content_hash: str) -> Path:
    """Where to keep images of a document's hard-to-read pages: DATA_DIR/<town>/raw/pages/<hash16>/."""
    return data_dir / town_slug / "raw" / "pages" / content_hash[:16]


def is_pdf(content_type: str, data: bytes) -> bool:
    return "pdf" in (content_type or "").lower() or data[:5] == b"%PDF-"


def write_raw(data_dir: Path, town_slug: str, rel: str, text: str, frontmatter: dict | None = None) -> str:
    """Write a raw text file under DATA_DIR/<town>/raw/ (readable by Claude Desktop). Returns the relative path."""
    path = data_dir / town_slug / "raw" / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    head = ""
    if frontmatter:
        head = "---\n" + "".join(f"{k}: {_yaml_scalar(v)}\n" for k, v in frontmatter.items() if v is not None) + "---\n\n"
    path.write_text(clean_text(head + text), encoding="utf-8")
    return str(path.relative_to(data_dir))


def _yaml_scalar(v) -> str:
    s = str(v)
    return '"' + s.replace('"', '\\"') + '"' if re.search(r"[:#\[\]{}\"']", s) else s
