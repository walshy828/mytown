"""Who serves on every board and committee, from the Town Clerk's "Board and Committee Members" PDF.

The list (https://www.southboroughma.gov/DocumentCenter/View/2387) has one table per board: last name, first name,
position (Chair...), title, term end and email, with "Vacant" rows for open seats. Boards whose members are elected
carry "- Elected" in the heading. The PDF is parsed from `pdftotext -layout` output, because the plain text layer
scrambles the columns. A new snapshot is stored only when the PDF changes (`roster_snapshots` / `roster_entries`,
migration 0025). A parse that finds no members is an error and leaves the earlier snapshot in place.

If the clerk files the next list under a new Document Center ID, the catalog (`doc_catalog`, filled by the
civicplus_documents source) has it: the newest live PDF whose title matches `find_title` is fetched in place of `url`.
A list whose "As of" date is older than the newest stored snapshot is skipped.

Options:
  url          the PDF (used when the catalog has no match)
  find_title   SQL ILIKE pattern for the catalog title (default "%Board and Committee Members%")
"""
from __future__ import annotations

import re
import subprocess
from dataclasses import dataclass
from datetime import date, datetime

from .. import db
from ..boards import resolve_board
from ..config import Source
from ..runctx import RunContext
from ..textutil import is_pdf, sha256, write_raw

_ASOF_RE = re.compile(r"As of:\s*([A-Za-z]+ \d{1,2}, \d{4})")
_HEADER_RE = re.compile(r"^\s*Last Name\s+First Name\b")
_TERM_RE = re.compile(r"(?<!\S)(\d{1,2}/\d{1,2}/\d{4}|Indefinite)(?!\S)")
_EMAIL_RE = re.compile(r"(?<!\S)([\w.+'-]+@[\w.-]+\.\w+)(?!\S)")
_NOISE = ("Town of Southborough", "Board and Committee Members", "As of:", "Contact the Town Clerk", "Page ", "--- page")


@dataclass
class Entry:
    board_name: str
    elected: bool
    position: int
    last_name: str | None
    first_name: str | None
    role: str | None
    title: str | None
    term_end: date | None
    indefinite: bool
    email: str | None
    vacant: bool


def _clean(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("\xa0", " ")).strip()


def _columns(header: str) -> list[tuple[int, str]]:
    cols = [(header.index(label), key) for label, key in
            (("Last Name", "last"), ("First Name", "first"), ("Position", "role"), ("Title", "title")) if label in header]
    return sorted(cols)


def _split_row(line: str, cols: list[tuple[int, str]]) -> dict[str, str]:
    """Assign each run of text (words separated by single spaces) to the column it starts under."""
    out: dict[str, str] = {}
    for m in re.finditer(r"\S+(?: \S+)*", line):
        key = cols[0][1]
        for start, k in cols:
            if m.start() + 2 >= start:
                key = k
        out[key] = f"{out[key]} {m.group()}" if key in out else m.group()
    return out


def parse_roster(text: str) -> tuple[date | None, list[Entry]]:
    as_of = None
    m = _ASOF_RE.search(text)
    if m:
        as_of = datetime.strptime(m.group(1), "%B %d, %Y").date()
    entries: list[Entry] = []
    board: str | None = None
    elected = False
    cols: list[tuple[int, str]] = []
    prev = ""
    pos = 0
    for raw in text.splitlines():
        line = raw.rstrip()
        s = line.strip()
        if not s or s.startswith(_NOISE):
            continue
        if _HEADER_RE.match(line):
            name = _clean(prev)
            elected = bool(re.search(r"\s-\s*Elected$", name, re.I))
            board = re.sub(r"\s-\s*Elected$", "", name, flags=re.I).strip()
            cols = _columns(line)
            prev = ""
            continue
        if board is None or not cols:
            prev = s
            continue
        # A board heading is followed by its header row; hold the line until we know which it is.
        em = _EMAIL_RE.search(line)
        tm = _TERM_RE.search(line)
        left = line
        for hit in (em, tm):
            if hit:
                left = left.replace(hit.group(1), " " * len(hit.group(1)), 1)
        parts = _split_row(left.rstrip(), cols)
        if not (em or tm or parts.get("first")) and not parts.get("last", "").lower().startswith("vacant"):
            prev = s            # the next board's heading
            continue
        last = _clean(parts.get("last", "")) or None
        vacant = bool(last and last.lower() == "vacant")
        term, indef = None, False
        if tm:
            if tm.group(1) == "Indefinite":
                indef = True
            else:
                term = datetime.strptime(tm.group(1), "%m/%d/%Y").date()
        entries.append(Entry(board, elected, pos, None if vacant else last,
                             _clean(parts.get("first", "")) or None, _clean(parts.get("role", "")) or None,
                             _clean(parts.get("title", "")) or None, term, indef,
                             em.group(1).lower() if em else None, vacant))
        pos += 1
        prev = ""
    return as_of, entries


