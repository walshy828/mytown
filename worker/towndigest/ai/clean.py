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
- the left margin and runs of spaces in ordinary text; table lines (two or more wide gaps) keep a column gap, but
  any gap is narrowed to GAP_MAX spaces (some PDFs print tens of thousands of spaces between columns: one
  "warrant" was 65M characters, 99.9% spaces)
- blank pages (marked "(blank page)", so page numbers stay in step)
- packets (`trim_packet`, summaries and meeting previews only): runs of earlier meetings' minutes and of recorded
  instruments (deeds, easements) shortened to their opening and a one-line stub; long gaps of spaces narrowed; and, only
  when the packet is still over budget, the longest pages cut first (`fit_pages`) instead of dropping the tail
- caption transcripts: one [h:mm:ss] mark per ~45 seconds instead of one per caption line, and sound tags like
  [laughter]; the speaker's name only when the speaker changes (not on every paragraph); and speech noise
  (`tidy_speech`): fillers (um, uh), stutters and repeated words or short phrases ("the the", "we don't we don't"),
  and "you know," / "I mean," used as fillers. Words that can carry meaning stay: "Okay.", "Right.", "Correct." can
  be someone agreeing, and "sort of" / "kind of" can soften a claim. Numbers are never collapsed ("5 5" may be a
  count).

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
WIDE_RUN = re.compile(r"[ \t]{5,}")    # a table gap wider than GAP_MAX
ZONE = 3                 # header / footer zone: this many non-empty lines at the top and bottom of a page
TRANSCRIPT_EVERY = 45    # seconds between timestamps in a cleaned transcript
FIGURE_GAP = re.compile(r"\S[ \t]{4,}[$(-]{0,3}\d[\d,.]*[%)]?$")   # a label, a wide gap, then one figure
GAP_MAX = 4              # widest run of spaces kept between table columns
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
        else:
            s = WIDE_RUN.sub(" " * GAP_MAX, s)
        out.append(s.rstrip())
    body = "\n".join(out).strip("\n")
    return body if len(norm(body)) >= 15 else "(blank page)"


def compact_text(text: str) -> str:
    """Text for the search index and the MCP server: every word kept, padding dropped. Runs of spaces become one, blank
    lines at most one, and a table line's columns are split by " | " (not commas, which figures use: "1,234").
    A line is a table line with two or more gaps of 4+ spaces, or one gap before a figure ("Salaries      1,234").
    An empty cell leaves no mark, so a row can have fewer cells than its header: check figures on the page itself.
    Not for documents.body: the rule-based parsers find columns by those gaps."""
    out: list[str] = []
    for ln in text.split("\n"):
        s = LEADER.sub(" … ", ln).strip()
        if _is_table_line(s) or FIGURE_GAP.search(s):
            s = re.sub(r"[ \t]{3,}", " | ", s)
        s = re.sub(r"[ \t]{2,}", " ", s)
        if s or (out and out[-1]):
            out.append(s)
    return "\n".join(out).strip("\n")


def clean_pages(pages: dict[int, str]) -> dict[int, str]:
    """Page number -> cleaned text, with the document's running headers and footers kept only the first time."""
    repeated = running_lines(pages)
    seen: set[str] = set()
    return {n: "\n" + clean_page(t, repeated, seen) + "\n" for n, t in pages.items()}


SPEAKER_LINE = re.compile(r"^(Speaker \d+|[A-Z][\w.'’-]*(?: [A-Z][\w.'’-]*){0,3}): ")


# Fillers, with the commas around them ("is, uh, fine" -> "is fine"). "uh-huh" and "mm-hmm" mean yes, so they stay.
FILLER = re.compile(r"(?:,\s*)?(?<![\w-])(?:um+|uh+|erm|hmm+)(?![\w-]),?", re.I)
# "you know" / "I mean" as fillers: set off by commas, or opening a sentence with one. "do you know the cost" stays.
HEDGE = re.compile(r",\s*(?:you know|I mean),|(?:^|(?<=[.?!]\s))(?:you know|I mean),\s*", re.I)
# A word, or a phrase of up to three words, said two or more times in a row. Letters only, so figures never collapse.
STUTTER = re.compile(r"\b((?:[A-Za-z][A-Za-z'’-]*)(?:\s+[A-Za-z][A-Za-z'’-]*){0,2})(?:[\s,]+\1\b)+", re.I)


