"""School newsletters from the district's ParentSquare Smart Sites (kind `school_post`).

Every school website in the district (nsboro.k12.ma.us and <school>.nsboro.k12.ma.us) runs on ParentSquare's "Smart
Sites". Posts a school marks public are listed on its home page and readable in full, without a sign-in, at
    /index.php?pageID=smartSiteFeed&psqFeed=true&articleID=N
Each article page links to the original post at https://www.parentsquare.com/feeds/N (same id; that one needs a parent
sign-in). The weekly principal's newsletters ("Weekly update", "The Weekly Wizard", "TMS The Week Ahead", ...) and the
Superintendent's "NSboro News" are published this way. Only the latest ~4 posts are on a home page, so history builds
up from the day collection starts.

Options:
  sites: [{school: <schools.yaml id or 'district'>, url: <home page>}, ...]   schools first, the district last
  max_new_per_run   politeness cap on article fetches per run (default 12; the rest wait for the next run)

A post found on two sites (cross-posted) is stored once, under the first site that lists it; the other is kept in
meta.also_on. Posts are public school communications but often name students and carry photos: the text is kept for
summarizing (meta.republish = false), and the site shows our summary with a link back, never the post or its pictures.
"""
from __future__ import annotations

import re
from datetime import datetime
from urllib.parse import urljoin, urlparse
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup

from .. import db
from ..boards import slugify
from ..config import Source
from ..runctx import RunContext
from ..textutil import sha256, write_raw

ARTICLE_RE = re.compile(r"pageID=smartSiteFeed&(?:amp;)?psqFeed=true&(?:amp;)?articleID=(\d+)")
_DATE_RE = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{2,4})(?:\s*\((\d{1,2}):(\d{2})\s*([AP]M)\))?", re.I)
_TITLE_PREFIX = re.compile(r"^(?:Informational (?:Update|update)(?: from [A-Z]+)?:\s*)", re.I)


def article_url(home: str, article_id: str) -> str:
    return urljoin(home, f"/index.php?pageID=smartSiteFeed&psqFeed=true&articleID={article_id}")


def list_articles(html: str) -> list[tuple[str, str]]:
    """(article id, title) of every post a Smart Site home page lists, in page order, each once."""
    soup = BeautifulSoup(html or "", "lxml")
    out: dict[str, str] = {}
    for a in soup.find_all("a", href=True):
        m = ARTICLE_RE.search(a["href"])
        if m and m.group(1) not in out:
            out[m.group(1)] = " ".join(a.get_text(" ", strip=True).split())
    return list(out.items())


def clean_title(title: str) -> str:
    """'Informational update from ARHS: Weekly update, 12/11/2026' -> 'Weekly update, 12/11/2026'."""
    return _TITLE_PREFIX.sub("", title or "").strip() or (title or "").strip()


def parse_posted(s: str, tz: str = "America/New_York") -> datetime | None:
    m = _DATE_RE.search(s or "")
    if not m:
        return None
    mo, d, y, hh, mm, ap = m.groups()
    year = int(y) + (2000 if len(y) == 2 else 0)
    hour = 0
    if hh:
        hour = int(hh) % 12 + (12 if ap.upper() == "PM" else 0)
    return datetime(year, int(mo), int(d), hour, int(mm or 0), tzinfo=ZoneInfo(tz))


