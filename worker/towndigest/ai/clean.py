"""Clean document text before it goes to a model: drop layout noise, keep every word a reader needs.

Applied only to the text written into AI task files and prompts, never to what is stored: documents.body, input
hashes and the import checks keep the raw text. The quote checks compare letters and digits only (spacing and
punctuation are ignored), so a quote taken from the cleaned text is still found in the raw text, and the card
import also accepts a quote found in the cleaned text.

What it removes:
- running headers and footers: lines in the top or bottom three lines of a page that recur on many pages (kept the
  first time they appear, so the document's name and date are still read once)
- page-number lines ("Page 3 of 12", "- 4 -") at the top or bottom of a page
- dot leaders and rule lines ("Salaries .......... 1,234" reads "Salaries … 1,234")
- the left margin and runs of spaces in ordinary text; table lines (two or more wide gaps) keep their spacing,
  because column alignment is what makes a table readable
- blank pages (marked "(blank page)", so page numbers stay in step)
- caption transcripts: one [h:mm:ss] mark per ~45 seconds instead of one per caption line, and sound tags like
  [laughter]

See docs/enrichment-design.md ("Cleaning text for the model").
"""
from __future__ import annotations

import hashlib
import re
from collections import Counter

PAGE_RE = re.compile(r"^--- page (\d+)(?: \([^)\n]*\))? ---[ \t]*$", re.M)
TIME_LINE = re.compile(r"^\[(\d{1,2}):(\d{2}):(\d{2})\]\s?(.*)$")
SOUND_TAG = re.compile(r"\[(?:music|applause|laughter|clears throat|inaudible|noise|silence)\]\s*", re.I)
LEADER = re.compile(r"(?:[ \t]?\.){4,}[ \t]?|_{4,}|-{4,}|={4,}|(?:\. ){3,}")
PAGE_NO = re.compile(r"(?:page\s*)?\d{1,4}(?:\s*(?:of|/)\s*\d{1,4})?|[-–—]\s*\d{1,4}\s*[-–—]|\d{1,4}\s*\|.*|.*\|\s*\d{1,4}",
                     re.I)
ZONE = 3                 # header / footer zone: this many non-empty lines at the top and bottom of a page
TRANSCRIPT_EVERY = 45    # seconds between timestamps in a cleaned transcript
MIN_DUP_CHARS = 200      # a page this short is never replaced by "same as document X page N"


def norm(s: str) -> str:
    return " ".join(re.sub(r"[^0-9a-z]+", " ", s.lower()).split())


def _key(line: str) -> str:
    """A line as a header/footer: case, spacing and numbers ignored ("Page 3" and "Page 4" are the same line)."""
    return re.sub(r"\d+", "#", " ".join(line.split()).lower())


def _is_table_line(s: str) -> bool:
    """Two or more column gaps of 4+ spaces (justified prose stretches to 2-3)."""
    return len(re.findall(r"\S {4,}(?=\S)", s)) >= 2


def _zone_lines(text: str) -> list[int]:
    """Indexes of the header/footer zone lines of one page: none on a short page, where they'd be the whole page;
    table lines (a repeated column heading) never count."""
    lines = text.split("\n")
    idx = [i for i, ln in enumerate(lines) if ln.strip()]
    if len(idx) < 3 * ZONE:
        return []
    return [i for i in sorted(set(idx[:ZONE] + idx[-ZONE:])) if not _is_table_line(lines[i].strip())]


def running_lines(pages: dict[int, str]) -> set[str]:
    """Keys of lines that recur in the header/footer zone of at least 3 pages and 40% of them (4+ pages only)."""
    if len(pages) < 4:
        return set()
    c: Counter[str] = Counter()
    for text in pages.values():
        lines = text.split("\n")
        c.update({_key(lines[i]) for i in _zone_lines(text) if len(lines[i].strip()) < 160})
    need = max(3, 0.4 * len(pages))
    return {k for k, v in c.items() if v >= need and k.strip("# ")}


def clean_page(text: str, repeated: set[str] = frozenset(), seen: set[str] | None = None) -> str:
    """One page. `repeated` are running-line keys to drop; `seen` collects the ones already kept once."""
    lines = text.split("\n")
    zone = set(_zone_lines(text))
    margin = min((len(ln) - len(ln.lstrip(" "))) for ln in lines if ln.strip()) if any(ln.strip() for ln in lines) else 0
    out: list[str] = []
    for i, ln in enumerate(lines):
        s = ln.rstrip()
        if not s.strip():
            if out and out[-1] != "":
                out.append("")
            continue
        if i in zone:
            k = _key(s)
            if k in repeated:
                if seen is None or k in seen:
                    continue
                seen.add(k)
            if PAGE_NO.fullmatch(s.strip()) and len(s.strip()) < 40:
                continue
        s = s[margin:] if s[:margin].strip() == "" else s.lstrip()
        s = LEADER.sub(" … ", s)
        if not _is_table_line(s.strip()):
            s = re.sub(r"[ \t]{2,}", " ", s.strip())
        out.append(s.rstrip())
    body = "\n".join(out).strip("\n")
    return body if len(norm(body)) >= 15 else "(blank page)"


