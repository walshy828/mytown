"""YouTube channel → meeting transcripts.

- Lists the channel's /streams (Select Board, Governance Study, Town Meeting) and /videos tabs, newest first.
- Board and date come from the title ("Select Board Meeting 12/2/26"); undated titles use the
  release/upload date.
- Captions often appear hours to days after a livestream, so videos without captions are retried
  on later runs for `caption_retry_days` before being marked "no captions".
- The same meeting is sometimes uploaded twice: both transcripts attach to the meeting, which is
  flagged `multiple-videos`.
- The queue: every video a listing finds and doesn't get to is saved (source_state `yt:<id>`, status `queued`),
  so a rate limit or the per-run cap never loses one, however old it is. The scheduler takes a few of them at a time
  (`scheduler.drain_youtube`), newest of the most important boards first, without listing the channel again.
- Pausing, pacing and the order of the queue are in `youtube_queue`; every answer is logged in `youtube_log`.
- A deep listing (a backfill's dates) is dozens of requests, and the bot check tended to come right after one. So a run
  that lists deep only fills the queue, and the same dates are not listed deep again for a week.
"""
from __future__ import annotations

import logging
import random
import re
import time
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from .. import db
from .. import youtube_queue as yq
from ..boards import board_from_rules, clean_board_name, resolve_board, slugify
from ..config import Source
from ..runctx import RunContext
from ..textutil import sha256, write_raw
from ..transcripts import json3_to_transcript, parse_title, watch_url
from ..youtube import CaptionsRateLimited, ListedVideo, VideoDetails, YtDlpClient
from ..youtube_queue import cooldown, rank_waiting, waiting

log = logging.getLogger(__name__)

# How YouTube says "slow down": a 429, the bot check, or (yt-dlp wiki) the guest session's hourly limit.
_LIMITED = ("429", "Too Many Requests", "not a bot", "content isn't available, try again later", "captcha challenge")
_NOT_YET = ("live event will begin", "Premieres in", "Premiere will begin")

LIST_DEEP = 120                       # listing more than this per tab is a deep listing
RELIST_AFTER = timedelta(days=7)      # how long a deep listing covers its dates


