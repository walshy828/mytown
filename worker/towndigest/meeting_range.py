"""Where a meeting really runs inside its video (meetings.content_start_s / content_end_s, migration 0049).

Town Meetings often open with 30+ minutes of music and room noise, and can end in dead air. The range is set by a
person (meeting page, ?edit=1) or proposed by `detect` from the YouTube captions; a person's range (`range_by =
'human'`) is never overwritten. It is used by:

- the Mac job (`enhanced_transcripts.build_jobs` -> `content_range`; tools/mac-transcribe crops the audio, so Whisper
  and the diarizer never hear the dead part; timestamps stay absolute to the video),
- the enhanced-transcript import (`apply_to_out`: also trims an output made before the range was set),
- the summary input (`trim_body`: caption lines outside the range are left out).

`detect` is deliberately cautious: it proposes a start only when the captions show a clear opening of the meeting (a
call to order or welcome) after a stretch with little real speech; otherwise it leaves the range empty.
"""
from __future__ import annotations

import re

MIN_TRIM_S = 120          # a start earlier than this is not worth a range
TAIL_MIN_S = 300          # dead air at the end is trimmed only when it is at least this long
HEAD_BUSY_WPM = 90        # the video already opens with steady speech: no dead start to cut
TAIL_PAD_S = 90           # captions are about a minute apart: keep a line's worth after the last real one

TIME_LINE = re.compile(r"^\[(\d{1,2}):(\d{2}):(\d{2})\]\s?(.*)$")
SOUND_TAG = re.compile(r"\[[^\]]{1,30}\]")
OPENING = re.compile(
    r"\b(call(?:ed|ing)? (?:this|the) (?:\w+ ){0,3}(?:meeting )?to order|come to order|welcome to (?:the|this|our|tonight)|"
    r"good (?:evening|morning|afternoon),? (?:everyone|everybody|folks|ladies|and welcome|and)|"
    r"reconven\w+|(?:this|the) (?:annual|special) town meeting|we(?:'|’)?ll (?:get|go ahead and) start)", re.I)


def _sec(m: re.Match) -> int:
    return int(m[1]) * 3600 + int(m[2]) * 60 + int(m[3])


def real_words(text: str) -> int:
    return len(SOUND_TAG.sub(" ", text).split())


def lines(body: str) -> list[tuple[int, str]]:
    out = []
    for ln in (body or "").split("\n"):
        m = TIME_LINE.match(ln.strip())
        if m:
            out.append((_sec(m), m[4]))
    return out


def clean(start: int | None, end: int | None) -> tuple[int | None, int | None]:
    start = int(start) if start not in (None, "") else None
    end = int(end) if end not in (None, "") else None
    if start is not None and start < 0:
        raise ValueError("the start can't be before the video begins")
    if start is not None and start == 0:
        start = None
    if end is not None and end <= 0:
        raise ValueError("the end has to be after the start")
    if start is not None and end is not None and end <= start:
        raise ValueError("the end has to be after the start")
    return start, end


def get(conn, meeting_id: int) -> dict | None:
    """{start, end, by, reason} or None when the whole video counts."""
    r = conn.execute("""SELECT content_start_s, content_end_s, range_by, range_reason FROM meetings WHERE id=%s""",
                     (meeting_id,)).fetchone()
    if not r or (r["content_start_s"] is None and r["content_end_s"] is None):
        return None
    return {"start": r["content_start_s"], "end": r["content_end_s"], "by": r["range_by"], "reason": r["range_reason"]}


def in_range(sec: float, rng: dict | None) -> bool:
    if not rng:
        return True
    return (rng.get("start") is None or sec >= rng["start"]) and (rng.get("end") is None or sec < rng["end"])


