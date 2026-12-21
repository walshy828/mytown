"""CivicPlus Agenda Center (common on Massachusetts town sites).

Index:   <base>/AgendaCenter  — every board's rows: date, agenda link, minutes link, media link.
Agenda:  /AgendaCenter/ViewFile/Agenda/_MMDDYYYY-<id>[?html=true]
         ?html=true is usually a wrapper of DocumentCenter links labeled
         "Agenda" / "Packet" / "Revised Agenda" / "Revised Packet"; without it you get the PDF.
Minutes: /AgendaCenter/ViewFile/Minutes/_MMDDYYYY-<id>  (posted weeks later; re-checked)

Parsing keys on these link patterns, not on page layout, so markup changes don't break it.

A file over `max_pdf_mb` is noted once (a run notice, and source_state `too_large:<key>`) and not asked for again
until the limit is raised, so one huge scan doesn't fail every run.
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from datetime import date, timedelta
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .. import db
from ..boards import board_from_title_rules, clean_board_name, resolve_board, slugify
from ..config import Source
from ..http import FetchError
from ..notices import NOTICE_KIND
from ..runctx import RunContext
from ..textutil import extract_pdf, is_pdf, page_image_dir, sha256, write_raw

log = logging.getLogger(__name__)

AGENDA_RE = re.compile(r"/AgendaCenter/ViewFile/Agenda/_(\d{2})(\d{2})(\d{4})-(\d+)", re.I)
MINUTES_RE = re.compile(r"/AgendaCenter/ViewFile/Minutes/_(\d{8}-\d+)", re.I)
TOO_LARGE_RE = re.compile(r"too large: (\d+) bytes")
DOCCENTER_RE = re.compile(r"/DocumentCenter/View/(\d+)", re.I)
VIDEO_RE = re.compile(r"(youtu\.be/|youtube\.com/(watch|live)|vimeo\.com/)", re.I)
CANCELED_RE = re.compile(r"\bcancel+ed\b", re.I)
REVISED_RE = re.compile(r"\b(revised|amended|updated)\b", re.I)
JOINT_RE = re.compile(r"\bjoint\b", re.I)


@dataclass
class AgendaRow:
    agenda_id: str                 # "12022026-1234"
    meeting_date: date
    category: str                  # board heading on the index page
    title: str
    agenda_url: str
    minutes_url: str | None = None
    media_urls: list[str] = field(default_factory=list)
    canceled: bool = False
    flags: list[str] = field(default_factory=list)


@dataclass
class AgendaDoc:
    kind: str                      # agenda | packet
    label: str                     # link text as shown
    url: str
    revised: bool


def _text(el) -> str:
    return re.sub(r"\s+", " ", el.get_text(" ", strip=True)).strip() if el else ""


def _category_for(a) -> str:
    h = a.find_previous(["h2", "h3"])
    while h is not None:
        t = _text(h)
        # skip date headings inside rows ("Dec 2, 2026 — Posted ...")
        if t and not re.match(r"^[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}", t):
            return re.sub(r"\b(RSS|Notify Me)\b", "", t).strip(" ▼▲-")
        h = h.find_previous(["h2", "h3"])
    return "Unknown"


def parse_index(html: str, base_url: str) -> list[AgendaRow]:
    soup = BeautifulSoup(html, "lxml")
    rows: dict[str, AgendaRow] = {}
    for a in soup.find_all("a", href=AGENDA_RE):
        m = AGENDA_RE.search(a["href"])
        mm, dd, yyyy, n = m.groups()
        agenda_id = f"{mm}{dd}{yyyy}-{n}"
        try:
            mdate = date(int(yyyy), int(mm), int(dd))
        except ValueError:
            continue
        container = a.find_parent("tr") or a.find_parent(["li", "div"]) or a.parent
        title = _text(a) or a.get("aria-label") or ""
        row = rows.get(agenda_id)
        if row is None:
            row = AgendaRow(
                agenda_id=agenda_id, meeting_date=mdate, category=_category_for(a), title=title,
                agenda_url=urljoin(base_url, f"/AgendaCenter/ViewFile/Agenda/_{agenda_id}"),
            )
            rows[agenda_id] = row
        elif len(title) > len(row.title) and not title.lower().startswith(("pdf", "html", "download")):
            row.title = title
        row_text = _text(container)
        for link in container.find_all("a", href=True):
            href = link["href"]
            if MINUTES_RE.search(href) and not row.minutes_url:
                row.minutes_url = urljoin(base_url, MINUTES_RE.search(href).group(0))
            elif VIDEO_RE.search(href) and href not in row.media_urls:
                row.media_urls.append(href)
        row.canceled = row.canceled or bool(CANCELED_RE.search(row.title) or CANCELED_RE.search(row_text))
        for flag, rx in (("revised", REVISED_RE), ("joint", JOINT_RE)):
            if rx.search(row.title) and flag not in row.flags:
                row.flags.append(flag)
    return sorted(rows.values(), key=lambda r: (r.meeting_date, r.agenda_id))


def parse_agenda_wrapper(html: str, base_url: str, prefer_revised: bool = True) -> list[AgendaDoc]:
    """Return the documents linked from an agenda's ?html=true page (Revised versions win)."""
    soup = BeautifulSoup(html, "lxml")
    found: list[AgendaDoc] = []
    for a in soup.find_all("a", href=DOCCENTER_RE):
        label = _text(a) or a.get("title") or ""
        low = label.lower()
        kind = "packet" if "packet" in low else "agenda" if "agenda" in low else None
        if kind is None:
            continue
        doc_id = DOCCENTER_RE.search(a["href"]).group(1)
        url = urljoin(base_url, f"/DocumentCenter/View/{doc_id}")
        if any(d.url == url for d in found):
            continue
        found.append(AgendaDoc(kind=kind, label=label, url=url, revised=bool(REVISED_RE.search(label))))
    if not prefer_revised:
        return found
    chosen: dict[str, AgendaDoc] = {}
    for d in found:  # later links win among equals (a second "Revised Packet" is newer)
        cur = chosen.get(d.kind)
        if cur is None or d.revised or not cur.revised:
            chosen[d.kind] = d
    return [chosen[k] for k in ("agenda", "packet") if k in chosen]


