"""Current members, roles and email addresses of a board, read from its page on the town site.

Page: https://www.southboroughma.gov/571/Select-Board. CivicPlus "staff directory" widgets list each person as an
`h-card` (name, job title, a mailto link). The widget whose heading contains `members_heading` is the roster; the
"Contact Us" widget and the page's "Email <board>" link give the office and shared mailboxes.

Stored in `board_members` (migration 0024). The roster is replaced each run: someone no longer listed is marked
`current = false` (kept, so earlier chairs stay on record). When the chair changes, the run gets a notice.
The web app reads this to show who chairs the board now, in place of the older annual-report name.

Options:
  url               the board's page
  board             board slug (e.g. select-board); created if missing
  board_name        display name used if the board has to be created
  members_heading   text in the roster widget's heading (default "Members")
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass

from bs4 import BeautifulSoup

from .. import db
from ..config import Source
from ..runctx import RunContext

log = logging.getLogger(__name__)

CHAIR_RE = re.compile(r"\b(chair|chairman|chairwoman|chairperson)\b", re.I)


@dataclass
class Person:
    kind: str
    name: str
    role: str | None
    email: str | None
    is_chair: bool = False


def _clean(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("\xa0", " ")).strip()


def _mail(tag) -> str | None:
    a = tag.find("a", href=re.compile(r"^mailto:", re.I)) if tag else None
    if not a:
        return None
    addr = a["href"].split(":", 1)[1].split("?")[0].strip().lower()
    return addr if "@" in addr else None


def _cards(widget, kind: str) -> list[Person]:
    out = []
    for li in widget.find_all("li", class_=re.compile(r"\bh-card\b")):
        n = li.find(class_=re.compile(r"\bp-name\b"))
        name = _clean(n.get_text(" ")) if n else ""
        if not name:
            continue
        j = li.find(class_=re.compile(r"\bp-job-title\b"))
        role = _clean(j.get_text(" ")) if j else None
        # "Vice Chair" is not the chair.
        chair = bool(role and CHAIR_RE.search(role) and not re.search(r"\bvice\b", role, re.I))
        out.append(Person(kind, name, role or None, _mail(li), chair))
    return out


def parse_page(html: str, board_name: str = "Select Board", members_heading: str = "Members") -> list[Person]:
    soup = BeautifulSoup(html, "lxml")
    people: list[Person] = []
    for w in soup.find_all(class_=re.compile(r"\bwidgetStaffDirectory\b")):
        head = w.find(class_="headerTitle")
        title = _clean(head.get_text(" ")) if head else ""
        if members_heading.lower() in title.lower():
            people += _cards(w, "member")
        elif "contact" in title.lower():
            people += [Person("office", p.name, p.role, p.email) for p in _cards(w, "office")]
    # The board's shared mailbox: the page's "Email <board>" link (not the office one, not a person's).
    known = {p.email for p in people if p.email}
    want = re.compile(rf"^\s*email\s+(the\s+)?{re.escape(board_name)}\s*$", re.I)
    for a in soup.find_all("a", href=re.compile(r"^mailto:", re.I)):
        if want.match(_clean(a.get_text(" "))):
            addr = a["href"].split(":", 1)[1].split("?")[0].strip().lower()
            if addr and addr not in known:
                people.append(Person("group", board_name, "Whole board", addr))
                break
    return people


class BoardRosterAdapter:
    type = "board_roster"

    def collect(self, ctx: RunContext, source: Source) -> None:
        url = source.options["url"]
        slug = source.options["board"]
        name = source.options.get("board_name") or slug.replace("-", " ").title()
        f = ctx.http.get(url, max_bytes=10 * 1024 * 1024)
        people = parse_page(f.text, name, source.options.get("members_heading", "Members"))
        members = [p for p in people if p.kind == "member"]
        if not members:
            # Never wipe a roster because the layout changed.
            ctx.error(source.id, f"no {name} members found on the page; roster left as it was", url)
            return
        board_id = db.ensure_board(ctx.conn, ctx.town.slug, slug, name)
        old = ctx.conn.execute(
            "SELECT name FROM board_members WHERE town_slug=%s AND board_id=%s AND kind='member' AND current AND is_chair",
            (ctx.town.slug, board_id)).fetchone()
        seen = set()
        changed = 0
        for i, p in enumerate(people):
            seen.add((p.kind, p.name))
            r = ctx.conn.execute(
                """INSERT INTO board_members (town_slug, board_id, kind, name, role, is_chair, email, position, source_url)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (town_slug, board_id, kind, name) DO UPDATE SET
                     role=EXCLUDED.role, is_chair=EXCLUDED.is_chair, email=EXCLUDED.email, position=EXCLUDED.position,
                     source_url=EXCLUDED.source_url, current=true, last_seen=current_date
                   WHERE (board_members.role, board_members.is_chair, board_members.email, board_members.current)
                         IS DISTINCT FROM (EXCLUDED.role, EXCLUDED.is_chair, EXCLUDED.email, true)
                      OR board_members.position <> EXCLUDED.position
                   RETURNING id""",
                (ctx.town.slug, board_id, p.kind, p.name, p.role, p.is_chair, p.email, i, url)).fetchone()
            changed += bool(r)
            ctx.conn.execute("UPDATE board_members SET last_seen=current_date WHERE town_slug=%s AND board_id=%s AND kind=%s AND name=%s",
                             (ctx.town.slug, board_id, p.kind, p.name))
        for r in ctx.conn.execute("SELECT id, kind, name FROM board_members WHERE town_slug=%s AND board_id=%s AND current",
                                  (ctx.town.slug, board_id)).fetchall():
            if (r["kind"], r["name"]) not in seen:
                ctx.conn.execute("UPDATE board_members SET current=false, is_chair=false WHERE id=%s", (r["id"],))
                changed += 1
        new_chair = next((p.name for p in members if p.is_chair), None)
        if old and new_chair and old["name"] != new_chair:
            ctx.notice(source.id, f"{name} chair changed: {old['name']} → {new_chair}", url)
        elif not new_chair:
            ctx.notice(source.id, f"{name} page lists no chair", url)
        ctx.item(source_id=source.id, kind="roster", status="changed" if changed else "unchanged",
                 title=f"{name}: {len(members)} members" + (f", chair {new_chair}" if new_chair else ""), url=url)
