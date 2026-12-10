"""Public Google Drive folders of meeting packets and minutes (used by the N/S school district).

Layout (per committee):
  root/                                 e.g. "Southborough School Committee Meeting Packets & Minutes"
    A. 2026-2027 ... Minutes & Meeting Packets/     school-year folders, newest first
      2026-2027 SSC Meeting Minutes/                minutes PDFs, date in the file name
      SSC 2026_12_09/                               one folder per meeting, date in the name
      SSC Special Open Meeting 2026_11_23 - Meeting Cancelled/
      SSC Capital Planning Subcommittee 2026_11_16 - No Quorum/

Folders are listed through Drive's public embed view (drive.google.com/embeddedfolderview), which is
meant for embedding public folders in web pages; files download through the public download link.
No Google account or API key is needed.
"""
from __future__ import annotations

import html
import logging
import re
from dataclasses import dataclass
from datetime import date, timedelta

from bs4 import BeautifulSoup

from .. import db
from ..boards import board_from_rules, clean_board_name, resolve_board, slugify
from ..config import Source
from ..http import FetchError
from ..runctx import RunContext
from ..textutil import extract_pdf, is_pdf, page_image_dir, sha256, write_raw
from ..transcripts import find_date

log = logging.getLogger(__name__)

EMBED = "https://drive.google.com/embeddedfolderview?id={id}"
DOWNLOAD = "https://drive.google.com/uc?export=download&id={id}"
DOC_EXPORT = "https://docs.google.com/document/d/{id}/export?format=txt"
TOO_LARGE_RE = re.compile(r"too large: (\d+) bytes")


@dataclass
class Entry:
    id: str
    title: str
    url: str
    modified: str
    is_folder: bool
    is_gdoc: bool


def parse_embedded_folder(page: str) -> list[Entry]:
    soup = BeautifulSoup(page, "lxml")
    out = []
    for div in soup.select("div.flip-entry"):
        a = div.find("a", href=True)
        title_el = div.select_one(".flip-entry-title")
        if not a or not title_el:
            continue
        href = a["href"]
        m = re.search(r"/(?:folders|file/d|document/d|spreadsheets/d|presentation/d)/([\w-]+)", href)
        fid = m.group(1) if m else div.get("id", "").removeprefix("entry-")
        mod = div.select_one(".flip-entry-last-modified")
        out.append(Entry(id=fid, title=html.unescape(title_el.get_text(strip=True)), url=href,
                         modified=mod.get_text(strip=True) if mod else "",
                         is_folder="/folders/" in href, is_gdoc="docs.google.com/document" in href))
    return out


def classify_file(title: str) -> str:
    t = title.lower()
    if "minutes" in t:
        return "minutes"
    if "linked agenda" in t or "packet" in t:
        return "packet"          # the district's "Linked Agenda" PDF bundles every attachment
    if "agenda" in t:
        return "agenda"
    return "packet"


def meeting_flags(title: str) -> tuple[str, list[str]]:
    t = title.lower()
    flags = []
    if "no quorum" in t:
        flags.append("no-quorum")
    if "special" in t:
        flags.append("special")
    if "joint" in t:
        flags.append("joint")
    return ("canceled" if "cancel" in t else "held"), flags


