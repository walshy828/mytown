"""RSS/Atom news feeds (e.g. MySouthborough's WordPress feed).

Full text is stored for private AI summarizing. With `republish: false` (the default) the web app
shows only title, date, tags and a link back to the source — never the article itself.
"""
from __future__ import annotations

import calendar
from datetime import datetime, timezone

import feedparser
from bs4 import BeautifulSoup

from .. import db
from ..boards import slugify
from ..config import Source
from ..runctx import RunContext
from ..textutil import sha256, write_raw


def html_to_text(html: str) -> str:
    soup = BeautifulSoup(html or "", "lxml")
    for t in soup(["script", "style"]):
        t.decompose()
    lines = [ln.strip() for ln in soup.get_text("\n").splitlines()]
    return "\n".join(ln for ln in lines if ln)


def parse_feed(content: bytes) -> list[dict]:
    f = feedparser.parse(content)
    out = []
    for e in f.entries:
        html = (e.get("content") or [{}])[0].get("value") or e.get("summary") or ""
        pp = e.get("published_parsed") or e.get("updated_parsed")
        out.append({
            "id": e.get("id") or e.get("link"),
            "title": e.get("title", "").strip(),
            "link": e.get("link"),
            "published": datetime.fromtimestamp(calendar.timegm(pp), tz=timezone.utc) if pp else None,
            "author": e.get("author"),
            "tags": [t.term for t in e.get("tags", []) if getattr(t, "term", None)],
            "text": html_to_text(html),
        })
    return out


class RssAdapter:
    type = "rss"

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        f = ctx.http.get(o["url"], max_bytes=10 * 1024 * 1024)
        republish = bool(o.get("republish", False))
        for it in parse_feed(f.content):
            if not it["id"] or not it["link"]:
                continue
            key = f"news:{source.id}:{it['id']}"
            h = sha256(it["title"] + "\n" + it["text"])
            prev = db.get_document(ctx.conn, ctx.town.slug, key)
            if prev and prev["content_hash"] == h:
                ctx.item(source_id=source.id, kind="news", status="unchanged", title=it["title"], url=it["link"])
                continue
            day = it["published"].date().isoformat() if it["published"] else ctx.today.isoformat()
            path = write_raw(ctx.data_dir, ctx.town.slug, f"news/{source.id}/{day}_{slugify(it['title'])[:80]}.md",
                             it["text"], {"title": it["title"], "source": source.id, "url": it["link"],
                                          "published": it["published"], "tags": ", ".join(it["tags"]) or None,
                                          "rights": None if republish else "Copyrighted: summarize and link, do not republish."})
            _, status = db.upsert_document(
                ctx.conn, ctx.town.slug, source_id=source.id, kind="news", external_key=key, url=it["link"],
                content_hash=h, body=it["text"], title=it["title"], published_at=it["published"],
                content_type="text/plain", text_path=path,
                meta={"tags": it["tags"], "author": it["author"], "republish": republish},
            )
            ctx.conn.commit()
            ctx.item(source_id=source.id, kind="news", status=status, title=it["title"], url=it["link"],
                     path=path, chars=len(it["text"]))
