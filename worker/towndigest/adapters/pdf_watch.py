"""Watch a PDF at a fixed URL; store a new version only when it changes.

kind: vacancies  → also parse the Town Clerk's "Board and Committee Vacancies" list into
                   vacancy_snapshots / vacancies.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime

from .. import db
from ..boards import resolve_board
from ..config import Source
from ..runctx import RunContext
from ..textutil import extract_pdf, is_pdf, page_image_dir, sha256, write_raw


@dataclass
class VacancyLine:
    authority: str | None
    committee: str
    seats: int
    term_ending: date | None
    position: str | None


_ASOF_RE = re.compile(r"As of:\s*([A-Za-z]+ \d{1,2}, \d{4})")
_AUTH_RE = re.compile(r"^Appointing Authority:\s*(.+)$")
# "6/30/2026Advisory Committee 1"   "Community Preservation Committee 1ConCom"   "...Title III 1NSTAR"
_LINE_RE = re.compile(r"^(?:(\d{1,2}/\d{1,2}/\d{4})\s*)?(.+?)\s+(\d{1,2})(?:\s*(\S.*))?$")
_SKIP = ("Town of ", "Board and Committee Vacancies", "As of:", "Term Ending", "Page ", "Contact the ", "--- page")


def parse_vacancies(text: str) -> tuple[date | None, list[VacancyLine]]:
    as_of = None
    m = _ASOF_RE.search(text)
    if m:
        as_of = datetime.strptime(m.group(1), "%B %d, %Y").date()
    authority = None
    out: list[VacancyLine] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        am = _AUTH_RE.match(line)
        if am:
            authority = am.group(1).strip().title()
            continue
        if line.startswith(_SKIP):
            continue
        lm = _LINE_RE.match(line)
        if not lm:
            continue
        term, committee, seats, position = lm.groups()
        term_d = datetime.strptime(term, "%m/%d/%Y").date() if term else None
        out.append(VacancyLine(authority, committee.strip(), int(seats), term_d, (position or "").strip() or None))
    return as_of, out


def summarize_by_committee(lines: list[VacancyLine]) -> dict[str, dict]:
    agg: dict[str, dict] = {}
    for v in lines:
        a = agg.setdefault(v.committee, {"open_seats": 0, "details": []})
        a["open_seats"] += v.seats
        bits = [f"{v.seats} seat{'s' if v.seats != 1 else ''}"]
        if v.position:
            bits.append(v.position)
        if v.term_ending:
            bits.append(f"term ends {v.term_ending:%-m/%-d/%Y}")
        if v.authority:
            bits.append(f"appointed by {v.authority}")
        a["details"].append(", ".join(bits))
    return agg


class PdfWatchAdapter:
    type = "pdf_watch"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        url = o["url"]
        kind = o.get("kind", "watch")
        f = ctx.http.get(url, max_bytes=int(o.get("max_pdf_mb", 30)) * 1024 * 1024)
        if not is_pdf(f.content_type, f.content):
            ctx.error(source.id, f"expected a PDF, got {f.content_type!r}", url)
            return
        h = sha256(f.content)
        if db.get_state(ctx.conn, ctx.town.slug, source.id, "last_hash") == h:
            ctx.item(source_id=source.id, kind=kind, status="unchanged", title=source.id, url=url)
            return

        pdf = extract_pdf(f.content, image_dir=page_image_dir(ctx.data_dir, ctx.town.slug, h),
                              high_value=bool(source.options.get("high_value")))
        body = pdf.text
        as_of, lines = parse_vacancies(body) if kind == "vacancies" else (None, [])
        stamp = (as_of or ctx.today).isoformat()
        title = f"Board and Committee Vacancies (as of {stamp})" if kind == "vacancies" else f"{source.id} ({stamp})"
        path = write_raw(ctx.data_dir, ctx.town.slug, f"watch/{source.id}/{stamp}_{h[:8]}.txt", body,
                         {"title": title, "source_url": url, "as_of": as_of})
        doc_id, status = db.upsert_document(
            ctx.conn, ctx.town.slug, source_id=source.id, kind=kind, external_key=f"watch:{source.id}:{h[:16]}",
            url=url, content_hash=h, body=body, title=title, content_type=f.content_type,
            bytes_=len(f.content), text_path=path, meta={"as_of": as_of.isoformat() if as_of else None, **pdf.meta(ctx.data_dir)},
        )
        if kind == "vacancies":
            self._store_vacancies(ctx, doc_id, as_of, lines)
        db.set_state(ctx.conn, ctx.town.slug, source.id, "last_hash", h)
        ctx.conn.commit()
        ctx.item(source_id=source.id, kind=kind, status=status, title=title, url=url, path=path, chars=len(body))

    def _store_vacancies(self, ctx, doc_id: int, as_of, lines: list[VacancyLine]) -> None:
        agg = summarize_by_committee(lines)
        snap = ctx.conn.execute(
            "INSERT INTO vacancy_snapshots (town_slug, document_id, as_of, total_open) VALUES (%s,%s,%s,%s) RETURNING id",
            (ctx.town.slug, doc_id, as_of, sum(a["open_seats"] for a in agg.values())),
        ).fetchone()["id"]
        boards = db.board_index(ctx.conn, ctx.town.slug)
        for committee, a in agg.items():
            ctx.conn.execute(
                "INSERT INTO vacancies (snapshot_id, board_name, board_id, open_seats, detail) VALUES (%s,%s,%s,%s,%s)",
                (snap, committee, resolve_board(boards, committee), a["open_seats"], "; ".join(a["details"])),
            )
        ctx.counts["vacancies:committees"] = len(agg)
