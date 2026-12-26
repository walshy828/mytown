"""Pictures that stand for a topic: renderings, photos, plans and maps (docs/topic-pictures-design.md, migration 0073).

A picture is either cut from a page of a stored document (page + box, so it links back to where it is printed) or uploaded by
an editor. The bytes live in `uploads`. Nothing found by a script or an agent is shown until an editor approves it at
Admin -> Topic pictures; what an editor adds is approved as it is added. A declined picture is never proposed again.

    python -m towndigest.topic_pictures --town X --find --topic ID [--doc N ...] [--fetch] --export DIR
        pages that look like a picture (rules, no AI): a JPEG of each and pictures-in.json to fill in
    python -m towndigest.topic_pictures --town X --validate FILE | --import FILE
        FILE: [{topic_id, doc, page, box, kind, caption, alt, credit, lead}]; box = [left, top, right, bottom] as fractions
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import tempfile
from pathlib import Path

from . import page_images, uploads
from .ai.cards import split_pages
from .topics import alias_map, resolve

KINDS = ("rendering", "photo", "plan", "map")
WIDTH = 1600                     # px of the stored picture: sharp full width, about 200-500 KB
MAX_PAGE_PX = 6000               # never draw a page wider than this to reach WIDTH
MIN_BOX = 0.15                   # a crop narrower or flatter than this share of the page is a mistake

# --- cutting a picture out of a page ---------------------------------------------------------------------------------


def parse_box(raw) -> list[float]:
    """[left, top, right, bottom] as fractions of the page; nothing = the whole page."""
    if not raw:
        return [0.0, 0.0, 1.0, 1.0]
    try:
        box = [float(x) for x in raw]
    except (TypeError, ValueError):
        box = []
    if len(box) != 4 or not (0 <= box[0] < box[2] <= 1 and 0 <= box[1] < box[3] <= 1):
        raise ValueError("the crop must be left, top, right, bottom as fractions of the page (0 to 1)")
    if box[2] - box[0] < MIN_BOX or box[3] - box[1] < MIN_BOX:
        raise ValueError("the crop leaves almost nothing of the page")
    return box


def cut(pdf: Path, page: int, box: list[float]) -> bytes:
    """The boxed part of one page as JPEG bytes."""
    _, w, h = page_images.render_page(pdf, page)
    full_w = min(MAX_PAGE_PX, round(WIDTH / (box[2] - box[0])))
    full_h = round(full_w * h / w)
    x, y = round(box[0] * full_w), round(box[1] * full_h)
    # One scale, given as render_page gives it: on a page stored turned, pdftoppm sets the width before it turns the page.
    scale = round(page_images.WIDTH * full_w / w)
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "p"
        r = subprocess.run(
            ["pdftoppm", "-f", str(page), "-l", str(page), "-singlefile", "-jpeg", "-jpegopt", "quality=85",
             "-scale-to-x", str(scale), "-scale-to-y", "-1", "-x", str(x), "-y", str(y),
             "-W", str(round(box[2] * full_w) - x), "-H", str(round(box[3] * full_h) - y), str(pdf), str(out)],
            capture_output=True, timeout=120)
        jpg = out.with_suffix(".jpg")
        if r.returncode or not jpg.exists():
            raise ValueError(f"couldn't draw page {page}: {r.stderr.decode(errors='replace')[:200]}")
        return jpg.read_bytes()


# --- checks ------------------------------------------------------------------------------------------------------------

_NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")


def _numbers(text: str) -> set[str]:
    return {n.replace(",", "").rstrip(".") for n in _NUMBER.findall(text or "")}


def check(conn, town_slug: str, item: dict) -> list[str]:
    """Problems with one picture's words and source (empty = fine)."""
    out = []
    tid = resolve(alias_map(conn, town_slug), str(item.get("topic_id") or ""))
    if not conn.execute("SELECT 1 FROM topics WHERE town_slug=%s AND topic_id=%s", (town_slug, tid)).fetchone():
        out.append(f"no topic {item.get('topic_id')}")
    if item.get("kind") not in KINDS:
        out.append(f"kind must be one of {', '.join(KINDS)}")
    caption, alt, credit = (str(item.get(k) or "").strip() for k in ("caption", "alt", "credit"))
    if not 10 <= len(caption) <= 300:
        out.append("write a caption of 10 to 300 characters")
    if not 20 <= len(alt) <= 1000:
        out.append("describe the picture for people who can't see it (alt text, at least a sentence)")
    if not 3 <= len(credit) <= 300:
        out.append("say whose picture it is")
    if item.get("doc"):
        d = conn.execute("SELECT body FROM documents WHERE town_slug=%s AND id=%s", (town_slug, int(item["doc"]))).fetchone()
        if d is None:
            return [*out, f"no document {item['doc']}"]
        pages = split_pages(d["body"] or "")
        if not item.get("page") or (pages and int(item["page"]) not in pages):
            out.append(f"document {item['doc']} has no page {item.get('page')}")
        # A figure in a caption is a claim like any other: the document has to print it. Small counts are what you can see.
        printed = _numbers(d["body"] or "")
        loose = [n for n in sorted(_numbers(caption)) if len(n.replace(".", "")) >= 3 and n not in printed]
        if loose:
            out.append(f"not printed in document {item['doc']}: {', '.join(loose)}")
        try:
            parse_box(item.get("box"))
        except ValueError as e:
            out.append(str(e))
    return out


