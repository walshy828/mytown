"""News Flash: the posts a CivicPlus town puts on its home page (/m/newsflash), and the files they link to.

Each run reads the list page (the RSS feed leaves out some posts that are still up) and every post on it. A post is
stored as a document of kind `town_post`: its text, posting date, department and links (meta.links, each with a kind).
The town takes posts down after days or weeks; the stored copy stays, with meta.archived_on.

Links are followed one level deep, by rule:
  document   a file in the town's Document Center, also when wrapped in a Microsoft or Google viewer link. Its catalog
             row is marked linked_by this post, earlier uploads of the same file are set aside (catalog.link_from_post),
             and it is downloaded now if the catalog's sorting keeps it (flyers, maps and agendas are not).
  agenda     Agenda Center files: that source collects them.
  town_page, outside   kept as a link only. Nothing outside the town's site is ever fetched.

Posts are searchable but never become topic evidence yet (sweep.match_topics): road closures and events would.

Options:
  base_url
  documents_source       id of the civicplus_documents source whose catalog the linked files belong to (default documents)
  max_documents_per_run  linked files to download a run (default 10)
  archive_since          also read posts the town archived since this date, once (default: none)
  archive_per_run        how many of those a run (default 15)
"""
from __future__ import annotations

import re
from datetime import date, datetime
from urllib.parse import parse_qs, urljoin, urlsplit
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup

from .. import catalog, db
from ..boards import slugify
from ..config import Source
from ..http import FetchError
from ..runctx import RunContext
from ..textutil import sha256, write_raw
from .civicplus_documents import CivicPlusDocumentsAdapter

LIST_PATH = "/m/newsflash"
ARCHIVE_PATH = "/m/newsflash/archive?archCc=2&count=50&skip={skip}"      # archCc=2: items, not categories
ARCHIVE_PAGE = 50
MAX_ARCHIVE_PAGES = 9

