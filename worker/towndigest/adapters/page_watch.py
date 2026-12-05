"""Watch a web page (e.g. Town Meeting Information); store a new version when its text or links change.

The links (warrants, budget documents, article presentations) are kept in `meta.links`, so the
AI step and the web app can see which documents were added since the last version.
"""
from __future__ import annotations

import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .. import db
from ..config import Source
from ..runctx import RunContext
from ..textutil import sha256, write_raw

_BOILERPLATE = re.compile(r"^(skip to main content|search|home|create a website account|.*©.*)$", re.I)


def extract_page(html: str, base_url: str) -> tuple[str, list[dict]]:
    soup = BeautifulSoup(html, "lxml")
    for t in soup(["script", "style", "noscript", "nav", "header", "footer", "form"]):
        t.decompose()
    # Exact ids: CivicPlus pages also have hidden inputs like id="pageIsFrontEnd" that a prefix match picks first.
    main = (next((m for i in ("page", "main", "content", "moduleContent") if (m := soup.find(id=i))), None)
            or soup.find("main") or soup.body or soup)
    lines = [ln.strip() for ln in main.get_text("\n").splitlines()]
    text = "\n".join(ln for ln in lines if ln and not _BOILERPLATE.match(ln))
    links, seen = [], set()
    for a in main.find_all("a", href=True):
        href = urljoin(base_url, a["href"])
        label = re.sub(r"\s+", " ", a.get_text(" ", strip=True))
        if not label or href.startswith(("mailto:", "javascript:")) or href in seen:
            continue
        seen.add(href)
        links.append({"label": label, "url": href})
    return text, links


class PageWatchAdapter:
    type = "page_watch"

    def collect(self, ctx: RunContext, source: Source) -> None:
        url = source.options["url"]
        f = ctx.http.get(url, max_bytes=10 * 1024 * 1024)
        text, links = extract_page(f.text, url)
        h = sha256(text + "\n" + "\n".join(f"{l['label']} {l['url']}" for l in links))
        last = db.get_state(ctx.conn, ctx.town.slug, source.id, "last") or {}
        if last.get("hash") == h:
            ctx.item(source_id=source.id, kind="watch", status="unchanged", title=source.id, url=url)
            return
        old = {l["url"] for l in last.get("links", [])}
        added = [l for l in links if l["url"] not in old] if last else []
        title = source.options.get("title") or (BeautifulSoup(f.text, "lxml").title or None)
        title = title.get_text(strip=True) if hasattr(title, "get_text") else (title or source.id)
        path = write_raw(ctx.data_dir, ctx.town.slug, f"watch/{source.id}/{ctx.today.isoformat()}_{h[:8]}.md",
                         text + ("\n\nLinks:\n" + "\n".join(f"- {l['label']}: {l['url']}" for l in links) if links else ""),
                         {"title": title, "source_url": url})
        _, status = db.upsert_document(
            ctx.conn, ctx.town.slug, source_id=source.id, kind="watch", external_key=f"watch:{source.id}:{h[:16]}",
            url=url, content_hash=h, body=text, title=title, content_type="text/html", text_path=path,
            meta={"links": links, "links_added": added},
        )
        db.set_state(ctx.conn, ctx.town.slug, source.id, "last", {"hash": h, "links": links})
        ctx.conn.commit()
        ctx.item(source_id=source.id, kind="watch", status=status,
                 title=f"{title}" + (f" ({len(added)} new links)" if added else ""), url=url, path=path, chars=len(text))