def newest_listed_url(conn, town_slug: str, pattern: str) -> str | None:
    """URL of the newest live PDF in the Document Center catalog whose title matches, or None."""
    row = conn.execute(
        """SELECT url FROM doc_catalog
            WHERE town_slug=%s AND source='documentcenter' AND status='live' AND title ILIKE %s
              AND COALESCE(file_ext, 'pdf') = 'pdf'
            ORDER BY modified_on DESC NULLS LAST, item_id DESC LIMIT 1""", (town_slug, pattern)).fetchone()
    return row["url"] if row else None


class RosterPdfAdapter:
    type = "roster_pdf"

    def collect(self, ctx: RunContext, source: Source) -> None:
        url = source.options["url"]
        try:
            found = newest_listed_url(ctx.conn, ctx.town.slug,
                                      source.options.get("find_title", "%Board and Committee Members%"))
        except Exception:       # catalog table missing or not yet filled: fall back to the configured URL
            ctx.conn.rollback()
            found = None
        if found and found != url:
            url = found
        f = ctx.http.get(url, max_bytes=int(source.options.get("max_pdf_mb", 10)) * 1024 * 1024)
        if not is_pdf(f.content_type, f.content):
            ctx.error(source.id, f"expected a PDF, got {f.content_type!r}", url)
            return
        h = sha256(f.content)
        if db.get_state(ctx.conn, ctx.town.slug, source.id, "last_hash") == h:
            ctx.item(source_id=source.id, kind="roster", status="unchanged", title=source.id, url=url)
            return
        try:
            body = subprocess.run(["pdftotext", "-layout", "-", "-"], input=f.content, capture_output=True,
                                  check=True, timeout=120).stdout.decode("utf-8", "replace")
        except (OSError, subprocess.SubprocessError) as e:
            ctx.error(source.id, f"pdftotext failed: {e}", url)
            return
        as_of, entries = parse_roster(body)
        if not any(not e.vacant for e in entries):
            # Never replace a good roster because the layout changed.
            ctx.error(source.id, "no members found in the Board and Committee Members list; kept the earlier roster", url)
            return
        newest = ctx.conn.execute("SELECT max(as_of) AS d FROM roster_snapshots WHERE town_slug=%s",
                                  (ctx.town.slug,)).fetchone()["d"]
        if as_of and newest and as_of < newest:
            ctx.item(source_id=source.id, kind="roster", status="unchanged", title=f"older list (as of {as_of}) skipped", url=url)
            return
        stamp = (as_of or ctx.today).isoformat()
        title = f"Board and Committee Members (as of {stamp})"
        path = write_raw(ctx.data_dir, ctx.town.slug, f"watch/{source.id}/{stamp}_{h[:8]}.txt", body,
                         {"title": title, "source_url": url, "as_of": as_of})
        doc_id, status = db.upsert_document(
            ctx.conn, ctx.town.slug, source_id=source.id, kind="roster", external_key=f"watch:{source.id}:{h[:16]}",
            url=url, content_hash=h, body=body, title=title, content_type=f.content_type,
            bytes_=len(f.content), text_path=path, meta={"as_of": as_of.isoformat() if as_of else None})
        vacant = sum(e.vacant for e in entries)
        snap = ctx.conn.execute(
            "INSERT INTO roster_snapshots (town_slug, document_id, as_of, total_seats, total_vacant) VALUES (%s,%s,%s,%s,%s) RETURNING id",
            (ctx.town.slug, doc_id, as_of, len(entries), vacant)).fetchone()["id"]
        boards = db.board_index(ctx.conn, ctx.town.slug)
        for e in entries:
            ctx.conn.execute(
                """INSERT INTO roster_entries (snapshot_id, board_name, board_id, elected, position, last_name, first_name,
                                               role, title, term_end, indefinite, email, vacant)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (snap, e.board_name, resolve_board(boards, e.board_name), e.elected, e.position, e.last_name,
                 e.first_name, e.role, e.title, e.term_end, e.indefinite, e.email, e.vacant))
        db.set_state(ctx.conn, ctx.town.slug, source.id, "last_hash", h)
        ctx.conn.commit()
        ctx.counts["roster:seats"] = len(entries)
        ctx.counts["roster:vacant"] = vacant
        ctx.item(source_id=source.id, kind="roster", status=status, title=f"{title}: {len(entries) - vacant} members, {vacant} vacant",
                 url=url, path=path, chars=len(body))