def html_body_text(html: str) -> str:
    soup = BeautifulSoup(html, "lxml")
    for t in soup(["script", "style", "nav", "header", "footer"]):
        t.decompose()
    main = soup.find(id=re.compile("content|main", re.I)) or soup.body or soup
    lines = [ln.strip() for ln in main.get_text("\n").splitlines()]
    return "\n".join(ln for ln in lines if ln)


class AgendaCenterAdapter:
    type = "civicplus_agendacenter"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        base = o["base_url"].rstrip("/")
        max_bytes = int(o.get("max_pdf_mb", 60)) * 1024 * 1024
        fetch_packets = bool(o.get("fetch_packets", True))
        prefer_revised = bool(o.get("prefer_revised", True))
        minutes_since = ctx.today - timedelta(days=int(o.get("minutes_recheck_days", 90)))

        index = ctx.http.get(f"{base}/AgendaCenter")
        rows = parse_index(index.text, base)
        ctx.counts["agendacenter:rows_on_index"] = len(rows)
        if not rows:
            ctx.error(source.id, "Agenda Center index had no agenda links (page layout or block page?)", f"{base}/AgendaCenter")
            return

        boards = db.board_index(ctx.conn, ctx.town.slug)
        due = []
        for row in rows:
            in_window = ctx.since <= row.meeting_date <= ctx.until
            if ctx.explicit_window:   # a custom run: minutes only for meetings in the chosen dates
                minutes_due = bool(row.minutes_url) and in_window and row.meeting_date <= ctx.today
            else:
                minutes_due = bool(row.minutes_url) and minutes_since <= row.meeting_date <= ctx.today
            if in_window or minutes_due:
                due.append((row, in_window, minutes_due))
        ctx.counts["agendacenter:meetings_checked"] = len(due)
        for n, (row, in_window, minutes_due) in enumerate(due):
            if ctx.should_stop():
                ctx.counts["agendacenter:stopped_early"] = len(due) - n
                break
            ctx.step(f"Meeting {n + 1} of {len(due)}: {row.category} {row.meeting_date:%b %-d, %Y}")
            try:
                self._row(ctx, source, base, row, boards, in_window, minutes_due, fetch_packets,
                          prefer_revised, max_bytes)
                ctx.conn.commit()
            except FetchError as e:
                ctx.conn.rollback()
                ctx.error(source.id, str(e), row.agenda_url)
            except Exception as e:  # noqa: BLE001 - one bad row must not stop the run
                ctx.conn.rollback()
                log.exception("agenda row %s", row.agenda_id)
                ctx.error(source.id, f"{type(e).__name__}: {e}", row.agenda_url)

    # ------------------------------------------------------------------

    def _row(self, ctx, source, base, row: AgendaRow, boards, in_window, minutes_due,
             fetch_packets, prefer_revised, max_bytes) -> None:
        board_id = (board_from_title_rules(source.options.get("title_board_rules"), row.category, row.title, boards)
                    or resolve_board(boards, row.category) or resolve_board(boards, row.title))
        if board_id is None:
            name = clean_board_name(row.category) or row.category
            board_id = db.ensure_board(ctx.conn, ctx.town.slug, slugify(name), name, category=row.category)
            boards[slugify(name)] = board_id
        board_slug = ctx.conn.execute("SELECT slug, name FROM boards WHERE id=%s", (board_id,)).fetchone()

        status = "canceled" if row.canceled else ("held" if row.meeting_date < ctx.today else "scheduled")
        meeting_id = db.upsert_meeting(
            ctx.conn, ctx.town.slug, board_id, row.meeting_date, title=row.title, status=status,
            flags=row.flags, video_urls=row.media_urls, source_refs={"agendacenter_id": row.agenda_id},
        )
        if row.canceled:
            ctx.counts["agendacenter:canceled"] += 1
            return

        prefix = f"agendas/{row.meeting_date.isoformat()}_{board_slug['slug']}_{row.agenda_id}"
        common = dict(board=board_slug["name"], meeting_date=row.meeting_date)

        if in_window:
            for kind, url, label, revised in self._agenda_docs(ctx, base, row, prefer_revised, fetch_packets):
                key = f"agendacenter:{row.agenda_id}:{kind}"
                prev = ctx.conn.execute(
                    "SELECT url FROM documents WHERE town_slug=%s AND external_key=%s", (ctx.town.slug, key)
                ).fetchone()
                if prev and prev["url"] == url and kind == "packet":
                    ctx.counts["packet:unchanged"] += 1   # packets are big; same link = same file
                    continue
                self._store(ctx, source, key, kind, url, f"{row.title} — {label}", meeting_id,
                            f"{prefix}_{kind}.txt", max_bytes, {"revised": revised, "label": label}, **common)

        if minutes_due:
            key = f"agendacenter:{row.agenda_id}:minutes"
            prev = db.get_document(ctx.conn, ctx.town.slug, key)
            # A stored notice ("minutes overdue") is asked for again: the real minutes replace it at the same link.
            if not prev or prev["kind"] == NOTICE_KIND:
                self._store(ctx, source, key, "minutes", row.minutes_url, f"{row.title} — Minutes",
                            meeting_id, f"{prefix}_minutes.txt", max_bytes, {}, **common)

    def _agenda_docs(self, ctx, base, row, prefer_revised, fetch_packets):
        """Yield (kind, url, label, revised) for the agenda's documents."""
        wrapper = ctx.http.get(row.agenda_url + "?html=true")
        if is_pdf(wrapper.content_type, wrapper.content):
            yield ("agenda", row.agenda_url, "Agenda", "revised" in row.flags)
            return
        docs = parse_agenda_wrapper(wrapper.text, base, prefer_revised)
        if not docs:
            # The wrapper itself is the agenda (HTML agenda) — fall back to the PDF view.
            yield ("agenda", row.agenda_url, "Agenda", "revised" in row.flags)
            return
        for d in docs:
            if d.kind == "packet" and not fetch_packets:
                continue
            yield (d.kind, d.url, d.label, d.revised)

    def _store(self, ctx, source, key, kind, url, title, meeting_id, rel_path, max_bytes, meta,
               *, board, meeting_date) -> None:
        limit_mb = max_bytes // (1024 * 1024)
        big = db.get_state(ctx.conn, ctx.town.slug, source.id, f"too_large:{key}")
        if big and big.get("url") == url and big.get("limit_mb", 0) >= limit_mb:
            ctx.counts[f"{kind}:too_large"] += 1      # noted on an earlier run; not asked for again
            return
        try:
            f = ctx.http.get(url, max_bytes=max_bytes)
        except FetchError as e:
            if "too large" not in str(e):
                raise
            m = TOO_LARGE_RE.search(str(e))
            size = int(m.group(1)) if m else None
            db.set_state(ctx.conn, ctx.town.slug, source.id, f"too_large:{key}", {
                "url": url, "title": title, "kind": kind, "bytes": size, "limit_mb": limit_mb,
                "meeting_date": meeting_date.isoformat(), "first_seen": ctx.today.isoformat()})
            ctx.counts[f"{kind}:too_large"] += 1
            what = f"{size / 1024 / 1024:,.0f} MB" if size else "larger than the limit"
            ctx.notice(source.id, f"Skipped {title}: the file is {what}, over the {limit_mb} MB limit (max_pdf_mb). "
                                  f"It won't be downloaded again unless the limit is raised.", url)
            return
        if is_pdf(f.content_type, f.content):
            pdf = extract_pdf(f.content, image_dir=page_image_dir(ctx.data_dir, ctx.town.slug, sha256(f.content)),
                              high_value=bool(source.options.get("high_value")))
            body = pdf.text
            meta = {**meta, **pdf.meta(ctx.data_dir)}
        else:
            body = html_body_text(f.text)
        if len(body.strip()) < 40:
            meta = {**meta, "warning": "little or no text extracted (scanned PDF that OCR could not read?)"}
        h = sha256(f.content)
        prev = db.get_document(ctx.conn, ctx.town.slug, key)
        if prev and prev["content_hash"] == h:
            ctx.item(source_id=source.id, kind=kind, status="unchanged", title=title, url=url)
            return
        path = write_raw(ctx.data_dir, ctx.town.slug, rel_path, body, {
            "title": title, "board": board, "meeting_date": meeting_date, "kind": kind, "source_url": url,
        })
        _, status = db.upsert_document(
            ctx.conn, ctx.town.slug, source_id=source.id, kind=kind, external_key=key, url=url,
            content_hash=h, body=body, title=title, meeting_id=meeting_id, published_at=None,
            content_type=f.content_type, bytes_=len(f.content), text_path=path, meta=meta,
        )
        ctx.item(source_id=source.id, kind=kind, status=status, title=title, url=url,
                 meeting_date=meeting_date, board=board, path=path, chars=len(body))
