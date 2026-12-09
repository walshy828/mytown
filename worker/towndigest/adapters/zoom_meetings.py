"""Town "Virtual Meetings" page: the Zoom link, webinar ID and passcode for upcoming board meetings.

Page: https://www.southboroughma.gov/674/Virtual-Meetings, one table with the columns
Date and Time | Board/Committee | Zoom Link | Webinar ID | Passcode. The Zoom link is an image link, so the
parser reads the `href`, not the text.

Each row is matched to a meeting by board and date (the board through the alias index, like the Agenda Center
adapter) and stored in `meetings.source_refs.zoom` = {url, webinar_id, passcode, time}. A meeting the Agenda Center
has not listed yet is created as `scheduled`, so the details are there as soon as the town posts them. Rows are
only ever added or refreshed: a row the town removes after the meeting leaves its stored details alone.

Options:
  url      the page to read
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import date, datetime

from bs4 import BeautifulSoup
from psycopg.types.json import Jsonb

from .. import db
from ..boards import resolve_board, slugify
from ..config import Source
from ..runctx import RunContext

log = logging.getLogger(__name__)

ZOOM_HOST_RE = re.compile(r"^https://[\w.-]*zoom\.(us|com)/", re.I)
WHEN_RE = re.compile(r"([A-Z][a-z]+)\.? (\d{1,2}), (\d{4})(?:\s+(\d{1,2}):(\d{2})\s*([AP]M))?", re.I)


@dataclass
class ZoomRow:
    meeting_date: date
    time: str | None               # "7:00 PM", as posted
    board: str
    url: str | None
    webinar_id: str | None
    passcode: str | None

    def ref(self) -> dict:
        return {k: v for k, v in {"url": self.url, "webinar_id": self.webinar_id,
                                  "passcode": self.passcode, "time": self.time}.items() if v}


def _clean(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("\xa0", " ")).strip()


def parse_when(text: str) -> tuple[date, str | None] | None:
    m = WHEN_RE.search(_clean(text))
    if not m:
        return None
    try:
        d = datetime.strptime(f"{m.group(1)[:3]} {m.group(2)} {m.group(3)}", "%b %d %Y").date()
    except ValueError:
        return None
    return d, (f"{m.group(4)}:{m.group(5)} {m.group(6).upper()}" if m.group(4) else None)


def parse_page(html: str) -> list[ZoomRow]:
    """Rows of the meetings table. Columns are found by header text, so a reordered table still parses."""
    soup = BeautifulSoup(html, "lxml")
    rows: list[ZoomRow] = []
    for table in soup.find_all("table"):
        heads = [_clean(th.get_text(" ")).lower() for th in table.find_all("th")]
        if not any("board" in h for h in heads) or not any("date" in h for h in heads):
            continue

        def col(*names: str) -> int | None:
            return next((i for i, h in enumerate(heads) if any(n in h for n in names)), None)

        c_when, c_board, c_link = col("date"), col("board", "committee"), col("zoom", "link")
        c_id, c_pass = col("webinar", "meeting id", "id"), col("passcode", "password")
        for tr in table.find_all("tr"):
            tds = tr.find_all("td")
            if len(tds) < 2 or c_when is None or c_board is None or max(c_when, c_board) >= len(tds):
                continue
            when = parse_when(tds[c_when].get_text(" "))
            board = _clean(tds[c_board].get_text(" "))
            if not when or not board:
                continue
            url = None
            if c_link is not None and c_link < len(tds):
                a = next((a for a in tds[c_link].find_all("a", href=True) if ZOOM_HOST_RE.match(a["href"].strip())), None)
                url = a["href"].strip() if a else None

            def cell(i: int | None) -> str | None:
                return (_clean(tds[i].get_text(" ")) or None) if i is not None and i < len(tds) else None

            rows.append(ZoomRow(when[0], when[1], board, url, cell(c_id), cell(c_pass)))
    return rows


class ZoomMeetingsAdapter:
    type = "zoom_meetings"

    def collect(self, ctx: RunContext, source: Source) -> None:
        url = source.options["url"]
        f = ctx.http.get(url, max_bytes=10 * 1024 * 1024)
        rows = parse_page(f.text)
        if not rows:
            # A page with no table is normal between meetings; a changed layout is not. Say so, once per run.
            ctx.item(source_id=source.id, kind="zoom", status="unchanged", title="no Zoom rows on page", url=url)
            return
        boards = db.board_index(ctx.conn, ctx.town.slug)
        for r in rows:
            if not r.url and not r.webinar_id:
                continue
            board_id = resolve_board(boards, r.board)
            if board_id is None:
                name = r.board
                board_id = db.ensure_board(ctx.conn, ctx.town.slug, slugify(name), name)
                boards[slugify(name)] = board_id
            ref = r.ref()
            existing = ctx.conn.execute(
                "SELECT id, source_refs->'zoom' AS zoom FROM meetings WHERE town_slug=%s AND board_id=%s AND meeting_date=%s",
                (ctx.town.slug, board_id, r.meeting_date),
            ).fetchone()
            if existing and existing["zoom"] == ref:
                ctx.item(source_id=source.id, kind="zoom", status="unchanged", title=r.board, url=r.url or url,
                         meeting_date=r.meeting_date, board=r.board)
                continue
            if existing:   # never touch status: the Agenda Center owns canceled / held
                ctx.conn.execute("UPDATE meetings SET source_refs = source_refs || %s, updated_at = now() WHERE id=%s",
                                 (Jsonb({"zoom": ref}), existing["id"]))
            else:
                db.upsert_meeting(ctx.conn, ctx.town.slug, board_id, r.meeting_date, title=None, status="scheduled",
                                  flags=[], video_urls=[], source_refs={"zoom": ref})
            ctx.item(source_id=source.id, kind="zoom", status="changed" if existing else "new", title=r.board,
                     url=r.url or url, meeting_date=r.meeting_date, board=r.board)
