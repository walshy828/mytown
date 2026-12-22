"""Word and PowerPoint files, turned into PDFs so the rest of the reader works on them unchanged: page numbers to cite,
slide images, OCR of pictures of text. LibreOffice does the converting (installed in the worker image).

Excel files are left out on purpose: a sheet has no pages to cite, and the ones posted are mostly old budget workbooks.
"""
from __future__ import annotations

import io
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

from .textutil import is_pdf

CONVERT_TIMEOUT = 240          # seconds; well under the read queue's lease
OFFICE_KINDS = ("docx", "doc", "pptx", "ppt")
_OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"      # .doc, .ppt and .xls share this header: the content type tells them apart


class OfficeError(ValueError):
    pass


def office_kind(content_type: str | None, data: bytes) -> str | None:
    """docx | doc | pptx | ppt when the file is one we can turn into a PDF, else None."""
    if data[:4] == b"PK\x03\x04":
        try:
            names = set(zipfile.ZipFile(io.BytesIO(data)).namelist())
        except zipfile.BadZipFile:
            return None
        return "docx" if "word/document.xml" in names else "pptx" if "ppt/presentation.xml" in names else None
    if data[:8] == _OLE:
        ct = (content_type or "").lower()
        return "doc" if "msword" in ct else "ppt" if "powerpoint" in ct else None
    return None


def is_readable(content_type: str | None, data: bytes) -> bool:
    """A PDF, or a file that can be turned into one."""
    return is_pdf(content_type or "", data) or office_kind(content_type, data) is not None


def soffice() -> str | None:
    return shutil.which("soffice") or shutil.which("libreoffice")


def to_pdf(data: bytes, kind: str) -> bytes:
    """Convert one Office file. Each call has its own LibreOffice profile, so several can run at once."""
    exe = soffice()
    if exe is None:
        raise OfficeError("LibreOffice is not installed, so Word and PowerPoint files can't be read")
    with tempfile.TemporaryDirectory(prefix="towndigest-office-") as tmp:
        src = Path(tmp) / f"in.{kind}"
        src.write_bytes(data)
        try:
            r = subprocess.run(
                [exe, f"-env:UserInstallation=file://{tmp}/profile", "--headless", "--norestore", "--convert-to", "pdf",
                 "--outdir", tmp, str(src)], capture_output=True, timeout=CONVERT_TIMEOUT)
        except subprocess.TimeoutExpired as e:
            raise OfficeError(f"converting the {kind} file took more than {CONVERT_TIMEOUT} seconds") from e
        out = Path(tmp) / "in.pdf"
        if not out.exists():
            raise OfficeError(f"could not convert the {kind} file: {r.stderr.decode(errors='replace').strip()[:300]}")
        return out.read_bytes()


def as_pdf(content_type: str | None, data: bytes) -> tuple[bytes, str | None]:
    """(PDF bytes, the kind it was converted from or None). Raises OfficeError for anything else."""
    if is_pdf(content_type or "", data):
        return data, None
    kind = office_kind(content_type, data)
    if kind is None:
        raise OfficeError(f"not a PDF, Word or PowerPoint file ({content_type or 'unknown type'})")
    return to_pdf(data, kind), kind
