"""YouTube channel → meeting transcripts.

- Lists the channel's /streams (Select Board, Governance Study, Town Meeting) and /videos tabs, newest first.
- Board and date come from the title ("Select Board Meeting 12/2/26"); undated titles use the
  release/upload date.
- Captions often appear hours to days after a livestream, so videos without captions are retried
  on later runs for `caption_retry_days` before being marked "no captions".
- The same meeting is sometimes uploaded twice: both transcripts attach to the meeting, which is
  flagged `multiple-videos`.
"""
from __future__ import annotations

import logging
import re
import time
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from .. import db
from ..boards import board_from_rules, clean_board_name, resolve_board, slugify
from ..config import Source
from ..runctx import RunContext
from ..textutil import sha256, write_raw
from ..transcripts import json3_to_transcript, parse_title, watch_url
from ..youtube import CaptionsRateLimited, VideoDetails, YtDlpClient

log = logging.getLogger(__name__)


def _detail_date(d: VideoDetails, tz: str) -> date | None:
    """Meeting date from the stream start time, in the town's timezone (evening meetings cross UTC midnight)."""
    if d.release_timestamp:
        return datetime.fromtimestamp(d.release_timestamp, tz=ZoneInfo(tz)).date()
    if d.upload_date:
        return datetime.strptime(d.upload_date, "%Y%m%d").date()
    return None


