"""Editors fix who is speaking in an enhanced transcript, from the meeting page (/meetings/<id>?edit=1).

One change = one speaker (SPEAKER_xx) of one transcript: their name ("" = not identified) and, optionally, their role
at that meeting ("" = work it out from the rosters and minutes, speaker_roles). The change is applied the same way
`towndigest transcribe --import --names` does it: the transcript is rendered again from its stored Whisper output
(DATA_DIR/enhanced-transcripts/<video_id>.json), so the text, meta.speakers, the voice library and the roles agree.
A new name changes the transcript text, so the meeting is summarized again on the next run (with the right names).

Each change is logged in `speaker_edits` (migration 0045) with what the speaker was before; Undo puts that back, as
long as nobody changed the speaker again since. Worker API actions `speaker_save` / `speaker_undo`.
"""
from __future__ import annotations

import re
from pathlib import Path

from psycopg.types.json import Jsonb

from .speaker_roles import NAMES_FILE_SOURCES, ROLE_KINDS

NAME_MAX = 80
ROLE_MAX = 80
REASON_MAX = 500
_NAME_OK = re.compile(r"^[^\W\d_][\w.'’ -]*$")


def _doc(conn, town_slug: str, doc_id: int) -> dict:
    d = conn.execute("""SELECT id, meeting_id, meta FROM documents
                         WHERE id=%s AND town_slug=%s AND source_id='enhanced-transcript'""",
                     (doc_id, town_slug)).fetchone()
    if not d:
        raise ValueError(f"document {doc_id} is not an enhanced transcript of this town")
    return d


def state(v: dict | None) -> dict:
    """What a person set for a speaker: name, and a role only if it was set by hand (editor or names-file agent)."""
    v = v or {}
    hand = v.get("role_source") in NAMES_FILE_SOURCES and v.get("role")
    return {"name": v.get("name") or None, "role": v["role"] if hand else None,
            "role_kind": v.get("role_kind") if hand else None}


def _names(speakers: dict, changes: dict[str, dict]) -> dict:
    """A names file for every speaker: the current names and hand-set roles, with `changes` applied."""
    out = {}
    for spk, v in speakers.items():
        st = changes.get(spk) or state(v)
        src = v.get("role_source") if spk not in changes and v.get("role_source") in NAMES_FILE_SOURCES else "editor"
        if st["role"]:
            out[spk] = {"name": st["name"] or "", "role": st["role"], "role_kind": st["role_kind"] or "other",
                        "role_source": src}
        else:
            out[spk] = st["name"] or ""
    return out


def _apply(conn, town_slug: str, data_dir: Path, doc: dict, changes: dict[str, dict]) -> dict:
    from .enhanced_transcripts import import_outputs
    vid = doc["meta"].get("video_id")
    f = data_dir / "enhanced-transcripts" / f"{vid}.json"
    if not f.exists():
        raise ValueError(f"the Whisper output for this transcript ({f.name}) is not in this site's data folder")
    res = import_outputs(conn, town_slug, data_dir, [f], names=_names(doc["meta"].get("speakers") or {}, changes),
                         replace_roles=True)
    if res["rejected"]:
        raise ValueError("; ".join(res["rejected"]))
    return res["imported"][0]


def _clean(body: dict) -> tuple[int, str, dict, str | None]:
    doc_id = int(body.get("document_id") or 0)
    spk = str(body.get("speaker") or "")
    name = re.sub(r"\s+", " ", str(body.get("name") or "")).strip()
    role = re.sub(r"\s+", " ", str(body.get("role") or "")).strip()
    kind = str(body.get("role_kind") or "") or None
    reason = str(body.get("reason") or "").strip()[:REASON_MAX] or None
    if not re.fullmatch(r"SPEAKER_\d+", spk):
        raise ValueError("speaker must look like SPEAKER_03")
    if len(name) > NAME_MAX or (name and not _NAME_OK.match(name)):
        raise ValueError(f"a name is letters, spaces, hyphens and apostrophes, at most {NAME_MAX} characters")
    if "(" in name:
        raise ValueError("put the role in the role field, not in brackets after the name")
    if len(role) > ROLE_MAX:
        raise ValueError(f"a role is at most {ROLE_MAX} characters")
    if role and kind not in ROLE_KINDS:
        raise ValueError(f"role kind must be one of {', '.join(ROLE_KINDS)}")
    return doc_id, spk, {"name": name or None, "role": role or None, "role_kind": kind if role else None}, reason


def save(conn, town_slug: str, data_dir: Path, body: dict, *, author: str) -> dict:
    """Name a speaker, set or clear their role, or mark them not identified. Returns the log id and what shows now."""
    doc_id, spk, after, reason = _clean(body)
    doc = _doc(conn, town_slug, doc_id)
    speakers = doc["meta"].get("speakers") or {}
    if spk not in speakers:
        raise ValueError(f"{spk} is not a speaker in this transcript")
    before = state(speakers[spk])
    if before == after:
        raise ValueError("nothing changed")
    res = _apply(conn, town_slug, data_dir, doc, {spk: after})
    eid = conn.execute(
        """INSERT INTO speaker_edits (town_slug, document_id, meeting_id, speaker, before, after, reason, author)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (town_slug, doc_id, doc["meeting_id"], spk, Jsonb(before), Jsonb(after), reason, author or "editor")).fetchone()["id"]
    conn.commit()
    now = (_doc(conn, town_slug, doc_id)["meta"].get("speakers") or {}).get(spk) or {}
    return {"id": eid, "speaker": spk, "label": now.get("label"), "role": now.get("role"),
            "role_source": now.get("role_source"), "text_changed": res["status"] != "unchanged"}


def undo(conn, town_slug: str, data_dir: Path, edit_id: int, *, by: str) -> dict:
    """Put the speaker back as they were before this change, if nobody changed them again since."""
    e = conn.execute("SELECT * FROM speaker_edits WHERE id=%s AND town_slug=%s", (edit_id, town_slug)).fetchone()
    if not e:
        raise ValueError(f"no speaker change {edit_id}")
    if e["undone_at"]:
        raise ValueError("already undone")
    doc = _doc(conn, town_slug, e["document_id"])
    cur = state((doc["meta"].get("speakers") or {}).get(e["speaker"]))
    if cur != e["after"]:
        raise ValueError("this speaker was changed again since; undo the later change first")
    _apply(conn, town_slug, data_dir, doc, {e["speaker"]: e["before"]})
    conn.execute("UPDATE speaker_edits SET undone_at=now(), undone_by=%s WHERE id=%s", (by or "editor", edit_id))
    conn.commit()
    return {"undone": edit_id, "speaker": e["speaker"]}
