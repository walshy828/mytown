"""The YouTube queue: what waits, in what order, how fast, and when to stop asking. No network here.

State lives in `source_state`: `yt:<video id>` per video (on its channel's source), and two rows shared by the town's
channels under `_youtube` (YouTube limits by network, not by channel): `rate_limited` (the cool-down) and `pace`.
History is in `youtube_log`. Admin → YouTube reads `status` and calls `act`.

How it slows down and speeds up again:
- A bot check, or caption refusals (429) on two different videos in a row, pauses every channel: 2 hours, then 4, 8, 12.
- One video whose captions are refused is only set aside for a day: some videos answer 429 whoever asks, and one of
  those must not stop the rest.
- After a pause the next batch is a single video. Each clean batch doubles the next one, back up to the full size; a
  full-size clean batch also forgets the earlier pauses.
"""
from __future__ import annotations

from collections import Counter
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone

from . import db
from .boards import board_from_rules, resolve_board
from .transcripts import parse_title, watch_url

COOLDOWN_KEY = ("_youtube", "rate_limited")   # (source_id, key) in source_state, shared by the town's channels
PACE_KEY = ("_youtube", "pace")
COOLDOWN_HOURS = (2, 4, 8, 12)                # after the 1st, 2nd, 3rd, 4th+ pause without a full clean batch between
STRIKE_WINDOW = timedelta(hours=48)

QUEUE_EVERY_MIN = 20     # between queue runs: at most 18 videos an hour
QUEUE_BATCH = 6          # videos per queue run (source option `queue_batch`)
MAX_ATTEMPTS = 3         # a video that fails this often (not a rate limit) is set aside
MAX_REFUSALS = 3         # so is one whose captions YouTube refuses on this many separate days
REFUSED_RETRY = timedelta(hours=24)
PENDING_RETRY = timedelta(hours=20)   # captions not there yet: ask again about once a day
FRESH_DAYS = 14          # meetings this recent go before the backlog

DONE = ("ok", "no_captions", "failed", "skipped")   # nothing more to ask YouTube


def _now() -> datetime:
    return datetime.now(timezone.utc)


def log_event(conn, slug: str, source_id: str, event: str, *, video_id: str | None = None, title: str | None = None,
              detail: str | None = None) -> None:
    conn.execute("INSERT INTO youtube_log (town_slug, source_id, event, video_id, title, detail) VALUES (%s,%s,%s,%s,%s,%s)",
                 (slug, source_id, event, video_id, title, detail[:500] if detail else None))


@contextmanager
def one_at_a_time(conn, slug: str):
    """Only one thing asks YouTube at a time, across processes: a CLI run and the worker's queue once ran side by side."""
    key = f"youtube:{slug}"
    conn.commit()
    conn.execute("SELECT pg_advisory_lock(hashtext(%s))", (key,))
    conn.commit()
    try:
        yield
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.execute("SELECT pg_advisory_unlock(hashtext(%s))", (key,))


# ---------- what waits ----------

def _rows(conn, slug: str) -> list[dict]:
    return conn.execute("""SELECT source_id, substr(key, 4) AS video_id, value, updated_at FROM source_state
                            WHERE town_slug=%s AND key LIKE 'yt:%%'""", (slug,)).fetchall()


def is_due(v: dict, now: datetime | None = None) -> bool:
    now = now or _now()
    if v.get("retry_at") and datetime.fromisoformat(v["retry_at"]) > now:
        return False
    return v["status"] == "queued" or (
        v["status"] == "pending" and v.get("checked_at", "") < (now - PENDING_RETRY).isoformat())


def waiting(conn, slug: str) -> list[dict]:
    """Videos to fetch now: queued ones, and ones without captions yet that haven't been asked about today."""
    return [r for r in _rows(conn, slug) if is_due(r["value"])]


def rank_waiting(conn, town, rows: list[dict]) -> list[dict]:
    """Videos YouTube paused us on go last. Otherwise: moved to the front by hand; then meetings of the last two weeks; then the backlog, the most important boards first
    (boards.priority, 1 = highest) and newest first within each; last, older videos asked before that had no captions."""
    boards = db.board_index(conn, town.slug)
    info = {r["id"]: r for r in conn.execute("SELECT id, name, priority FROM boards WHERE town_slug=%s", (town.slug,))}
    sources = {s.id: s for s in town.sources if s.enabled}
    today = date.today()

    def key(r):
        o, v = sources[r["source_id"]].options, r["value"]
        title = v.get("title") or ""
        t = parse_title(title, town.name, o.get("title_date_regex"))
        bid = board_from_rules(o.get("board_rules") or [], title, boards) or resolve_board(boards, t.board_raw)
        d = t.meeting_date or (date.fromisoformat(v["meeting_date"]) if v.get("meeting_date") else date.min)
        b = info.get(bid)
        r["board"] = b["name"] if b else None
        fresh = (today - d).days <= FRESH_DAYS
        return (v.get("limits", 0), not v.get("first"), not fresh, v["status"] == "pending", b["priority"] if b else 3, -d.toordinal())

    return sorted((r for r in rows if r["source_id"] in sources), key=key)