class DriveMeetingFoldersAdapter:
    type = "drive_meeting_folders"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        lookback = int(o.get("lookback_days", 90))     # minutes are posted weeks later
        lookahead = int(o.get("lookahead_days", 21))
        if ctx.explicit_window:      # a custom run: exactly the chosen dates
            since, until = ctx.since, ctx.until
        else:
            since = min(ctx.since, ctx.today - timedelta(days=lookback))
            until = max(ctx.until, ctx.today + timedelta(days=lookahead))
        max_bytes = int(o.get("max_pdf_mb", 60)) * 1024 * 1024
        prefixes = o.get("title_prefixes", {})          # e.g. {"SSC": "Southborough School Committee"}
        rules = o.get("board_rules") or []

        root = self._list(ctx, o["root_folder"], o.get("resource_key"))
        years = [e for e in root if e.is_folder and re.search(r"\b20\d{2}-20\d{2}\b", e.title)]
        years.sort(key=lambda e: e.title)                # "A. 2026-2027", "B. 2025-2026", ...
        if ctx.explicit_window:
            # School-year folders (July to June) that overlap the chosen dates, however far back.
            def overlaps(e) -> bool:
                y1, y2 = map(int, re.search(r"\b(20\d{2})-(20\d{2})\b", e.title).groups())
                return date(y1, 7, 1) <= until and since <= date(y2, 6, 30)
            years = [e for e in years if overlaps(e)]
        else:
            years = years[: int(o.get("year_folders", 2))]
        for n, year in enumerate(years):
            if ctx.should_stop():
                break
            ctx.step(f"School-year folder {n + 1} of {len(years)}: {year.title}")
            try:
                entries = self._list(ctx, year.id)
            except FetchError as err:
                ctx.error(source.id, f"{year.title}: {err}")
                continue
            for e in entries:
                if not e.is_folder:
                    continue
                if "minutes" in e.title.lower():
                    try:
                        self._minutes_folder(ctx, source, e, since, until, prefixes, rules, max_bytes)
                    except FetchError as err:
                        ctx.error(source.id, f"{e.title}: {err}", e.url)
                    continue
                d, _ = find_date(e.title)
                if d is None or not (since <= d <= until):
                    continue
                try:
                    self._meeting_folder(ctx, source, e, d, prefixes, rules, max_bytes)
                    ctx.conn.commit()
                except FetchError as err:
                    ctx.conn.rollback()
                    ctx.error(source.id, str(err), e.url)

    # ------------------------------------------------------------------

    def _list(self, ctx, folder_id: str, resource_key: str | None = None) -> list[Entry]:
        url = EMBED.format(id=folder_id) + (f"&resourcekey={resource_key}" if resource_key else "")
        return parse_embedded_folder(ctx.http.get(url).text)

    def _board(self, ctx, title: str, prefixes: dict, rules: list) -> tuple[int, str, str]:
        boards = db.board_index(ctx.conn, ctx.town.slug)
        bid = board_from_rules(rules, title, boards)
        if bid is None:
            name = title
            for short, full in prefixes.items():
                name = re.sub(rf"^{re.escape(short)}\b", full, name)
            _, m = find_date(name)
            if m:
                name = name[: m.start()] + name[m.end():]
            name = re.sub(r"\.(pdf|docx?)$|\(\d+\)|\bapproved\b|\bminutes\b", " ", name, flags=re.I)
            name = re.sub(r"\s*-\s*(no quorum|meeting cancell?ed).*$", "", name, flags=re.I)
            name = re.sub(r"\b(special open|open|joint)\b", " ", name, flags=re.I)
            name = clean_board_name(re.sub(r"\s+", " ", name)).strip(" -_")
            bid = resolve_board(boards, name) or db.ensure_board(ctx.conn, ctx.town.slug, slugify(name), name)
        b = ctx.conn.execute("SELECT slug, name FROM boards WHERE id=%s", (bid,)).fetchone()
        return bid, b["slug"], b["name"]

    def _meeting_folder(self, ctx, source, folder: Entry, d, prefixes, rules, max_bytes) -> None:
        board_id, board_slug, board_name = self._board(ctx, folder.title, prefixes, rules)
        status, flags = meeting_flags(folder.title)
        if status == "held" and d > ctx.today:
            status = "scheduled"
        mid = db.upsert_meeting(ctx.conn, ctx.town.slug, board_id, d, title=folder.title, status=status,
                                flags=flags, video_urls=[], source_refs={"drive_folder": folder.id})
        if status == "canceled":
            ctx.counts["drive:canceled"] += 1
            return
        for f in self._list(ctx, folder.id):
            if f.is_folder:
                continue
            kind = classify_file(f.title)
            self._file(ctx, source, f, kind, mid, d, board_slug, board_name, max_bytes)

    def _minutes_folder(self, ctx, source, folder: Entry, since, until, prefixes, rules, max_bytes) -> None:
        for f in self._list(ctx, folder.id):
            d, _ = find_date(f.title)
            if f.is_folder or d is None or not (since <= d <= until):
                continue
            key = f"drive:{f.id}"
            prev = ctx.conn.execute("SELECT meta FROM documents WHERE town_slug=%s AND external_key=%s",
                                    (ctx.town.slug, key)).fetchone()
            if prev and (prev["meta"] or {}).get("modified") == f.modified:
                ctx.counts["minutes:unchanged"] += 1
                continue
            try:
                board_id, board_slug, board_name = self._board(ctx, f.title, prefixes, rules)
                mid = db.upsert_meeting(ctx.conn, ctx.town.slug, board_id, d, title=None, status="held",
                                        flags=[], video_urls=[], source_refs={})
                self._file(ctx, source, f, "minutes", mid, d, board_slug, board_name, max_bytes)
                ctx.conn.commit()
            except FetchError as err:
                ctx.conn.rollback()
                ctx.error(source.id, str(err), f.url)

    def _file(self, ctx, source, f: Entry, kind, meeting_id, d, board_slug, board_name, max_bytes) -> None:
        key = f"drive:{f.id}"
        prev = ctx.conn.execute("SELECT meta FROM documents WHERE town_slug=%s AND external_key=%s",
                                (ctx.town.slug, key)).fetchone()
        if prev and (prev["meta"] or {}).get("modified") == f.modified:
            ctx.counts[f"{kind}:unchanged"] += 1
            return
        limit_mb = max_bytes // (1024 * 1024)
        big = db.get_state(ctx.conn, ctx.town.slug, source.id, f"too_large:{key}")
        if big and big.get("limit_mb", 0) >= limit_mb:
            ctx.counts[f"{kind}:too_large"] += 1      # noted on an earlier run; not asked for again
            return
        text_meta: dict = {}
        try:
            if f.is_gdoc:
                fetched = ctx.http.get(DOC_EXPORT.format(id=f.id), max_bytes=max_bytes)
            else:
                fetched = ctx.http.get(DOWNLOAD.format(id=f.id), max_bytes=max_bytes)
        except FetchError as e:
            if "too large" not in str(e):
                raise
            m = TOO_LARGE_RE.search(str(e))
            size = int(m.group(1)) if m else None
            db.set_state(ctx.conn, ctx.town.slug, source.id, f"too_large:{key}", {
                "url": f.url, "title": f.title, "kind": kind, "bytes": size, "limit_mb": limit_mb,
                "meeting_date": d.isoformat(), "first_seen": ctx.today.isoformat()})
            ctx.counts[f"{kind}:too_large"] += 1
            what = f"{size / 1024 / 1024:,.0f} MB" if size else "larger than the limit"
            ctx.notice(source.id, f"Skipped {f.title}: the file is {what}, over the {limit_mb} MB limit (max_pdf_mb). "
                                  f"It won't be downloaded again unless the limit is raised.", f.url)
            return
        if f.is_gdoc:
            body = fetched.text
        else:
            if not is_pdf(fetched.content_type, fetched.content):
                # Large files get an HTML "can't scan for viruses" page instead of the file.
                raise FetchError(f"{f.title}: Drive returned {fetched.content_type or 'HTML'} instead of a PDF (file too large for direct download?)")
            pdf = extract_pdf(fetched.content, image_dir=page_image_dir(ctx.data_dir, ctx.town.slug, sha256(fetched.content)),
                              high_value=bool(source.options.get("high_value")))
            body, text_meta = pdf.text, pdf.meta(ctx.data_dir)
        title = f"{board_name} {d:%-m/%-d/%Y} — {f.title}"
        path = write_raw(ctx.data_dir, ctx.town.slug, f"agendas/{d.isoformat()}_{board_slug}_drive-{f.id[:10]}_{kind}.txt",
                         body, {"title": title, "board": board_name, "meeting_date": d, "kind": kind, "source_url": f.url})
        _, status = db.upsert_document(
            ctx.conn, ctx.town.slug, source_id=source.id, kind=kind, external_key=key, url=f.url,
            content_hash=sha256(fetched.content), body=body, title=title, meeting_id=meeting_id,
            content_type=fetched.content_type, bytes_=len(fetched.content), text_path=path,
            meta={"modified": f.modified, "drive_title": f.title, **text_meta},
        )
        ctx.item(source_id=source.id, kind=kind, status=status, title=title, url=f.url, meeting_date=d,
                 board=board_name, path=path, chars=len(body))
