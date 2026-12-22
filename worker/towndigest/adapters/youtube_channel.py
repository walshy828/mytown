"""YouTube channel → meeting transcripts.

- Lists the channel's /streams (Select Board, Governance Study, Town Meeting) and /videos tabs, newest first.
- Board and date come from the title ("Select Board Meeting 12/2/26"); undated titles use the
  release/upload date.
- Captions often appear hours to days after a livestream, so videos without captions are retried
  on later runs for `caption_retry_days` before being marked "no captions".
- The same meeting is sometimes uploaded twice: both transcripts attach to the meeting, which is
  flagged `multiple-videos`.
- YouTube rate-limits by network, not by channel. A 429 puts every YouTube source of the town on a cool-down
  (source_state `_youtube` / `rate_limited`): 2 hours, then 6, then 24 if it keeps happening within two days.
  Until it ends the sources skip YouTube entirely (a run notice, not an error); queued videos wait their turn.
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

COOLDOWN_KEY = ("_youtube", "rate_limited")   # (source_id, key) in source_state, shared by the town's channels
COOLDOWN_HOURS = (2, 6, 24)                   # after the 1st, 2nd, 3rd+ rate limit within STRIKE_WINDOW
STRIKE_WINDOW = timedelta(hours=48)


def is_rate_limit(e: Exception) -> bool:
    return isinstance(e, CaptionsRateLimited) or "429" in str(e) or "Too Many Requests" in str(e)


def cooldown(conn, slug: str) -> dict | None:
    """The YouTube cool-down in force now, if any."""
    cd = db.get_state(conn, slug, *COOLDOWN_KEY)
    if cd and datetime.fromisoformat(cd["until"]) > datetime.now(timezone.utc):
        return cd
    return None


def start_cooldown(conn, slug: str, reason: str) -> dict:
    prev = db.get_state(conn, slug, *COOLDOWN_KEY)
    now = datetime.now(timezone.utc)
    recent = prev and now - datetime.fromisoformat(prev["at"]) < STRIKE_WINDOW + timedelta(hours=prev.get("hours", 0))
    strikes = (prev.get("strikes", 1) + 1) if recent else 1
    hours = COOLDOWN_HOURS[min(strikes, len(COOLDOWN_HOURS)) - 1]
    cd = {"until": (now + timedelta(hours=hours)).isoformat(), "at": now.isoformat(), "hours": hours,
          "strikes": strikes, "reason": reason[:300]}
    db.set_state(conn, slug, *COOLDOWN_KEY, cd)
    return cd


def _local(iso: str, tz: str) -> str:
    return datetime.fromisoformat(iso).astimezone(ZoneInfo(tz)).strftime("%a %b %-d, %-I:%M %p")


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
        # A custom run keeps to the chosen dates; the daily run widens the window by the channel's look-back.
        since = ctx.since if ctx.explicit_window else min(ctx.since, ctx.today - timedelta(days=lookback))
        until = ctx.until if ctx.explicit_window else None
        limit = max(int(o.get("list_limit", 60)), (ctx.today - since).days * 2)
        max_videos = int(o.get("max_videos_per_run", 40))
        retry_days = int(o.get("caption_retry_days", 10))
        gap = float(o.get("seconds_between_videos", 20))
        date_rx = o.get("title_date_regex")

        cd = cooldown(ctx.conn, ctx.town.slug)
        if cd:
            ctx.counts["youtube:cooling_down"] += 1
            ctx.notice(source.id, f"YouTube is rate-limiting this network; waiting until {_local(cd['until'], ctx.town.timezone)} "
                                  f"before asking again. Videos still to check wait for a later run.")
            return

        client = ctx.youtube or self.client_factory()
        try:
            listed = {}
            try:
                for tab in tabs:
                    ctx.step(f"Listing the channel's {tab} tab")
                    for v in client.list_tab(channel, tab, limit):
                        listed.setdefault(v.id, v)
            except Exception as e:  # noqa: BLE001
                if not is_rate_limit(e):
                    raise
                self._rate_limited(ctx, source, e, channel)
                return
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
                if t.meeting_date and t.meeting_date < since and (ctx.explicit_window or not st):
                    continue
                if until and t.meeting_date and t.meeting_date > until:
                    continue
                todo.append((v, t, st))
            ctx.counts["youtube:to_check"] = len(todo)

            batch = todo[:max_videos]
            for n, (v, t, st) in enumerate(batch):
                if ctx.should_stop():
                    ctx.counts["youtube:stopped_early"] = len(batch) - n
                    break
                ctx.step(f"Video {n + 1} of {len(batch)}: {v.title}")
                if n:
                    self.sleep(gap)
                try:
                    self._video(ctx, source, client, v, t, st, retry_days)
                    ctx.conn.commit()
                except Exception as e:  # noqa: BLE001
                    ctx.conn.rollback()
                    if is_rate_limit(e):
                        self._rate_limited(ctx, source, e, watch_url(v.id))
                        break
                    log.exception("video %s", v.id)
                    ctx.error(source.id, f"{type(e).__name__}: {e}", watch_url(v.id))
            if len(todo) > max_videos:
                ctx.counts["youtube:deferred"] = len(todo) - max_videos
        finally:
            if ctx.youtube is None and hasattr(client, "close"):
                client.close()

    def _rate_limited(self, ctx, source, e: Exception, url: str) -> None:
        cd = start_cooldown(ctx.conn, ctx.town.slug, str(e))
        ctx.conn.commit()
        ctx.counts["youtube:rate_limited"] += 1
        ctx.notice(source.id, f"YouTube answered 429 (too many requests). All YouTube sources pause for {cd['hours']} hours, "
                              f"until {_local(cd['until'], ctx.town.timezone)}; the videos still to check wait for a later run.", url)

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
            "SELECT count(*) AS n FROM documents WHERE meeting_id=%s AND kind='transcript' AND external_key<>%s "
            "AND source_id<>'enhanced-transcript'",   # a Whisper copy of this video is not another video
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
                  "caption_lang": d.caption_lang, "live_status": v.live_status,
                  **({"embeddable": d.embeddable} if d.embeddable is not None else {})},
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
