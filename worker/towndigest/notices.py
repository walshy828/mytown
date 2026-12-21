"""Files posted in a meeting's "minutes" slot that are not minutes. Found by rule (no AI) and stored as kind
`notice`, so nothing that asks for minutes counts them. The documents themselves are kept. Two sorts:

- the Town Clerk's "Notice of Overdue Meeting Minutes" email: says nothing about whether the meeting happened;
- a notice that there was no meeting (cancellation form, "no quorum" email, an agenda stamped CANCELLED or NO QUORUM):
  also marked `meta.no_meeting`, and the meeting is shown as canceled unless it has a transcript.

db.upsert_document and extract.reextract_document apply the rules to new text; db.upsert_meeting keeps a later
collection run from setting the meeting back to held. For documents already stored:

  python -m towndigest.notices [--town X] [--apply]      without --apply it only lists what would change
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

NOTICE_KIND = "notice"

_PAGE_MARK = re.compile(r"^--- page \d+[^\n]* ---$", re.M)
_OVERDUE_SUBJECT = re.compile(r"notice of overdue (meeting )?minutes", re.I)
# The notice quotes the town code. Real minutes that only talk about overdue notices don't.
_OVERDUE_TEXT = re.compile(r"minutes of each public meeting", re.I)
# Without any of these, a file that opens with a cancellation stamp is the agenda, not a record of a meeting.
_MET = re.compile(r"called (the meeting )?to order|members (present|in attendance)|in attendance", re.I)
_CLERK_FORM = re.compile(r"(scheduled|this) meeting (was|has been) cancell?ed", re.I)
_EMAIL_NO_MEETING = re.compile(
    r"there will be no (meeting )?minutes|no quorum|never called (\w+ ){0,3}to order", re.I)
_STAMP_FIRST = re.compile(r"^(no quorum|meeting cancell?ed)\b", re.I)
_STAMP_LINE = re.compile(r"^[ \t]*(MEETING CANCELL?ED|NO QUORUM)[ \t]*$", re.M)
_POST_AS_MINUTES = re.compile(r"no quorum[^.]{0,60}post (this )?as (the )?minutes", re.I)
MAX_FORM_CHARS = 600
MAX_AGENDA_CHARS = 4000
_EMAIL_FROM = re.compile(r"\bfrom:?\s[^@]{0,80}@|^from:\s", re.I)
MAX_OVERDUE_CHARS = 4000   # the notices run about 1,500 to 1,900
MAX_EMAIL_CHARS = 1000


def _flat(body: str | None) -> str:
    return " ".join(_PAGE_MARK.sub(" ", body or "").split())


def is_no_meeting(body: str | None) -> bool:
    """The file only says the meeting did not happen."""
    text = _flat(body)
    if len(text) <= MAX_FORM_CHARS and _CLERK_FORM.search(text):
        return True
    if len(text) <= MAX_EMAIL_CHARS and _EMAIL_FROM.search(text[:300]) and _EMAIL_NO_MEETING.search(text):
        return True
    if len(text) > MAX_AGENDA_CHARS or _MET.search(text):
        return False
    return bool(_STAMP_FIRST.search(text) or _POST_AS_MINUTES.search(text)
                or (_STAMP_LINE.search((body or "")[:800]) and re.search(r"\bagenda\b", text, re.I)))


def is_overdue(body: str | None) -> bool:
    text = _flat(body)
    return (len(text) <= MAX_OVERDUE_CHARS and bool(_OVERDUE_SUBJECT.search(text[:600]))
            and bool(_OVERDUE_TEXT.search(text)))


def is_minutes_notice(body: str | None) -> bool:
    return is_overdue(body) or is_no_meeting(body)


def classify(kind: str, body: str | None) -> tuple[str, dict]:
    """(kind to store, meta to merge) for a file from the minutes slot: `notice` for one that is only a notice, and
    back to `minutes` if a re-read or a replaced file shows real text. Other kinds pass through."""
    if kind not in ("minutes", NOTICE_KIND):
        return kind, {}
    if not is_minutes_notice(body):
        return "minutes", {}
    return NOTICE_KIND, {"no_meeting": is_no_meeting(body)}


# True for a meeting (the SQL names it `meetings`) with a no-meeting notice and no recording that says otherwise.
NO_MEETING_SQL = """(EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id = meetings.id AND d.kind = 'notice'
                             AND d.meta->>'no_meeting' = 'true')
                     AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id = meetings.id
                                     AND d.kind = 'transcript'))"""


def sync_meeting(conn, meeting_id: int | None, *, restore: bool = False) -> None:
    """Mark a meeting canceled when its notice says so. With restore (a no-meeting notice was just replaced by real
    text), put a past canceled meeting back to held."""
    if meeting_id is None:
        return
    conn.execute(f"UPDATE meetings SET status='canceled', updated_at=now() "
                 f"WHERE id=%s AND status<>'canceled' AND {NO_MEETING_SQL}", (meeting_id,))
    if restore:
        conn.execute(f"UPDATE meetings SET status='held', updated_at=now() WHERE id=%s AND status='canceled' "
                     f"AND meeting_date < current_date AND NOT {NO_MEETING_SQL}", (meeting_id,))


def find_notices(conn, town_slug: str) -> list[dict]:
    """Stored documents the rules would change: the kind, the no-meeting mark or the meeting's status."""
    rows = conn.execute(
        """SELECT d.id, d.kind, d.meta, d.meeting_id, d.title, d.body, m.meeting_date, m.status,
                  EXISTS (SELECT 1 FROM meeting_summaries s WHERE s.meeting_id = d.meeting_id) AS has_summary,
                  EXISTS (SELECT 1 FROM documents t WHERE t.meeting_id = d.meeting_id AND t.kind='transcript')
                    AS has_transcript
             FROM documents d LEFT JOIN meetings m ON m.id = d.meeting_id
            WHERE d.town_slug=%s AND d.kind IN ('minutes', 'notice') ORDER BY d.id""", (town_slug,)).fetchall()
    out = []
    for r in rows:
        kind, extra = classify(r["kind"], r["body"])
        if kind != NOTICE_KIND:
            continue
        no_meeting = extra["no_meeting"]
        cancel = no_meeting and not r["has_transcript"] and r["status"] not in (None, "canceled")
        if r["kind"] != kind or (r["meta"] or {}).get("no_meeting") != no_meeting or cancel:
            out.append({"id": r["id"], "meeting_id": r["meeting_id"], "title": r["title"],
                        "meeting_date": r["meeting_date"], "was": r["kind"], "no_meeting": no_meeting,
                        "cancels_meeting": cancel, "has_summary": r["has_summary"]})
    return out


def mark_notices(conn, town_slug: str) -> list[dict]:
    found = find_notices(conn, town_slug)
    for d in found:
        conn.execute("UPDATE documents SET kind=%s, meta = meta || jsonb_build_object('no_meeting', %s::boolean) "
                     "WHERE id=%s", (NOTICE_KIND, d["no_meeting"], d["id"]))
        sync_meeting(conn, d["meeting_id"])
    conn.commit()
    return found


def main(argv: list[str] | None = None) -> int:
    from . import db
    from .config import Settings

    ap = argparse.ArgumentParser(prog="python -m towndigest.notices", description=__doc__.split("\n")[0])
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--apply", action="store_true", help="mark the matches (default: only list them)")
    a = ap.parse_args(argv)
    with db.connect(Settings.from_env().database_url) as conn:
        found = (mark_notices if a.apply else find_notices)(conn, a.town)
    print(json.dumps({"matched": len(found), "marked": len(found) if a.apply else 0, "documents": found},
                     indent=1, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