# --- storing -----------------------------------------------------------------------------------------------------------


def _picture(conn, town_slug: str, data_dir: Path, item: dict, author: str, cutter) -> int:
    """The upload id of this item's picture: cut from its page, or the file the editor sent."""
    if item.get("doc"):
        doc = conn.execute("SELECT id, url, content_hash, meta FROM documents WHERE town_slug=%s AND id=%s",
                           (town_slug, int(item["doc"]))).fetchone()
        pdf = page_images.find_pdf(conn, data_dir, town_slug, doc)
        data = cutter(pdf, int(item["page"]), parse_box(item.get("box")))
        if len(data) > uploads.MAX_BYTES:
            raise ValueError("the picture came out over 5 MB; crop it closer")
        return uploads.store(conn, town_slug, (data, *uploads.image_info(data)),
                             filename=f"document-{doc['id']}-page-{item['page']}.jpg", author=author)
    up = item.get("upload")
    if not up:
        raise ValueError("choose a picture to upload, or give the document page it is on")
    return uploads.store(conn, town_slug, uploads.decode(up), filename=up.get("name"), author=author)


def add(conn, town_slug: str, data_dir: Path, item: dict, *, author: str, approved: bool, cutter=cut) -> dict:
    """Store one picture: proposed (a script or agent found it), or approved (an editor added it)."""
    if not author.strip():
        raise ValueError("author is required")
    if problems := check(conn, town_slug, item):
        raise ValueError("; ".join(problems))
    tid = resolve(alias_map(conn, town_slug), str(item["topic_id"]))
    upload_id = _picture(conn, town_slug, data_dir, item, author, cutter)
    lead = bool(item.get("lead"))
    if approved and lead:
        _clear_lead(conn, town_slug, tid)
    row = conn.execute(
        """INSERT INTO topic_pictures (town_slug, topic_id, upload_id, document_id, page, kind, caption, alt, credit, is_lead,
                                       status, proposed_by, reviewed_by, reviewed_at, position)
           VALUES (%(town)s,%(tid)s,%(up)s,%(doc)s,%(page)s,%(kind)s,%(caption)s,%(alt)s,%(credit)s,%(lead)s,%(status)s,%(who)s,
                   CASE WHEN %(ok)s THEN %(who)s END, CASE WHEN %(ok)s THEN now() END,
                   (SELECT coalesce(max(position), 0) + 1 FROM topic_pictures WHERE town_slug=%(town)s AND topic_id=%(tid)s))
           ON CONFLICT (town_slug, topic_id, upload_id) DO NOTHING RETURNING id""",
        {"town": town_slug, "tid": tid, "up": upload_id, "doc": int(item["doc"]) if item.get("doc") else None,
         "page": int(item["page"]) if item.get("doc") else None, "kind": item["kind"], "caption": item["caption"].strip(),
         "alt": item["alt"].strip(), "credit": item["credit"].strip(), "lead": lead, "ok": approved,
         "status": "approved" if approved else "proposed", "who": author}).fetchone()
    if row is None:
        conn.rollback()
        if approved:
            raise ValueError("this topic already has that picture: look under Waiting, On the site or Declined")
        return {"id": None, "topic_id": tid, "kept": True}
    conn.commit()
    return {"id": row["id"], "topic_id": tid}