def tidy_speech(said: str) -> str:
    """Speech noise out of one stretch of transcript text; see the module notes for what stays."""
    out = FILLER.sub(" ", said)
    for _ in range(2):                       # "You know, I mean, we" and "I I I think" need a second pass
        out = HEDGE.sub(lambda m: " " if m.group(0).startswith(",") else "", out)
        out = STUTTER.sub(r"\1", out)
    out = re.sub(r"\s+([,.;:!?])", r"\1", out)          # no space before punctuation
    out = re.sub(r"([,;:])(?=[,.;:!?])", "", out)         # ",." -> "."
    out = re.sub(r"^[,.;:\s]+", "", out)                  # nothing left before the first word
    return re.sub(r"\s{2,}", " ", out).strip()


def clean_transcript(text: str, every: int = TRANSCRIPT_EVERY) -> str:
    """Caption lines merged into paragraphs of about `every` seconds, each starting with its first [h:mm:ss], with the
    speech noise taken out (`tidy_speech`). In a transcript with speaker labels ("[0:01:02] Speaker 2: ..." from an
    enhanced transcript) a paragraph also starts at every change of speaker, and the label is written only there."""
    stamped = [TIME_LINE.match(ln.strip()) for ln in text.split("\n")]
    stamped = [m for m in stamped if m]
    labelled = len(stamped) >= 10 and sum(1 for m in stamped if SPEAKER_LINE.match(m[4])) >= 0.8 * len(stamped)
    out: list[str] = []
    cur: list[str] = []
    start, last, who = None, -10**9, None
    labelled_now = None   # the speaker whose label was last written
    label = None          # the label this paragraph opens with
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
                out.append(_para(start, label, cur))
            cur, start, last, label = [], f"{m[1]}:{m[2]}:{m[3]}", sec, None
            if labelled:
                who = spk
                if spk and spk != labelled_now:
                    label = labelled_now = spk
        if said:
            cur.append(said)
    if cur:
        out.append(_para(start, label, cur))
    return "\n".join(p for p in out if p)


def _para(start: str | None, label: str | None, words: list[str]) -> str:
    """One paragraph: its time mark, the speaker label (kept apart from tidy_speech, so a name is never taken for a
    repeated word), then the tidied speech. Empty when nothing is left."""
    said = tidy_speech(" ".join(words))
    if not said:
        return ""
    return (f"[{start}] " if start else "") + (f"{label}: " if label else "") + said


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


# ---- packets: what a meeting summary or preview doesn't need to read in full ------------------------------------

MINUTES_KEEP = 1200      # characters kept from the opening of an earlier meeting's minutes
INSTRUMENT_KEEP = 1500   # ... and of a recorded instrument (deed, easement, certificate)
LEGAL = re.compile(r"\b(grantor|grantee|quitclaim|whereas|hereinafter|registry of deeds|notary public|hereby|premises|"
                   r"easements?|conveyance|witness|covenants?)\b", re.I)
MINUTES_DATE = re.compile(r"Meeting Date:\s*((?:[A-Z][a-z]+day,\s*)?[A-Z][a-z]+ \d{1,2}, \d{4})")
WIDE_GAP = re.compile(r" {10,}")


def _page_kind(text: str, prev: str) -> str:
    """'minutes' (an earlier meeting's minutes: first page says "Meeting Minutes" and "Meeting Date"; later pages start
    with a line number), 'instrument' (a deed or other recorded legal text: 3+ legal words, or 1+ right after one), else
    'body'. A page that starts a new set of minutes is 'minutes-start'."""
    head = text.lstrip()[:700]
    if re.search(r"meeting minutes", head, re.I) and re.search(r"meeting date", head, re.I):
        return "minutes-start"
    if prev in ("minutes", "minutes-start") and re.match(r"\d{1,4}\s+\S", text.lstrip()):
        return "minutes"
    legal = len({m.lower() for m in LEGAL.findall(text)})
    if legal >= 3 or (prev == "instrument" and legal >= 1):
        return "instrument"
    return "body"