# ---------- pause and pace ----------

def cooldown(conn, slug: str) -> dict | None:
    """The YouTube cool-down in force now, if any."""
    cd = db.get_state(conn, slug, *COOLDOWN_KEY)
    return cd if cd and datetime.fromisoformat(cd["until"]) > _now() else None


def start_cooldown(conn, slug: str, reason: str, *, source_id: str = "_youtube", video_id: str | None = None,
                   title: str | None = None) -> dict:
    prev = db.get_state(conn, slug, *COOLDOWN_KEY)
    now = _now()
    recent = prev and now - datetime.fromisoformat(prev["at"]) < STRIKE_WINDOW + timedelta(hours=prev.get("hours", 0))
    strikes = (prev.get("strikes", 1) + 1) if recent else 1
    hours = COOLDOWN_HOURS[min(strikes, len(COOLDOWN_HOURS)) - 1]
    cd = {"until": (now + timedelta(hours=hours)).isoformat(), "at": now.isoformat(), "hours": hours,
          "strikes": strikes, "reason": reason[:300], "video_id": video_id, "title": title}
    db.set_state(conn, slug, *COOLDOWN_KEY, cd)
    db.set_state(conn, slug, *PACE_KEY, {"batch": 1})
    # The next try starts with another video, so one that always gets the bot check can't hold up the rest.
    if video_id and (st := db.get_state(conn, slug, source_id, f"yt:{video_id}")):
        db.set_state(conn, slug, source_id, f"yt:{video_id}", {**st, "limits": st.get("limits", 0) + 1})
    log_event(conn, slug, source_id, "paused", video_id=video_id, title=title, detail=f"{hours} hours: {reason}")
    return cd


def batch_size(conn, slug: str, full: int = QUEUE_BATCH) -> int:
    """How many videos the next batch may ask for: 1 right after a pause, doubling with each clean batch."""
    pace = db.get_state(conn, slug, *PACE_KEY)
    if pace is None:        # paused before the pace was kept
        return 1 if (db.get_state(conn, slug, *COOLDOWN_KEY) or {}).get("strikes") else full
    return min(full, pace.get("batch") or full)


def clean_batch(conn, slug: str, full: int = QUEUE_BATCH) -> None:
    """A batch got through without YouTube objecting: speed up, and at full size forget earlier pauses."""
    size = batch_size(conn, slug, full)
    pace = db.get_state(conn, slug, *PACE_KEY) or {}
    db.set_state(conn, slug, *PACE_KEY, {**pace, "batch": min(full, size * 2)})
    cd = db.get_state(conn, slug, *COOLDOWN_KEY)
    if size >= full and cd and cd.get("strikes"):
        db.set_state(conn, slug, *COOLDOWN_KEY, {**cd, "strikes": 0})


def captions_refused(conn, slug: str, source_id: str, video_id: str, title: str, reason: str) -> bool:
    """A 429 on one video's captions. True when the video refused just before it was another one: then it is us, not the
    video, and the caller pauses. Otherwise this video alone is set aside for a day (for good after MAX_REFUSALS)."""
    pace = db.get_state(conn, slug, *PACE_KEY) or {}
    if pace.get("refused") and pace["refused"] != video_id:
        return True
    db.set_state(conn, slug, *PACE_KEY, {**pace, "refused": video_id})
    st = db.get_state(conn, slug, source_id, f"yt:{video_id}") or {"title": title, "first_seen": date.today().isoformat()}
    n = st.get("refusals", 0) + 1
    st.update(refusals=n, status="failed" if n >= MAX_REFUSALS else "queued", reason="YouTube refuses this video's captions (429)",
              retry_at=(_now() + REFUSED_RETRY).isoformat())
    st.pop("first", None)
    db.set_state(conn, slug, source_id, f"yt:{video_id}", st)
    log_event(conn, slug, source_id, "refused", video_id=video_id, title=title, detail=reason)
    return False


def captions_answered(conn, slug: str) -> None:
    pace = db.get_state(conn, slug, *PACE_KEY)
    if pace and pace.get("refused"):
        db.set_state(conn, slug, *PACE_KEY, {k: v for k, v in pace.items() if k != "refused"})


# ---------- Admin → YouTube ----------