def clean_pages(pages: dict[int, str]) -> dict[int, str]:
    """Page number -> cleaned text, with the document's running headers and footers kept only the first time."""
    repeated = running_lines(pages)
    seen: set[str] = set()
    return {n: "\n" + clean_page(t, repeated, seen) + "\n" for n, t in pages.items()}


SPEAKER_LINE = re.compile(r"^(Speaker \d+|[A-Z][\w.'’-]*(?: [A-Z][\w.'’-]*){0,3}): ")


def clean_transcript(text: str, every: int = TRANSCRIPT_EVERY) -> str:
    """Caption lines merged into paragraphs of about `every` seconds, each starting with its first [h:mm:ss].
    In a transcript with speaker labels ("[0:01:02] Speaker 2: ..." from an enhanced transcript) a paragraph also
    starts at every change of speaker and keeps one label."""
    stamped = [TIME_LINE.match(ln.strip()) for ln in text.split("\n")]
    stamped = [m for m in stamped if m]
    labelled = len(stamped) >= 10 and sum(1 for m in stamped if SPEAKER_LINE.match(m[4])) >= 0.8 * len(stamped)
    out: list[str] = []
    cur: list[str] = []
    start, last, who = None, -10**9, None
    for ln in text.split("\n"):
        m = TIME_LINE.match(ln.strip())
        if not m:
            if ln.strip():
                cur.append(" ".join(ln.split()))
            continue
        sec = int(m[1]) * 3600 + int(m[2]) * 60 + int(m[3])
        said = SOUND_TAG.sub("", m[4]).strip()
        spk = None
        if labelled and (sm := SPEAKER_LINE.match(said)):
            spk, said = sm[1], said[sm.end():]
        if sec - last >= every or (labelled and spk != who):
            if cur:
                out.append((f"[{start}] " if start else "") + " ".join(cur))
            cur, start, last = [], f"{m[1]}:{m[2]}:{m[3]}", sec
            if labelled:
                who = spk
                if spk:
                    cur.append(f"{spk}:")
        if said:
            cur.append(said)
    if cur:
        out.append((f"[{start}] " if start else "") + " ".join(cur))
    return "\n".join(out)


def is_transcript(text: str) -> bool:
    lines = [ln for ln in text.split("\n")[:200] if ln.strip()]
    return bool(lines) and sum(1 for ln in lines if TIME_LINE.match(ln.strip())) >= 0.3 * len(lines)


def split_marked(text: str) -> tuple[str, list[tuple[str, int, str]]]:
    """(text before the first marker, [(marker line, page number, page text)]) — markers kept as written."""
    marks = list(PAGE_RE.finditer(text))
    if not marks:
        return text, []
    pages = []
    for i, m in enumerate(marks):
        end = marks[i + 1].start() if i + 1 < len(marks) else len(text)
        pages.append((m.group(0), int(m.group(1)), text[m.end():end]))
    return text[:marks[0].start()], pages


def clean_for_ai(text: str | None, kind: str | None = None) -> str:
    """Any document text: transcripts get timestamp thinning, page-marked text page cleaning, the rest line cleaning."""
    if not text:
        return text or ""
    if kind == "transcript" or (kind is None and is_transcript(text)):
        return clean_transcript(text)
    head, marked = split_marked(text)
    if not marked:
        return clean_page(text)
    cleaned = clean_pages({i: t for i, (_, _, t) in enumerate(marked)})
    return (clean_page(head) + "\n" if head.strip() else "") + "".join(
        mark + cleaned[i] for i, (mark, _, _) in enumerate(marked))


def page_key(text: str) -> str | None:
    """Fingerprint of a page's words, or None for a page too short to be worth sharing."""
    n = norm(text)
    return hashlib.sha1(n.encode()).hexdigest() if len(n) >= MIN_DUP_CHARS else None


def dedupe_pages(pages: dict[int, str], doc_id: int, seen: dict[str, tuple[int, int]]) -> dict[int, str]:
    """Replace a page whose words already appeared (in this document or an earlier one of the same export) with a
    pointer to where. `seen` is shared across the export: fingerprint -> (document id, page)."""
    out = {}
    for n, t in pages.items():
        k = page_key(t)
        if k and k in seen and seen[k] != (doc_id, n):
            d, p = seen[k]
            where = f"page {p} of this document" if d == doc_id else f"document {d} page {p}"
            out[n] = f"\n(same text as {where}; not repeated here)\n"
            continue
        if k and k not in seen:
            seen[k] = (doc_id, n)
        out[n] = t
    return out