def _clear_lead(conn, town_slug: str, topic_id: str) -> None:
    conn.execute("UPDATE topic_pictures SET is_lead=false WHERE town_slug=%s AND topic_id=%s AND is_lead AND status='approved'",
                 (town_slug, topic_id))


def decide(conn, town_slug: str, item: dict, *, by: str) -> dict:
    """An editor approves (with any changed words) or declines one picture; also how one on the site is changed or taken down."""
    if not by.strip():
        raise ValueError("author is required")
    status = item.get("status")
    if status not in ("approved", "declined"):
        raise ValueError("status must be approved or declined")
    row = conn.execute("SELECT * FROM topic_pictures WHERE town_slug=%s AND id=%s", (town_slug, int(item.get("id") or 0))).fetchone()
    if row is None:
        raise ValueError(f"no picture {item.get('id')}")
    if status == "declined":
        conn.execute("""UPDATE topic_pictures SET status='declined', is_lead=false, reviewed_by=%s, reviewed_at=now()
                         WHERE id=%s""", (by, row["id"]))
    else:
        new = {k: str(item[k]).strip() if item.get(k) is not None else row[k] for k in ("kind", "caption", "alt", "credit")}
        if problems := check(conn, town_slug, {**new, "topic_id": row["topic_id"], "doc": row["document_id"], "page": row["page"]}):
            raise ValueError("; ".join(problems))
        lead = bool(item.get("lead"))
        if lead:
            _clear_lead(conn, town_slug, row["topic_id"])
        conn.execute("""UPDATE topic_pictures SET status='approved', kind=%s, caption=%s, alt=%s, credit=%s, is_lead=%s,
                               reviewed_by=%s, reviewed_at=now() WHERE id=%s""",
                     (new["kind"], new["caption"], new["alt"], new["credit"], lead, by, row["id"]))
    conn.commit()
    return {"id": row["id"], "topic_id": row["topic_id"], "status": status}


def move(conn, town_slug: str, from_topic: str, to_topic: str) -> None:
    """Topic merge: pictures go with the evidence; the topic they join keeps its own lead."""
    conn.execute("""DELETE FROM topic_pictures a WHERE a.town_slug=%s AND a.topic_id=%s AND EXISTS (
                      SELECT 1 FROM topic_pictures b WHERE b.town_slug=a.town_slug AND b.topic_id=%s AND b.upload_id=a.upload_id)""",
                 (town_slug, from_topic, to_topic))
    conn.execute("""UPDATE topic_pictures SET topic_id=%(to)s, is_lead = is_lead AND NOT EXISTS (
                        SELECT 1 FROM topic_pictures b WHERE b.town_slug=%(town)s AND b.topic_id=%(to)s AND b.is_lead)
                     WHERE town_slug=%(town)s AND topic_id=%(from)s""", {"town": town_slug, "from": from_topic, "to": to_topic})


# --- finding pages that are pictures ---------------------------------------------------------------------------------

_SAYS_PICTURE = re.compile(r"\b(render(?:ing|ed)|perspective|aerial|artist|elevations?|streetscape|bird'?s.eye|existing conditions|"
                           r"site plan|landscape plan|photo(?:graph)?s?|view (?:from|of)|concept)\b", re.I)
MIN_PX = 900                     # a picture narrower than this is a logo or a thumbnail
MAX_WORDS = 120                  # more text than this and the page is a page, not a picture


def picture_pages(listing: str, pages: dict[int, str]) -> list[dict]:
    """Pages worth a look, best first, from `pdfimages -list` output and the page texts."""
    biggest: dict[int, tuple[int, int]] = {}
    for line in listing.splitlines()[2:]:
        c = line.split()
        if len(c) < 5 or c[2] != "image":
            continue
        page, w, h = int(c[0]), int(c[3]), int(c[4])
        if w >= MIN_PX and 1.2 <= w / max(h, 1) <= 3 and w * h > biggest.get(page, (0, 0))[0] * biggest.get(page, (0, 0))[1]:
            biggest[page] = (w, h)
    out = []
    for page, (w, h) in biggest.items():
        text = pages.get(page, "")
        words = len(re.findall(r"[A-Za-z]{3,}", text))
        says = sorted({m.lower() for m in _SAYS_PICTURE.findall(text)})
        if words > MAX_WORDS and not says:
            continue
        out.append({"page": page, "width": w, "height": h, "says": says, "score": 3 * len(says) + (words <= MAX_WORDS) * 2 + (w >= 1600)})
    return sorted(out, key=lambda r: (-r["score"], r["page"]))


