"""YouTube meeting titles → (board, date) and json3 captions → timestamped plain-text transcripts."""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

FILLER_RE = re.compile(r"(?<![\w'])(?:um+|uh+|erm|hmm+)(?![\w'])[,.]?\s*", re.I)
DATE_RE = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{2,4})")
MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
# "May 20, 2026", "Sept. 9 2026", "November 9, 2026"
MONTH_DATE_RE = re.compile(
    r"\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|"
    r"oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2}),?\s+(\d{4})\b", re.I)
# "2026_12_09", "2026-12-09"
# File names run dates into words ("Minutes_2026_03_11_Approved") and drop zeros ("2026_9_16"), so no \b here:
# an underscore counts as a word character.
ISO_DATE_RE = re.compile(r"(?<!\d)(20\d{2})([_-])(\d{1,2})\2(\d{1,2})(?!\d)")


@dataclass
class TitleInfo:
    board_raw: str            # title with the date and town name removed
    meeting_date: date | None


def find_date(text: str, date_regex: str | None = None) -> tuple[date | None, re.Match | None]:
    """Find a meeting date written as M/D/YY, 'Month D, YYYY' or YYYY_MM_DD."""
    m = (re.compile(date_regex) if date_regex else DATE_RE).search(text)
    if m:
        mm, dd, yy = (int(x) for x in m.groups()[:3])
        yy += 2000 if yy < 100 else 0
    elif (m := MONTH_DATE_RE.search(text)):
        mm, dd, yy = MONTHS[m.group(1)[:3].lower()], int(m.group(2)), int(m.group(3))
    elif (m := ISO_DATE_RE.search(text)):
        yy, mm, dd = (int(m.group(i)) for i in (1, 3, 4))
    else:
        return None, None
    try:
        return date(yy, mm, dd), m
    except ValueError:
        return None, m


def parse_title(title: str, town_name: str, date_regex: str | None = None) -> TitleInfo:
    d, m = find_date(title, date_regex)
    rest = title if not m else title[: m.start()] + " " + title[m.end():]
    rest = re.sub(rf"^\s*(town of\s+)?{re.escape(town_name)}\s+", "", rest.strip(), flags=re.I)
    rest = re.sub(r"\s*[-–—|:/,]\s*$", "", rest).strip()
    rest = re.sub(r"\s*[/|]\s*", " ", rest)
    return TitleInfo(board_raw=re.sub(r"\s+", " ", rest).strip(" ,-"), meeting_date=d)


def fmt_ts(ms: int) -> str:
    s = ms // 1000
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}"


def json3_to_transcript(data: dict, *, stamp_every_s: int = 30, strip_fillers: bool = True) -> str:
    """Render caption events as lines of `[h:mm:ss] text`.

    A new line starts at each speaker change (">>" in auto-captions) and, otherwise, at the first
    sentence end after `stamp_every_s` seconds (or after 2x that, whatever the punctuation).
    """
    lines: list[str] = []
    buf: list[str] = []
    line_start: int | None = None

    def flush():
        nonlocal buf, line_start
        text = re.sub(r"\s+", " ", "".join(buf)).strip()
        if strip_fillers:
            text = FILLER_RE.sub("", text)
            text = re.sub(r"\s+([,.?!])", r"\1", text)
            text = re.sub(r"\s+", " ", text).strip()
        if text and line_start is not None:
            lines.append(f"[{fmt_ts(line_start)}] {text}")
        buf, line_start = [], None

    for ev in data.get("events", []):
        segs = ev.get("segs")
        if not segs:
            continue
        t0 = int(ev.get("tStartMs", 0))
        for seg in segs:
            txt = seg.get("utf8", "")
            if not txt or txt == "\n":
                if txt == "\n":
                    buf.append(" ")
                continue
            ts = t0 + int(seg.get("tOffsetMs", 0))
            speaker = seg.get("isSpeakerChange") or txt.lstrip().startswith(">>")
            if speaker and buf:
                flush()
            elif line_start is not None and buf:
                elapsed = (ts - line_start) / 1000
                tail = "".join(buf).rstrip()
                if (elapsed >= stamp_every_s and tail.endswith((".", "?", "!"))) or elapsed >= 2 * stamp_every_s:
                    flush()
            if line_start is None:
                line_start = ts
            buf.append(txt.replace(">>", "").replace("\n", " ") if speaker else txt.replace("\n", " "))
    flush()
    return "\n".join(lines)


def watch_url(video_id: str, seconds: int | None = None) -> str:
    url = f"https://www.youtube.com/watch?v={video_id}"
    return f"{url}&t={seconds}s" if seconds else url