_DETAIL_RE = re.compile(r"/m/newsflash/Home/Detail/(\d+)", re.I)
_ARCHIVED_RE = re.compile(r"/m/newsflash/Archive/Item/(\d+)", re.I)
_DOC_RE = re.compile(r"^/DocumentCenter/View/(\d+)", re.I)
_POSTED_RE = re.compile(r"Posted on\s+([A-Z][a-z]+ \d{1,2}, \d{4})")
_WINDOW_RE = re.compile(r"^\s*The original article was published from\b.*?\bto\s+(\d{1,2}/\d{1,2}/\d{4})", re.I | re.S)
_BLOCKS = ("p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "div")
# Viewer links that carry the real address in a parameter.
_VIEWERS = {"view.officeapps.live.com": "src", "docs.google.com": "url", "drive.google.com": "url"}


def post_url(base: str, post_id: int) -> str:
    return f"{base}{LIST_PATH}/Home/Detail/{post_id}"


def parse_list(html: str) -> list[int]:
    """Ids of the posts that are up, in page order."""
    return list(dict.fromkeys(int(i) for i in _DETAIL_RE.findall(html)))


def parse_archive(html: str) -> list[tuple[int, date]]:
    """One archive page: [(post id, date taken down)], latest first. A post edited while up is listed once per edit."""
    out = []
    for tr in BeautifulSoup(html, "lxml").find_all("tr"):
        a = tr.find("a", href=_ARCHIVED_RE)
        cells = [td.get_text(" ", strip=True) for td in tr.find_all("td")]
        if not a or len(cells) < 3:
            continue
        try:
            out.append((int(_ARCHIVED_RE.search(a["href"]).group(1)), datetime.strptime(cells[2][:10], "%m/%d/%Y").date()))
        except ValueError:
            continue
    return out


def _host(url: str) -> str:
    return (urlsplit(url).hostname or "").lower().removeprefix("www.")


def unwrap(url: str) -> str:
    """The address inside an online viewer link, else the link itself."""
    param = _VIEWERS.get((urlsplit(url).hostname or "").lower())
    inner = (parse_qs(urlsplit(url).query).get(param) or [None])[0] if param else None
    return inner if inner and inner.startswith(("http://", "https://")) else url


def classify_link(href: str, base: str) -> dict | None:
    """{"url", "kind", "item_id"?} for one link in a post, or None when it isn't a web page (mail, phone, anchor)."""
    href = (href or "").strip().rstrip("\"'")
    if not href or href.startswith("#"):
        return None
    try:
        url = unwrap(urljoin(base + "/", href))
        parts = urlsplit(url)
    except ValueError:
        return None
    if parts.scheme not in ("http", "https"):
        return None
    if _host(url) != _host(base):
        return {"url": url, "kind": "outside"}
    if m := _DOC_RE.match(parts.path):
        return {"url": url, "kind": "document", "item_id": int(m.group(1))}
    return {"url": url, "kind": "agenda" if parts.path.lower().startswith("/agendacenter") else "town_page"}


def _text(el) -> str:
    for br in el.find_all("br"):
        br.replace_with("\n")
    for b in el.find_all(_BLOCKS):
        b.append("\n")
    for c in el.find_all(["td", "th"]):
        c.append(" ")
    lines = (re.sub(r"[ \t\xa0]+", " ", ln).strip() for ln in el.get_text().splitlines())
    return "\n".join(ln for ln in lines if ln)


def parse_post(html: str, base: str) -> dict | None:
    """One post's page: title, category (the department), posted date, text, links and pictures. None if it isn't one."""
    soup = BeautifulSoup(html, "lxml")
    main = soup.find(id="main-wrapper")
    title = main.select_one(".article-header-title") if main else None
    if title is None:
        return None
    name = " ".join(title.get_text(" ", strip=True).split())
    archived = name.startswith("Archived - ")
    badge = main.select_one(".articles-category .article-badge")
    posted = _POSTED_RE.search(main.get_text(" ", strip=True))
    # A post with only a summary has no article-content; the summary then sits in the page's header.
    body = main.select_one(".article-content")
    if body is None or not body.get_text(strip=True) and not body.find(["a", "img"]):
        body = main.select_one(".article-header-content .fr-view") or body
    links, images = [], []
    text, down = "", None
    if body is not None:
        for p in body.find_all("p", class_="fw-bold"):
            if m := _WINDOW_RE.match(p.get_text()):
                down = datetime.strptime(m.group(1), "%m/%d/%Y").date()
                p.decompose()
        for img in body.find_all("img", src=True):
            src = urljoin(base + "/", img["src"])
            if src.startswith(("http://", "https://")):
                images.append({"url": src, "alt": img.get("alt") or None})
        text = _text(body)
    # Links come from the whole post: its "Additional Info" link sits below the text. Not from Related News or the page's
    # own navigation, which only lead to other posts.
    for a in main.find_all("a", href=True):
        link = None if a.find_parent(class_="article-footer") else classify_link(a["href"], base)
        if link and not urlsplit(link["url"]).path.lower().startswith(LIST_PATH) and link["url"] not in {x["url"] for x in links}:
            links.append({"label": " ".join(a.get_text(" ", strip=True).split())[:200] or None, **link})
    return {"title": name.removeprefix("Archived - "), "archived": archived, "taken_down": down,
            "category": " ".join(badge.get_text(" ", strip=True).split()) if badge else None,
            "posted": datetime.strptime(posted.group(1), "%B %d, %Y").date() if posted else None,
            "text": text, "links": links, "images": images}


class CivicPlusNewsFlashAdapter:
    type = "civicplus_newsflash"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        base = o.get("base_url", "https://southboroughma.gov").rstrip("/")
        docs = next((s for s in ctx.town.sources if s.id == o.get("documents_source", "documents")), None)
        up = parse_list(ctx.http.get(base + LIST_PATH, max_bytes=5 * 1024 * 1024).text)
        if not up:
            ctx.error(source.id, "no posts listed on the News Flash page (has the site changed?)", base + LIST_PATH)
            return
        for post_id in up:
            if ctx.should_stop():
                return
            self._post(ctx, source, base, docs, post_id)
        self._taken_down(ctx, source, up)
        if o.get("archive_since"):
            self._archive(ctx, source, base, docs, date.fromisoformat(str(o["archive_since"])),
                          int(o.get("archive_per_run", 15)))
        if docs:
            got = CivicPlusDocumentsAdapter().fetch_linked(ctx, docs, int(o.get("max_documents_per_run", 10)))
            for status, n in got.items():
                ctx.counts[f"{source.id}:linked_files_{status}"] += n

    def _post(self, ctx: RunContext, source: Source, base: str, docs: Source | None, post_id: int) -> bool:
        """Read and store one post. False when its page is gone."""
        url = post_url(base, post_id)
        ctx.step(f"News Flash post {post_id}")
        try:
            post = parse_post(ctx.http.get(url, max_bytes=5 * 1024 * 1024).text, base)
        except FetchError as e:
            if "HTTP 404" in str(e) or "HTTP 410" in str(e):
                return False
            raise       # the site may be refusing: let the runner report it and pause the source
        if post is None:
            ctx.error(source.id, f"post {post_id}: no post found on its page (has the site changed?)", url)
            return True
        conn, slug = ctx.conn, ctx.town.slug
        body = post["text"]
        h = sha256("\n".join([post["title"], body, *(x["url"] for x in post["links"])]))
        key = f"town_post:{post_id}"
        prev = db.get_document(conn, slug, key)
        if prev and prev["content_hash"] == h:
            doc_id, status = prev["id"], "unchanged"
        else:
            day = post["posted"] or ctx.today
            path = write_raw(ctx.data_dir, slug, f"town-posts/{day.isoformat()}_{post_id}_{slugify(post['title'])[:60]}.md",
                             body, {"title": post["title"], "source_url": url, "posted": post["posted"],
                                    "department": post["category"]})
            doc_id, status = db.upsert_document(
                conn, slug, source_id=source.id, kind="town_post", external_key=key, url=url, content_hash=h, body=body,
                title=post["title"], content_type="text/html", text_path=path,
                published_at=datetime(day.year, day.month, day.day, tzinfo=ZoneInfo(ctx.town.timezone)),
                meta={"post_id": post_id, "category": post["category"], "links": post["links"], "images": post["images"]})
        if post["archived"]:
            self._mark_down(conn, [doc_id], min(post["taken_down"] or ctx.today, ctx.today))
        else:
            conn.execute("UPDATE documents SET meta = meta - 'archived_on' WHERE id=%s AND meta ? 'archived_on'", (doc_id,))
        if docs:
            for link in post["links"]:
                if link["kind"] == "document":
                    self._link(ctx, source, docs, doc_id, link)
        conn.commit()
        ctx.item(source_id=source.id, kind="town_post", status=status, title=post["title"], url=url, chars=len(body))
        return True

    def _link(self, ctx: RunContext, source: Source, docs: Source, doc_id: int, link: dict) -> None:
        conn, slug, item_id = ctx.conn, ctx.town.slug, link["item_id"]
        row = conn.execute("""SELECT linked_by FROM doc_catalog WHERE town_slug=%s AND source='documentcenter'
                               AND item_id=%s""", (slug, item_id)).fetchone()
        if row and row["linked_by"]:
            return
        if row is None:     # posted since the catalog last looked
            doc_base = docs.options.get("base_url", "https://southboroughma.gov").rstrip("/")
            result, title = catalog.probe(conn, ctx.http, slug, doc_base, item_id)
            if result == "missing":
                ctx.notice(source.id, f"a post links to a file that isn't there: {link['label'] or link['url']}")
                return
            ctx.item(source_id=docs.id, kind="catalog", status=result, title=title, url=link["url"])
        aside = catalog.link_from_post(conn, slug, item_id, doc_id)
        catalog.date_from_post(conn, slug, item_id)
        if aside:
            ctx.counts[f"{source.id}:older_copies_set_aside"] += len(aside)

    @staticmethod
    def _mark_down(conn, doc_ids: list[int], day: date) -> None:
        conn.execute("""UPDATE documents SET meta = meta || jsonb_build_object('archived_on', %s::text)
                         WHERE id = ANY(%s) AND NOT (meta ? 'archived_on')""", (day.isoformat(), doc_ids))

    def _taken_down(self, ctx: RunContext, source: Source, up: list[int]) -> None:
        rows = ctx.conn.execute(
            """SELECT id FROM documents WHERE town_slug=%s AND source_id=%s AND kind='town_post'
                AND NOT (meta ? 'archived_on') AND NOT ((meta->>'post_id')::int = ANY(%s))""",
            (ctx.town.slug, source.id, up)).fetchall()
        if rows:
            self._mark_down(ctx.conn, [r["id"] for r in rows], ctx.today)
        ctx.conn.commit()

    def _archive(self, ctx: RunContext, source: Source, base: str, docs: Source | None, since: date, limit: int) -> None:
        """Posts taken down since `since`: list them once, then read a few each run until none are left."""
        conn, slug = ctx.conn, ctx.town.slug
        state = db.get_state(conn, slug, source.id, "archive") or {}
        if state.get("since") != since.isoformat():
            ids: list[int] = []
            for page in range(MAX_ARCHIVE_PAGES):
                ctx.step(f"News Flash archive, page {page + 1}")
                rows = parse_archive(ctx.http.get(base + ARCHIVE_PATH.format(skip=page * ARCHIVE_PAGE),
                                                  max_bytes=5 * 1024 * 1024).text)
                ids += [i for i, down in rows if down >= since]
                if not rows or rows[-1][1] < since:
                    break
            state = {"since": since.isoformat(), "queue": list(dict.fromkeys(ids))}
        have = {r["external_key"] for r in conn.execute(
            "SELECT external_key FROM documents WHERE town_slug=%s AND kind='town_post'", (slug,))}
        queue = [i for i in state["queue"] if f"town_post:{i}" not in have]
        for post_id in queue[:limit]:
            if ctx.should_stop():
                break
            self._post(ctx, source, base, docs, post_id)
            state["queue"] = queue = queue[1:]
            db.set_state(conn, slug, source.id, "archive", state)
            conn.commit()
        db.set_state(conn, slug, source.id, "archive", {**state, "queue": queue})
        conn.commit()