def next_batch_at(conn, slug: str) -> datetime:
    """The earliest time the scheduler starts another batch."""
    cd = cooldown(conn, slug)
    if cd:
        return datetime.fromisoformat(cd["until"])
    last = conn.execute("SELECT max(started_at) AS t FROM runs WHERE town_slug=%s AND trigger='queue'", (slug,)).fetchone()["t"]
    return max(_now(), last + timedelta(minutes=QUEUE_EVERY_MIN)) if last else _now()


def status(conn, town) -> dict:
    """Everything the page shows. Reads only."""
    from . import schedules

    slug, now = town.slug, _now()
    labels = {s.id: s.options.get("label") or s.id for s in town.sources}
    rows = _rows(conn, slug)
    open_ = [r for r in rows if r["value"]["status"] in ("queued", "pending")]
    ranked = rank_waiting(conn, town, open_)
    due = [r for r in ranked if is_due(r["value"], now)]
    later = [r for r in ranked if not is_due(r["value"], now)]
    stuck = rank_waiting(conn, town, [r for r in rows if r["value"]["status"] in ("failed", "no_captions", "skipped")])
    active, why = schedules.active_here(schedules.load(conn, town))

    def out(r):
        v = r["value"]
        return {"video_id": r["video_id"], "url": watch_url(r["video_id"]), "source_id": r["source_id"],
                "source": labels.get(r["source_id"], r["source_id"]), "title": v.get("title"), "board": r.get("board"),
                "meeting_date": v.get("meeting_date"), "status": v["status"], "first": bool(v.get("first")),
                "reason": v.get("reason"), "retry_at": v.get("retry_at") or (
                    (datetime.fromisoformat(v["checked_at"]) + PENDING_RETRY).isoformat()
                    if v["status"] == "pending" and v.get("checked_at") else None)}

    cd = cooldown(conn, slug)
    day = conn.execute("""SELECT event, count(*)::int AS n FROM youtube_log
                           WHERE town_slug=%s AND at > now() - interval '24 hours' GROUP BY 1""", (slug,)).fetchall()
    running = conn.execute("""SELECT id, progress->>'detail' AS detail FROM runs WHERE town_slug=%s AND trigger='queue'
                               AND status='running' AND started_at > now() - interval '3 hours'
                               ORDER BY id DESC LIMIT 1""", (slug,)).fetchone()
    nxt = next_batch_at(conn, slug)
    if not due and later:       # nothing is due before the first of these comes back
        times = [datetime.fromisoformat(t) for r in later if (t := out(r)["retry_at"])]
        if times:
            nxt = max(nxt, min(times))
    return {
        "active": active, "why": why, "cooldown": cd, "running": running,
        "batch": batch_size(conn, slug), "full_batch": QUEUE_BATCH, "every_min": QUEUE_EVERY_MIN,
        "next_batch_at": nxt.isoformat() if due or later else None,
        "counts": dict(Counter(r["value"]["status"] for r in rows)), "due": len(due),
        "last_24h": {r["event"]: r["n"] for r in day},
        "queue": [out(r) for r in due], "later": [out(r) for r in later], "stuck": [out(r) for r in stuck],
        "log": conn.execute("""SELECT at, source_id, event, video_id, title, detail FROM youtube_log
                                WHERE town_slug=%s ORDER BY at DESC, id DESC LIMIT 60""", (slug,)).fetchall(),
    }


def act(conn, town, body: dict) -> dict:
    """An editor's change: first / retry / skip one video, or resume (end the pause; the next batch is one video)."""
    slug, what = town.slug, body.get("action")
    if what == "resume":
        cd = cooldown(conn, slug)
        if not cd:
            raise ValueError("YouTube isn't paused.")
        db.set_state(conn, slug, *COOLDOWN_KEY, {**cd, "until": _now().isoformat()})
        log_event(conn, slug, "_youtube", "resumed", detail="Pause ended by an editor; one video is tried first")
        conn.commit()
        return {"ok": True}
    if what not in ("first", "retry", "skip"):
        raise ValueError(f"unknown action {what!r}")
    source_id, video_id = str(body.get("source_id") or ""), str(body.get("video_id") or "")
    st = db.get_state(conn, slug, source_id, f"yt:{video_id}")
    if not st:
        raise ValueError("That video is not in the queue.")
    if st["status"] == "ok":
        raise ValueError("That video's transcript is already here.")
    if what == "skip":
        st.update(status="skipped", reason="Skipped by an editor")
        st.pop("first", None)
    else:
        for k in ("retry_at", "reason", "refusals", "attempts", "checked_at", "limits"):
            st.pop(k, None)
        st["status"] = "queued"
        if what == "first":
            st["first"] = True
    db.set_state(conn, slug, source_id, f"yt:{video_id}", st)
    log_event(conn, slug, source_id, "edited", video_id=video_id, title=st.get("title"),
              detail={"first": "Moved to the front", "retry": "Put back in the queue", "skip": "Skipped"}[what])
    conn.commit()
    return {"ok": True}