class YouTubeChannelAdapter:
    type = "youtube_channel"

    def __init__(self, client_factory=YtDlpClient, sleep=time.sleep):
        self.client_factory = client_factory
        self.sleep = sleep

    def collect(self, ctx: RunContext, source: Source) -> None:
        o = source.options
        channel = o["channel_url"]
        tabs = o.get("tabs", ["streams", "videos"])
        skip_rx = re.compile(o.get("skip_title_regex", r"^test$"), re.I)
        # Shared channels (local cable access) post more than meetings: keep only matching titles.
        include_rx = re.compile(o["include_title_regex"], re.I) if o.get("include_title_regex") else None
        exclude_rx = re.compile(o["exclude_title_regex"], re.I) if o.get("exclude_title_regex") else None
        self._rules = o.get("board_rules") or []
        lookback = int(o.get("lookback_days", 45))      # uploads can lag the meeting by weeks
        since = min(ctx.since, ctx.today - timedelta(days=lookback))
        limit = max(int(o.get("list_limit", 60)), (ctx.today - since).days * 2)
        max_videos = int(o.get("max_videos_per_run", 40))
        retry_days = int(o.get("caption_retry_days", 10))
        gap = float(o.get("seconds_between_videos", 20))
        date_rx = o.get("title_date_regex")

        client = ctx.youtube or self.client_factory()
        try:
            listed = {}
            for tab in tabs:
                for v in client.list_tab(channel, tab, limit):
                    listed.setdefault(v.id, v)
            ctx.counts["youtube:listed"] = len(listed)

            todo = []
            for v in listed.values():
                if skip_rx.search(v.title.strip()):
                    continue
                if (include_rx and not include_rx.search(v.title)) or (exclude_rx and exclude_rx.search(v.title)):
                    continue
                st = db.get_state(ctx.conn, ctx.town.slug, source.id, f"yt:{v.id}")
                if st and st.get("status") in ("ok", "no_captions"):
                    continue
                t = parse_title(v.title, ctx.town.name, date_rx)
                if t.meeting_date and t.meeting_date < since and not st:
                    continue
                todo.append((v, t, st))
            ctx.counts["youtube:to_check"] = len(todo)

            for n, (v, t, st) in enumerate(todo[:max_videos]):
                if n:
                    self.sleep(gap)
                try:
                    self._video(ctx, source, client, v, t, st, retry_days)
                    ctx.conn.commit()
                except CaptionsRateLimited as e:
                    ctx.conn.rollback()
                    ctx.error(source.id, f"YouTube rate limit (429); stopping, will retry next run: {e}", watch_url(v.id))
                    break
                except Exception as e:  # noqa: BLE001
                    ctx.conn.rollback()
                    log.exception("video %s", v.id)
                    ctx.error(source.id, f"{type(e).__name__}: {e}", watch_url(v.id))
            if len(todo) > max_videos:
                ctx.counts["youtube:deferred"] = len(todo) - max_videos
        finally:
            if ctx.youtube is None and hasattr(client, "close"):
                client.close()

    def _video(self, ctx, source, client, v, t, st, retry_days) -> None:
        d = client.details(v.id)
        meeting_date = t.meeting_date or _detail_date(d, ctx.town.timezone)
        key = f"yt:{v.id}"
        first_seen = (st or {}).get("first_seen", ctx.today.isoformat())

        if not d.caption_url:
            age = (ctx.today - date.fromisoformat(first_seen)).days
            status = "no_captions" if age >= retry_days else "pending"
            db.set_state(ctx.conn, ctx.town.slug, source.id, key, {
                "status": status, "first_seen": first_seen, "title": v.title,
                "meeting_date": meeting_date.isoformat() if meeting_date else None,
            })
            ctx.counts[f"transcript:{status}"] += 1
            if status == "no_captions":
                self._attach_meeting(ctx, t, meeting_date, v)   # still list the video on the meeting
            return

        data = client.caption_json3(d.caption_url)
        body = json3_to_transcript(data)
        if len(body) < 200:
            ctx.counts["transcript:too_short"] += 1
        meeting_id, board_name, board_slug = self._attach_meeting(ctx, t, meeting_date, v)

        others = ctx.conn.execute(
            "SELECT count(*) AS n FROM documents WHERE meeting_id=%s AND kind='transcript' AND external_key<>%s",
            (meeting_id, key),
        ).fetchone()["n"] if meeting_id else 0
        if others:
            ctx.conn.execute("UPDATE meetings SET flags = array_append(flags, 'multiple-videos') "
                             "WHERE id=%s AND NOT ('multiple-videos' = ANY(flags))", (meeting_id,))

        url = watch_url(v.id)
        rel = f"youtube/{meeting_date.isoformat() if meeting_date else 'undated'}_{board_slug}_{v.id}.md"
        header = {
            "title": d.title or v.title, "board": board_name,
            "meeting_date": meeting_date, "video_url": url, "duration_s": d.duration,
            "captions": f"{d.caption_kind} ({d.caption_lang})",
            "note": "Auto-captions misspell names; check against the agenda." if d.caption_kind == "auto" else None,
        }
        path = write_raw(ctx.data_dir, ctx.town.slug, rel, body, header)
        published = datetime.fromtimestamp(d.release_timestamp, tz=timezone.utc) if d.release_timestamp else None
        _, status = db.upsert_document(
            ctx.conn, ctx.town.slug, source_id=source.id, kind="transcript", external_key=key, url=url,
            content_hash=sha256(body), body=body, title=d.title or v.title, meeting_id=meeting_id,
            published_at=published, content_type="text/plain", text_path=path,
            meta={"video_id": v.id, "duration_s": d.duration, "caption_kind": d.caption_kind,
                  "caption_lang": d.caption_lang, "live_status": v.live_status},
        )
        db.set_state(ctx.conn, ctx.town.slug, source.id, key, {
            "status": "ok", "first_seen": first_seen, "title": v.title,
            "meeting_date": meeting_date.isoformat() if meeting_date else None,
        })
        ctx.item(source_id=source.id, kind="transcript", status=status, title=d.title or v.title, url=url,
                 meeting_date=meeting_date, board=board_name, path=path, chars=len(body))

    def _attach_meeting(self, ctx, t, meeting_date, v):
        boards = db.board_index(ctx.conn, ctx.town.slug)
        board_id = board_from_rules(getattr(self, "_rules", None), v.title, boards) or resolve_board(boards, t.board_raw)
        if board_id is None:
            name = clean_board_name(t.board_raw) or t.board_raw or "Unknown"
            board_id = db.ensure_board(ctx.conn, ctx.town.slug, slugify(name), name)
        b = ctx.conn.execute("SELECT slug, name FROM boards WHERE id=%s", (board_id,)).fetchone()
        if meeting_date is None:
            return None, b["name"], b["slug"]
        mid = db.upsert_meeting(ctx.conn, ctx.town.slug, board_id, meeting_date, title=None,
                                status="held", flags=[], video_urls=[watch_url(v.id)], source_refs={})
        return mid, b["name"], b["slug"]