_BLOCKS = ("p", "div", "li", "tr", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6", "table", "ul", "ol", "blockquote", "section")
_TRACKER = re.compile(r"(^|\.)email-link\.parentsquare\.com$|(^|\.)click\.", re.I)


def _block_text(node) -> str:
    """The post body as text: one line per paragraph / heading / list item / table cell; pictures as [picture: alt].
    Inline elements (links, bold) stay inside their line."""
    for t in node(["script", "style", "noscript"]):
        t.decompose()
    for img in node.find_all("img"):
        alt = " ".join((img.get("alt") or "").split())
        img.replace_with(f"\n[picture{': ' + alt if alt else ''}]\n")
    for br in node.find_all("br"):
        br.replace_with("\n")
    for b in node.find_all(_BLOCKS):
        b.insert_before("\n")
        b.insert_after("\n")
    lines = [" ".join(ln.split()) for ln in node.get_text("").splitlines()]
    out: list[str] = []
    for ln in lines:
        if ln and not (out and ln == out[-1] and ln.startswith("[picture")):
            out.append(ln)
    return "\n".join(out)


def parse_article(html: str, url: str, tz: str = "America/New_York") -> dict | None:
    """Title, posted time, ParentSquare link, body text, pictures and links of one Smart Site article page."""
    soup = BeautifulSoup(html or "", "lxml")
    item = soup.select_one(".smart_site_item")
    if item is None:
        return None
    title_el = item.select_one(".ss_title")
    body_el = item.select_one(".ss_description_body") or item.select_one(".ss_description")
    if title_el is None or body_el is None:
        return None
    psq = item.find("a", href=re.compile(r"parentsquare\.com/feeds/\d+"))
    pictures = sum(1 for _ in body_el.find_all("img"))
    links, seen = [], set()
    for a in body_el.find_all("a", href=True):
        href = urljoin(url, a["href"].strip())
        u = urlparse(href)
        if u.scheme not in ("http", "https") or href in seen or _TRACKER.search(u.hostname or ""):
            continue  # email click-trackers are per-mailing redirects: not a stable link to show
        seen.add(href)
        links.append({"label": " ".join(a.get_text(" ", strip=True).split())[:120] or None, "url": href})
    date_el = item.select_one(".ss_date")
    return {
        "title": " ".join(title_el.get_text(" ", strip=True).split()),
        "posted": parse_posted(date_el.get_text(" ", strip=True) if date_el else "", tz),
        "parentsquare_url": psq["href"] if psq else None,
        "text": _block_text(body_el),
        "pictures": pictures,
        "links": links,
    }


class SmartSiteFeedAdapter:
    type = "smartsite_feed"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        cap = int(o.get("max_new_per_run", 12))
        tz = ctx.town.timezone
        fetched = 0
        for site in o.get("sites") or []:
            school, home = site["school"], site["url"]
            try:
                listing = list_articles(ctx.http.get(home, max_bytes=5 * 1024 * 1024).text)
            except Exception as e:  # noqa: BLE001 - one site down must not stop the others
                ctx.error(source.id, f"{school}: home page: {e}")
                continue
            if not listing:
                ctx.error(source.id, f"{school}: no posts listed on {home} (has the site changed?)")
                continue
            for article_id, list_title in listing:
                key = f"school_post:{article_id}"
                prev = ctx.conn.execute("SELECT id, title, url, meta FROM documents WHERE town_slug=%s AND external_key=%s",
                                        (ctx.town.slug, key)).fetchone()
                if prev:
                    meta = prev["meta"] or {}
                    if meta.get("school") != school and school not in (meta.get("also_on") or []):
                        ctx.conn.execute(
                            "UPDATE documents SET meta = jsonb_set(meta, '{also_on}', coalesce(meta->'also_on','[]'::jsonb) || to_jsonb(%s::text)) WHERE id=%s",
                            (school, prev["id"]))
                        ctx.conn.commit()
                    ctx.item(source_id=source.id, kind="school_post", status="unchanged", title=prev["title"], url=prev["url"])
                    continue
                if fetched >= cap:
                    continue
                url = article_url(home, article_id)
                fetched += 1
                try:
                    art = parse_article(ctx.http.get(url, max_bytes=5 * 1024 * 1024).text, url, tz)
                except Exception as e:  # noqa: BLE001
                    ctx.error(source.id, f"{school}: article {article_id}: {e}")
                    continue
                if art is None or len(art["text"]) < 40:
                    ctx.error(source.id, f"{school}: article {article_id}: no post body found at {url}")
                    continue
                title = clean_title(art["title"] or list_title)
                day = (art["posted"] or datetime.now(ZoneInfo(tz))).date().isoformat()
                path = write_raw(ctx.data_dir, ctx.town.slug, f"school_posts/{school}/{day}_{article_id}_{slugify(title)[:60]}.md",
                                 art["text"], {"title": title, "school": school, "url": url, "posted": art["posted"],
                                               "parentsquare": art["parentsquare_url"],
                                               "rights": "Public school post: summarize and link; no student names, no pictures."})
                _, status = db.upsert_document(
                    ctx.conn, ctx.town.slug, source_id=source.id, kind="school_post", external_key=key, url=url,
                    content_hash=sha256(title + "\n" + art["text"]), body=art["text"], title=title,
                    published_at=art["posted"], content_type="text/plain", text_path=path,
                    meta={"school": school, "article_id": article_id, "parentsquare_url": art["parentsquare_url"],
                          "full_title": art["title"], "pictures": art["pictures"], "links": art["links"],
                          "republish": False},
                )
                ctx.conn.commit()
                ctx.item(source_id=source.id, kind="school_post", status=status, title=f"{school}: {title}", url=url,
                         path=path, chars=len(art["text"]))