def is_rate_limit(e: Exception) -> bool:
    return isinstance(e, CaptionsRateLimited) or any(s in str(e).replace("\u2019", "'") for s in _LIMITED)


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
        ctx.step("Waiting for its turn to ask YouTube")
        with yq.one_at_a_time(ctx.conn, ctx.town.slug):
            (self._drain if ctx.drain else self._collect)(ctx, source)

    def _collect(self, ctx: RunContext, source: Source) -> None:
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
        gap = float(o.get("seconds_between_videos", 30))
        date_rx = o.get("title_date_regex")

        cd = cooldown(ctx.conn, ctx.town.slug)
        if cd:
            ctx.counts["youtube:cooling_down"] += 1
            ctx.notice(source.id, f"YouTube is rate-limiting this network; waiting until {_local(cd['until'], ctx.town.timezone)} "
                                  f"before asking again. Videos still to check wait for a later run.")
            return

        # Listed this far back within the week: the queue already has those videos, so look only for new ones.
        rules = [skip_rx.pattern, include_rx and include_rx.pattern, exclude_rx and exclude_rx.pattern]
        deep = limit > LIST_DEEP
        if deep and self._covered(ctx, source, since, until, rules):
            deep, limit = False, min(limit, int(o.get("list_limit", 60)))
            ctx.counts["youtube:already_listed"] += 1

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
            yq.log_event(ctx.conn, ctx.town.slug, source.id, "listed", detail=f"{len(listed)} videos listed")
            ctx.counts["youtube:listed"] = len(listed)

            todo = []
            for v in listed.values():
                if skip_rx.search(v.title.strip()):
                    continue
                if (include_rx and not include_rx.search(v.title)) or (exclude_rx and exclude_rx.search(v.title)):
                    continue
                st = db.get_state(ctx.conn, ctx.town.slug, source.id, f"yt:{v.id}")
                if st and (st.get("status") in yq.DONE or st.get("retry_at", "") > datetime.now(timezone.utc).isoformat()):
                    continue
                t = parse_title(v.title, ctx.town.name, date_rx)
                if t.meeting_date and t.meeting_date < since and (ctx.explicit_window or not st):
                    continue
                # A title with no date says nothing about the window; the listing's rough upload date does.
                if not st and not t.meeting_date and v.timestamp and \
                        datetime.fromtimestamp(v.timestamp, tz=timezone.utc).date() < since:
                    continue
                if until and t.meeting_date and t.meeting_date > until:
                    continue
                todo.append((v, t, st))
            ctx.counts["youtube:to_check"] = len(todo)

            # Saved before any is fetched: whatever this run doesn't reach, the queue will.
            for v, t, st in todo:
                if not st:
                    db.set_state(ctx.conn, ctx.town.slug, source.id, f"yt:{v.id}", {
                        "status": "queued", "first_seen": ctx.today.isoformat(), "title": v.title,
                        "meeting_date": t.meeting_date.isoformat() if t.meeting_date else None,
                        "live_status": v.live_status})
            if deep:
                db.set_state(ctx.conn, ctx.town.slug, source.id, "listed", {
                    "at": datetime.now(timezone.utc).isoformat(), "since": since.isoformat(),
                    "until": until.isoformat() if until and until < ctx.today else None, "rules": rules})
            ctx.conn.commit()

            full = int(o.get("queue_batch", yq.QUEUE_BATCH))
            size = yq.batch_size(ctx.conn, ctx.town.slug, full)
            take = 0 if deep else max_videos if size >= full else min(size, max_videos)
            self._fetch(ctx, source, client, todo[:take], gap, retry_days)
            if len(todo) > take:
                ctx.counts["youtube:deferred"] = len(todo) - take
        finally:
            if ctx.youtube is None and hasattr(client, "close"):
                client.close()

    def _covered(self, ctx, source, since: date, until: date | None, rules: list) -> bool:
        done = db.get_state(ctx.conn, ctx.town.slug, source.id, "listed")
        if not done or done["rules"] != rules or date.fromisoformat(done["since"]) > since:
            return False
        if datetime.now(timezone.utc) - datetime.fromisoformat(done["at"]) > RELIST_AFTER:
            return False
        return done["until"] is None or (until is not None and until <= date.fromisoformat(done["until"]))

    def _drain(self, ctx: RunContext, source: Source) -> None:
        """A few videos from the queue. No channel listing: the titles were saved when they were queued."""
        o = source.options
        self._rules = o.get("board_rules") or []
        if cooldown(ctx.conn, ctx.town.slug):
            ctx.counts["youtube:cooling_down"] += 1
            return
        mine = [r for r in rank_waiting(ctx.conn, ctx.town, waiting(ctx.conn, ctx.town.slug)) if r["source_id"] == source.id]
        batch = []
        for r in mine[: yq.batch_size(ctx.conn, ctx.town.slug, int(o.get("queue_batch", yq.QUEUE_BATCH)))]:
            st = r["value"]
            v = ListedVideo(r["video_id"], st.get("title") or "", None, st.get("live_status"))
            batch.append((v, parse_title(v.title, ctx.town.name, o.get("title_date_regex")), st))
        client = ctx.youtube or self.client_factory()
        try:
            self._fetch(ctx, source, client, batch, float(o.get("seconds_between_videos", 30)),
                        int(o.get("caption_retry_days", 10)))
        finally:
            if ctx.youtube is None and hasattr(client, "close"):
                client.close()
        ctx.counts["youtube:still_queued"] = sum(r["source_id"] == source.id for r in waiting(ctx.conn, ctx.town.slug))

    def _fetch(self, ctx, source, client, batch, gap: float, retry_days: int) -> None:
        slug, answered = ctx.town.slug, 0
        for n, (v, t, st) in enumerate(batch):
            if ctx.should_stop():
                ctx.counts["youtube:stopped_early"] = len(batch) - n
                break
            ctx.step(f"Video {n + 1} of {len(batch)}: {v.title}")
            if n:
                self.sleep(gap * random.uniform(0.7, 1.5))
            try:
                self._video(ctx, source, client, v, t, st, retry_days)
                answered += 1
                ctx.conn.commit()
            except Exception as e:  # noqa: BLE001
                ctx.conn.rollback()
                if isinstance(e, CaptionsRateLimited) and not yq.captions_refused(ctx.conn, slug, source.id, v.id, v.title, str(e)):
                    ctx.conn.commit()
                    ctx.counts["youtube:captions_refused"] += 1
                    ctx.notice(source.id, "YouTube refused this video's captions (429). It is set aside for a day; the others go on.",
                               watch_url(v.id))
                    continue
                if is_rate_limit(e):
                    self._rate_limited(ctx, source, e, watch_url(v.id), v)
                    return
                if any(s in str(e) for s in _NOT_YET):
                    self._not_yet(ctx, source, v, st)
                    answered += 1
                    continue
                log.exception("video %s", v.id)
                ctx.error(source.id, f"{type(e).__name__}: {e}", watch_url(v.id))
                self._failed(ctx, source, v, e)
        if answered:
            yq.clean_batch(ctx.conn, slug, int(source.options.get("queue_batch", yq.QUEUE_BATCH)))
            ctx.conn.commit()

    def _not_yet(self, ctx, source, v, st) -> None:
        """A livestream or premiere that hasn't started: ask again tomorrow, not an error."""
        reason = "Hasn't started yet"
        old = st or db.get_state(ctx.conn, ctx.town.slug, source.id, f"yt:{v.id}") or {"first_seen": ctx.today.isoformat(), "title": v.title}
        db.set_state(ctx.conn, ctx.town.slug, source.id, f"yt:{v.id}",
                     {**old, "status": "pending", "reason": reason, "checked_at": datetime.now(timezone.utc).isoformat()})
        yq.log_event(ctx.conn, ctx.town.slug, source.id, "pending", video_id=v.id, title=v.title, detail=reason)
        ctx.counts["transcript:pending"] += 1
        ctx.conn.commit()

    def _failed(self, ctx, source, v, e: Exception) -> None:
        yq.log_event(ctx.conn, ctx.town.slug, source.id, "error", video_id=v.id, title=v.title, detail=str(e))
        st = db.get_state(ctx.conn, ctx.town.slug, source.id, f"yt:{v.id}")
        if st:
            st["attempts"] = st.get("attempts", 0) + 1
            st["reason"] = str(e)[:300]
            if st["attempts"] >= yq.MAX_ATTEMPTS:
                st["status"] = "failed"
            db.set_state(ctx.conn, ctx.town.slug, source.id, f"yt:{v.id}", st)
        ctx.conn.commit()

    def _rate_limited(self, ctx, source, e: Exception, url: str, v=None) -> None:
        cd = yq.start_cooldown(ctx.conn, ctx.town.slug, str(e), source_id=source.id, video_id=v and v.id, title=v and v.title)
        ctx.conn.commit()
        ctx.counts["youtube:rate_limited"] += 1
        ctx.notice(source.id, f"YouTube asked us to slow down (429 or bot check). All YouTube sources pause for {cd['hours']} hours, "
                              f"until {_local(cd['until'], ctx.town.timezone)}; the videos still to check wait for a later run.", url)

    def _video(self, ctx, source, client, v, t, st, retry_days) -> None:
        d = client.details(v.id)
        meeting_date = t.meeting_date or _detail_date(d, ctx.town.timezone)
        key = f"yt:{v.id}"
        first_seen = (st or {}).get("first_seen", ctx.today.isoformat())

        if not d.caption_url:
            # Captions show up within days of the upload or not at all: an old video won't grow them while we wait.
            uploaded = datetime.strptime(d.upload_date, "%Y%m%d").date() if d.upload_date else None
            newest = max((x for x in (meeting_date, uploaded) if x), default=None)
            waited = (ctx.today - date.fromisoformat(first_seen)).days
            old = waited >= retry_days or (newest is not None and (ctx.today - newest).days >= retry_days)
            status = "no_captions" if old and not d.captions_withheld else "pending"
            reason = ("It has captions, but YouTube isn't giving them out right now" if d.captions_withheld
                      else "YouTube made no captions for it" if old else "No captions yet")
            db.set_state(ctx.conn, ctx.town.slug, source.id, key, {
                "status": status, "first_seen": first_seen, "title": v.title, "reason": reason,
                "meeting_date": meeting_date.isoformat() if meeting_date else None,
                "checked_at": datetime.now(timezone.utc).isoformat(), "live_status": v.live_status,
            })
            yq.log_event(ctx.conn, ctx.town.slug, source.id, status, video_id=v.id, title=v.title, detail=reason)
            ctx.counts[f"transcript:{status}"] += 1
            if status == "no_captions":
                self._attach_meeting(ctx, t, meeting_date, v)   # still list the video on the meeting
            return

        data = client.caption_json3(d.caption_url)
        yq.captions_answered(ctx.conn, ctx.town.slug)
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
        yq.log_event(ctx.conn, ctx.town.slug, source.id, "fetched", video_id=v.id, title=d.title or v.title,
                     detail=f"{len(body):,} characters")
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