def trim_body(body: str, rng: dict | None) -> str:
    """Timestamped caption lines outside the range dropped; untimed lines stay with the line before them."""
    if not rng or (rng.get("start") is None and rng.get("end") is None):
        return body
    out, keep = [], True
    for ln in (body or "").split("\n"):
        m = TIME_LINE.match(ln.strip())
        if m:
            keep = in_range(_sec(m), rng)
        if keep:
            out.append(ln)
    return "\n".join(out)


def apply_to_out(out: dict, rng: dict | None) -> dict:
    """A transcribe-out payload with turns and words outside the range removed and the speaker table redone, so a
    voice that only spoke in the dead part (music, room noise) is not a speaker at all."""
    if not rng or (rng.get("start") is None and rng.get("end") is None):
        return out
    segs = [s for s in out["segments"] if in_range(s["s"], rng)]
    words = [w for w in out.get("words", []) if in_range(w["s"], rng)]
    speakers: dict[str, dict] = {}
    for s in segs:
        if s.get("spk") is None:
            continue
        sp = speakers.setdefault(s["spk"], {"seconds": 0.0, "turns": 0, "first_s": s["s"]})
        sp["seconds"] = round(sp["seconds"] + (s["e"] - s["s"]), 1)
        sp["turns"] += 1
    emb = {k: v for k, v in (out.get("speaker_embeddings") or {}).items() if k in speakers}
    return {**out, "segments": segs, "words": words, "speakers": speakers, "speaker_embeddings": emb,
            "content_range": {"start": rng.get("start"), "end": rng.get("end")}}


def _store(conn, meeting_id: int, start, end, by: str, reason: str | None, who: str | None) -> None:
    conn.execute("""UPDATE meetings SET content_start_s=%s, content_end_s=%s, range_by=%s, range_reason=%s,
                      range_set_by=%s, range_set_at=now() WHERE id=%s""",
                 (start, end, by if (start is not None or end is not None) else None, reason, who, meeting_id))


def set_range(conn, town_slug: str, data_dir, meeting_id: int, start, end, *, author: str, reason: str | None = None) -> dict:
    """An editor's range ('' / None = no limit on that side; both empty clears it). Redoes the stored enhanced
    transcript of the meeting from its Whisper output so the text, speakers and voice library agree."""
    if not conn.execute("SELECT 1 FROM meetings WHERE id=%s AND town_slug=%s", (meeting_id, town_slug)).fetchone():
        raise ValueError(f"meeting {meeting_id} not found")
    start, end = clean(start, end)
    dur = conn.execute("""SELECT max((meta->>'duration_s')::float) AS d FROM documents
                           WHERE meeting_id=%s AND kind='transcript'""", (meeting_id,)).fetchone()["d"]
    if dur and ((start or 0) >= dur or (end or 0) > dur + 60):
        raise ValueError(f"the video is {int(dur // 60)} min long; the range is outside it")
    reason = (reason or "").strip()[:300] or None
    _store(conn, meeting_id, start, end, "human", reason, author or "editor")
    conn.commit()
    redone = _redo_enhanced(conn, town_slug, data_dir, meeting_id)
    return {"meeting_id": meeting_id, "start": start, "end": end, "enhanced_redone": redone}


def _redo_enhanced(conn, town_slug: str, data_dir, meeting_id: int) -> bool:
    from . import speaker_edits

    doc = conn.execute("""SELECT id, meeting_id, meta FROM documents WHERE meeting_id=%s AND town_slug=%s
                           AND source_id='enhanced-transcript' ORDER BY id DESC LIMIT 1""",
                       (meeting_id, town_slug)).fetchone()
    if not doc:
        return False
    try:
        speaker_edits._apply(conn, town_slug, data_dir, doc, {})
    except ValueError:      # the Whisper output file is not in this site's data folder: the range applies at next import
        return False
    return True