def _head(text: str, keep: int) -> str:
    """The first `keep` characters, ended at a line break."""
    if len(text) <= keep:
        return text
    cut = text[:keep]
    return cut[:cut.rfind("\n")] if "\n" in cut[keep // 2:] else cut


def trim_pages(pages: dict[int, str]) -> tuple[dict[int, str], list[str]]:
    """Packet pages (already cleaned) with low-value runs shortened: earlier meetings' minutes and recorded instruments
    keep their opening and a stub; the run's other pages are left out. Long gaps of spaces are narrowed. Returns
    (pages, notes), a note for each shortened run so the summary can say what it didn't read."""
    out: dict[int, str] = {}
    notes: list[str] = []
    runs: list[tuple[str, list[int]]] = []
    prev = "body"
    for n in sorted(pages):
        k = _page_kind(pages[n], prev)
        prev = k
        kind = "minutes" if k.startswith("minutes") else k
        if kind != "body" and runs and runs[-1][0] == kind and k != "minutes-start" and runs[-1][1][-1] == n - 1:
            runs[-1][1].append(n)
        else:
            runs.append((kind, [n]))
    for kind, ns in runs:
        if kind == "body":
            for n in ns:
                out[n] = WIDE_GAP.sub("    ", pages[n])
            continue
        total = sum(len(pages[n]) for n in ns)
        keep = MINUTES_KEEP if kind == "minutes" else INSTRUMENT_KEEP
        span = f"{ns[0]}" if len(ns) == 1 else f"{ns[0]}-{ns[-1]}"
        if total <= keep * 1.5:        # hardly longer than what we'd keep
            for n in ns:
                out[n] = WIDE_GAP.sub("    ", pages[n])
            continue
        if kind == "minutes":
            d = MINUTES_DATE.search(pages[ns[0]])
            what = f"minutes of an earlier meeting{' (' + d[1] + ')' if d else ''}"
            why = "They are up for approval on the agenda; their decisions are summarized under that meeting."
        else:
            what = "a recorded legal instrument (deed, easement or certificate)"
            why = "Its opening says what it is; the rest is legal wording."
        head = WIDE_GAP.sub("    ", _head(pages[ns[0]], keep))
        out[ns[0]] = (head + f"\n[... packet page{'s' if len(ns) > 1 else ''} {span}: {what}, {total:,} characters; "
                      f"only the opening is shown. {why} ...]\n")
        notes.append(f"Packet page{'s' if len(ns) > 1 else ''} {span} ({what}) were shortened: "
                     f"{min(keep, total):,} of {total:,} characters read.")
    return out, notes


def fit_pages(pages: dict[int, str], budget: int, floor: int = 400) -> tuple[dict[int, str], bool]:
    """Pages cut to fit `budget` characters: the longest pages are cut first, to one shared length (short pages stay
    whole, and the space they leave goes to the long ones). Each cut page keeps its start. Returns (pages, was_cut)."""
    if sum(len(t) for t in pages.values()) <= budget:
        return dict(pages), False
    lo, hi = floor, max(len(t) for t in pages.values())
    while lo < hi:                                   # largest cap whose total still fits
        mid = (lo + hi + 1) // 2
        if sum(min(len(t), mid) for t in pages.values()) <= budget:
            lo = mid
        else:
            hi = mid - 1
    return {n: (t if len(t) <= lo else _head(t, lo) + " [… rest of page not shown]") for n, t in pages.items()}, True


def trim_packet(text: str, budget: int) -> tuple[str, list[str]]:
    """Cleaned packet text (with '--- page N ---' markers) shortened for a summary: trim_pages, then fit_pages to
    `budget`. Returns (text, notes). Text without page markers comes back unchanged."""
    _, marked = split_marked(text)
    if not marked:
        return text, []
    marks = {n: m for m, n, _ in marked}
    pages: dict[int, str] = {}
    for _, n, t in marked:
        pages[n] = pages.get(n, "") + t
    pages, notes = trim_pages(pages)
    pages, cut = fit_pages(pages, budget)
    if cut:
        notes.append(f"The packet was still over {budget:,} characters, so its longest pages were cut to fit.")
    return "".join(marks[n] + t for n, t in pages.items()), notes
