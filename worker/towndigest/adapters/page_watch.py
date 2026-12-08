"""Watch a web page (e.g. Town Meeting Information); store a new version when its text or links change.

The links (warrants, budget documents, article presentations) are kept in `meta.links`, so the
AI step and the web app can see which documents were added since the last version.

Options:
  fetch_documents: true      also download linked PDFs (kind `town_doc`), each re-read only when it changes
  document_link_regex        which links count as documents (default: CivicPlus Document Center links)
  skip_link_regex            links to leave alone (e.g. parking-ban notices)
  extra_documents            [{label, url}] PDFs to collect with this source even if the page doesn't link them
  max_documents_per_run      politeness cap (default 10); the rest are fetched on later runs
  max_pdf_mb                 size cap per PDF (default 40)

A PDF with almost no extractable text is a scan: it is stored with meta.scanned = true so it can be
OCR'd later; its text is not usable by the AI step until then.
"""
from __future__ import annotations

import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from .. import db
from ..config import Source
from ..runctx import RunContext
from ..textutil import extract_pdf, is_pdf, page_image_dir, sha256, write_raw

DOC_LINK_RE = r"/DocumentCenter/View/\d+"
_DOC_ID_RE = re.compile(r"/DocumentCenter/View/(\d+)")
_PAGE_RE = re.compile(r"^--- page \d+(?: \([^)]*\))? ---$", re.M)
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
        if source.options.get("fetch_documents") or source.options.get("extra_documents"):
            self._collect_documents(ctx, source, links)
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

    def _collect_documents(self, ctx: RunContext, source: Source, links: list[dict]) -> None:
        o = source.options
        docs = document_links(links if o.get("fetch_documents") else [], o.get("document_link_regex"),
                              o.get("skip_link_regex"), o.get("extra_documents") or [])
        budget = int(o.get("max_documents_per_run", 10))
        for d in docs:
            key = f"doc:{d['key']}"
            if db.get_state(ctx.conn, ctx.town.slug, source.id, key):
                continue  # documents in the Document Center are fixed per id; a new version gets a new id
            if budget <= 0:
                ctx.counts[f"{source.id}:documents_deferred"] += 1
                continue
            budget -= 1
            try:
                f = ctx.http.get(d["url"], max_bytes=int(o.get("max_pdf_mb", 40)) * 1024 * 1024)
            except Exception as e:  # noqa: BLE001 - one bad link must not stop the page
                if "too large" in str(e):  # remember it, so it isn't retried (and reported) every run
                    db.set_state(ctx.conn, ctx.town.slug, source.id, key, {"skipped": str(e), "url": d["url"]})
                    ctx.conn.commit()
                    ctx.item(source_id=source.id, kind="town_doc", status="skipped", url=d["url"],
                             title=f"{d['label']} (skipped: larger than max_pdf_mb)")
                else:
                    ctx.error(source.id, f"document fetch failed: {e}", d["url"])
                continue
            if not is_pdf(f.content_type, f.content):
                db.set_state(ctx.conn, ctx.town.slug, source.id, key, {"skipped": f.content_type, "url": d["url"]})
                ctx.conn.commit()
                continue
            h = sha256(f.content)
            pdf = extract_pdf(f.content, image_dir=page_image_dir(ctx.data_dir, ctx.town.slug, h),
                              high_value=bool(source.options.get("high_value")))
            body = pdf.text
            pages = len(pdf.pages) or 1
            words = len(_PAGE_RE.sub("", body).split())
            # Still too little text after OCR (or OCR not installed): keep it out of the AI inputs.
            scanned = words < 40 * pages
            path = write_raw(ctx.data_dir, ctx.town.slug, f"docs/{source.id}/{d['key']}_{h[:8]}.txt", body,
                             {"title": d["label"], "source_url": d["url"], "scanned": scanned})
            _, status = db.upsert_document(
                ctx.conn, ctx.town.slug, source_id=source.id, kind="town_doc", external_key=f"towndoc:{d['key']}:{h[:16]}",
                url=d["url"], content_hash=h, body="" if scanned else body, title=d["label"], content_type=f.content_type,
                bytes_=len(f.content), text_path=path,
                meta={"from_page": source.options["url"], "pages": pages, "scanned": scanned, "doc_id": d["key"],
                      **pdf.meta(ctx.data_dir)},
            )
            db.set_state(ctx.conn, ctx.town.slug, source.id, key, {"hash": h, "url": d["url"], "scanned": scanned})
            ctx.conn.commit()
            ctx.item(source_id=source.id, kind="town_doc", status=status, url=d["url"], path=path, chars=len(body),
                     title=d["label"] + (" (scanned: needs OCR)" if scanned else ""))


def document_links(links: list[dict], link_regex: str | None, skip_regex: str | None, extra: list[dict]) -> list[dict]:
    """Document links worth downloading, de-duplicated by Document Center id, with a readable label."""
    want = re.compile(link_regex or DOC_LINK_RE)
    skip = re.compile(skip_regex, re.I) if skip_regex else None
    out, seen = [], set()
    for l in [*extra, *links]:
        url = l["url"]
        if not want.search(url) or (skip and (skip.search(url) or skip.search(l.get("label", "")))):
            continue
        m = _DOC_ID_RE.search(url)
        key = m.group(1) if m else sha256(url)[:16]
        if key in seen:
            continue
        seen.add(key)
        out.append({"key": key, "url": url, "label": doc_label(l.get("label", ""), url)})
    return out


def doc_label(label: str, url: str) -> str:
    """The link text when it is a sensible title, else a title made from the URL slug."""
    label = re.sub(r"\s+", " ", label).strip()
    generic = re.fullmatch(r"(?i)(click )?(here|this|link|pdf|view|download|more)\W*", label) or label.lower().startswith("click here")
    if 3 <= len(label) <= 100 and not generic:
        return label
    label = "" if generic else label
    slug = url.rstrip("/").rsplit("/", 1)[-1]
    if slug.isdigit():
        return label[:100] or f"Document {slug}"
    slug = re.sub(r"(?i)pdf$", "", slug)
    return re.sub(r"[-_]+", " ", slug).strip() or label[:100]