def detect(conn, meeting_id: int) -> dict | None:
    """Propose {start, end, reason} from the video captions, or None when nothing is clear."""
    docs = conn.execute("""SELECT body, meta FROM documents WHERE meeting_id=%s AND kind='transcript'
                            AND source_id<>'enhanced-transcript' AND NOT (meta ? 'superseded_by')
                            ORDER BY chars DESC NULLS LAST LIMIT 1""", (meeting_id,)).fetchone()
    if not docs:
        docs = conn.execute("""SELECT body, meta FROM documents WHERE meeting_id=%s AND kind='transcript'
                                AND source_id<>'enhanced-transcript' ORDER BY chars DESC NULLS LAST LIMIT 1""",
                            (meeting_id,)).fetchone()
    if not docs:
        return None
    ls = lines(docs["body"])
    if len(ls) < 10:
        return None
    dur = float(docs["meta"].get("duration_s") or 0) or ls[-1][0] + 60
    start, why = None, []
    # A video that opens in the middle of the meeting (reports already under way) has no dead start, and the opening
    # phrase found later ("Good evening everybody" to a new item) is not the start of the meeting. Measured on the
    # Town Meetings: dead starts run 2-50 words a minute over the first 5 minutes, one that began in session ran 128.
    nxt = next((t for t, _ in ls if t >= 300), 300)
    head_wpm = sum(real_words(x) for t, x in ls if t < 300) / (nxt / 60)
    for i, (t, text) in enumerate(ls if head_wpm < HEAD_BUSY_WPM else []):
        if real_words(text) >= 12 and OPENING.search(text):
            # real speech must follow: the next two lines carry words too (not one stray "welcome")
            nxt = [real_words(x) for _, x in ls[i + 1:i + 3]]
            if nxt and min(nxt) >= 8:
                start = t
                why.append(f"meeting opens at {t // 3600}:{t % 3600 // 60:02d}:{t % 60:02d} (“{OPENING.search(text)[0]}”)")
                break
    if start is not None and start < MIN_TRIM_S:
        start = None
        why = []
    end = None
    real = [t for t, x in ls if real_words(x) >= 5]
    if real and dur - (real[-1] + TAIL_PAD_S) >= TAIL_MIN_S:
        end = int(real[-1] + TAIL_PAD_S)
        why.append(f"no speech in the last {int((dur - end) // 60)} min")
    if start is None and end is None:
        return None
    return {"start": int(start) if start is not None else None, "end": end, "reason": "; ".join(why)}


def detect_all(conn, town_slug: str, *, board_name: str = "Town Meeting", meeting_ids: list[int] | None = None,
               force: bool = False, dry_run: bool = False) -> list[dict]:
    """Propose ranges for meetings of a board (default Town Meeting). Skips a human's range, and (unless `force`)
    any meeting that already has one."""
    q = """SELECT m.id, m.meeting_date, m.range_by, m.content_start_s, m.content_end_s FROM meetings m
             JOIN boards b ON b.id=m.board_id WHERE m.town_slug=%s AND m.status='held'"""
    args: list = [town_slug]
    if meeting_ids:
        q += " AND m.id = ANY(%s)"
        args.append(meeting_ids)
    else:
        q += " AND b.name = %s"
        args.append(board_name)
    out = []
    for m in conn.execute(q + " ORDER BY m.meeting_date", args).fetchall():
        if m["range_by"] == "human":
            continue
        if not force and (m["content_start_s"] is not None or m["content_end_s"] is not None):
            continue
        d = detect(conn, m["id"])
        if not d:
            continue
        out.append({"meeting_id": m["id"], "date": str(m["meeting_date"]), **d})
        if not dry_run:
            _store(conn, m["id"], d["start"], d["end"], "auto", d["reason"], "detector")
    if not dry_run:
        conn.commit()
    return out


def clear_auto(conn, meeting_id: int) -> None:
    conn.execute("""UPDATE meetings SET content_start_s=NULL, content_end_s=NULL, range_by=NULL, range_reason=NULL
                     WHERE id=%s AND range_by='auto'""", (meeting_id,))
    conn.commit()
