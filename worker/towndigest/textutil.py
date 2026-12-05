"""Text extraction and raw-file storage."""
from __future__ import annotations

import hashlib
import io
import logging
import re
from pathlib import Path

log = logging.getLogger(__name__)


def sha256(data: bytes | str) -> str:
    if isinstance(data, str):
        data = data.encode()
    return hashlib.sha256(data).hexdigest()


def pdf_to_text(data: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    pages = []
    for i, page in enumerate(reader.pages, 1):
        plain = page.extract_text() or ""
        try:
            # Layout mode keeps table columns aligned but returns nothing for rotated pages.
            layout = page.extract_text(extraction_mode="layout") or ""
        except Exception:  # noqa: BLE001
            layout = ""
        t = layout if len(layout.split()) >= 0.9 * len(plain.split()) and layout.strip() else plain
        pages.append(f"--- page {i} ---\n{_tidy(t)}")
    return "\n\n".join(pages).strip()


def _tidy(t: str) -> str:
    lines = [ln.rstrip() for ln in t.splitlines()]
    out = "\n".join(lines)
    return re.sub(r"\n{3,}", "\n\n", out).strip()


def is_pdf(content_type: str, data: bytes) -> bool:
    return "pdf" in (content_type or "").lower() or data[:5] == b"%PDF-"


def write_raw(data_dir: Path, town_slug: str, rel: str, text: str, frontmatter: dict | None = None) -> str:
    """Write a raw text file under DATA_DIR/<town>/raw/ (readable by Claude Desktop). Returns the relative path."""
    path = data_dir / town_slug / "raw" / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    head = ""
    if frontmatter:
        head = "---\n" + "".join(f"{k}: {_yaml_scalar(v)}\n" for k, v in frontmatter.items() if v is not None) + "---\n\n"
    path.write_text(head + text)
    return str(path.relative_to(data_dir))


def _yaml_scalar(v) -> str:
    s = str(v)
    return '"' + s.replace('"', '\\"') + '"' if re.search(r"[:#\[\]{}\"']", s) else s