def find(conn, town_slug: str, data_dir: Path, topic_id: str, out_dir: Path, *, docs: list[int] | None = None, fetch: bool = False,
         per_doc: int = 12) -> list[dict]:
    """Draw the likely picture pages of a topic's documents and write pictures-in.json. Without fetch, only PDFs we keep."""
    rows = conn.execute(
        """SELECT d.id, d.title, d.url, d.content_hash, d.meta, d.body FROM documents d
            WHERE d.town_slug=%s AND CASE WHEN %s::bigint[] IS NOT NULL THEN d.id = ANY(%s::bigint[]) ELSE d.id IN (
              SELECT document_id FROM topic_mentions WHERE town_slug=%s AND topic_id=%s AND status='accepted') END
              AND d.kind NOT IN ('transcript', 'news', 'town_post', 'school_post') ORDER BY d.id DESC""",
        (town_slug, docs, docs, town_slug, topic_id)).fetchall()
    out_dir.mkdir(parents=True, exist_ok=True)
    found = []
    for d in rows:
        try:
            pdf = page_images.find_pdf(conn, data_dir, town_slug, d, fetch=fetch)
        except ValueError as e:
            print(f"skipped document {d['id']}: {e}")
            continue
        r = subprocess.run(["pdfimages", "-list", str(pdf)], capture_output=True, text=True, timeout=300)
        for c in picture_pages(r.stdout, split_pages(d["body"] or ""))[:per_doc]:
            name = f"picture-{d['id']}-{c['page']}.jpg"
            (out_dir / name).write_bytes(page_images.render_page(pdf, c["page"])[0])
            found.append({"topic_id": topic_id, "doc": d["id"], "page": c["page"], "box": [0, 0, 1, 1], "kind": "", "caption": "", "alt": "",
                          "credit": "", "lead": False, "_look_at": name, "_title": d["title"], "_page_says": c["says"]})
    (out_dir / "pictures-in.json").write_text(json.dumps(found, indent=1, ensure_ascii=False))
    return found


def main(argv: list[str] | None = None) -> int:
    from . import db
    from .config import Settings

    ap = argparse.ArgumentParser(prog="python -m towndigest.topic_pictures", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--town", required=True)
    ap.add_argument("--topic")
    ap.add_argument("--doc", type=int, nargs="*")
    ap.add_argument("--find", action="store_true")
    ap.add_argument("--fetch", action="store_true", help="download PDFs we don't keep, at the town site's pace")
    ap.add_argument("--export", type=Path)
    ap.add_argument("--validate", type=Path)
    ap.add_argument("--import", dest="imp", type=Path)
    ap.add_argument("--by", default="agent")
    a = ap.parse_args(argv)
    s = Settings.from_env()
    with db.connect(s.database_url) as conn:
        if a.find:
            if not (a.topic and a.export):
                ap.error("--find needs --topic and --export DIR")
            got = find(conn, a.town, s.data_dir, a.topic, a.export, docs=a.doc or None, fetch=a.fetch)
            print(f"{len(got)} pages to look at in {a.export}")
            return 0
        path = a.validate or a.imp
        if not path:
            ap.error("give --find, --validate FILE or --import FILE")
        items = json.loads(path.read_text())
        bad = [(i, p) for i, it in enumerate(items) for p in check(conn, a.town, it)]
        for i, p in bad:
            print(f"#{i + 1} (doc {items[i].get('doc')} p {items[i].get('page')}): {p}")
        if bad:
            return 1
        if a.validate:
            print(f"OK: {len(items)} pictures")
            return 0
        for it in items:
            out = add(conn, a.town, s.data_dir, it, author=a.by, approved=False)
            print(f"doc {it.get('doc')} p {it.get('page')}: " + ("already there" if out.get("kept") else f"waiting for review (#{out['id']})"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
