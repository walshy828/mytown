import json

import pytest
from test_collect_db import ROOT, settings  # noqa: F401
from test_speaker_roles import _setup
from towndigest import db
from towndigest import enhanced_transcripts as et
from towndigest import transcript_review as tr
from towndigest.config import load_town


def _out(meeting_id):
    return {"kind": "transcribe-out", "meeting_id": meeting_id, "video_id": "vidR1234567", "engine": {"diarizer": "pyannote"},
            "created": "2026-12-20T10:00:00", "duration_s": 60,
            "speakers": {"SPEAKER_00": {"seconds": 40, "turns": 2, "first_s": 0},
                         "SPEAKER_01": {"seconds": 20, "turns": 1, "first_s": 30}},
            "segments": [{"s": 0, "e": 10, "spk": "SPEAKER_00", "text": "Call to order."},
                         {"s": 10.5, "e": 20, "spk": "SPEAKER_00", "text": "Roll call."},
                         {"s": 30, "e": 50, "spk": "SPEAKER_01", "text": "I'm the engineer for the applicant."}]}


def test_review_names_and_import_db(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, _, _ = _setup(conn, town)
        batch = settings.data_dir / "enhanced-transcripts" / "batch"
        batch.mkdir(parents=True)
        f = batch / f"transcribe-out-{m}-vidR1234567.json"
        f.write_text(json.dumps(_out(m)))
        rel = f"batch/{f.name}"

        listed = tr.list_outputs(conn, town.slug, settings.data_dir)
        assert [(r["file"], r["state"], r["speakers"], r["named"]) for r in listed] == [(rel, "new", 2, 0)]

        r = tr.review(conn, town.slug, settings.data_dir, rel)
        assert [s["id"] for s in r["speakers"]] == ["SPEAKER_00", "SPEAKER_01"]      # most talk first
        assert r["turns"][0] == ["SPEAKER_00", 0, 20, "Call to order. Roll call."]    # same voice, 0.5 s apart: one turn
        assert len(r["turns"]) == 2

        res = tr.save_name(settings.data_dir, {"file": rel, "speaker": "SPEAKER_00", "name": "Lisa Braccio"})
        assert res["named"] == 1
        tr.save_name(settings.data_dir, {"file": rel, "speaker": "SPEAKER_01", "name": "Bob Smith",
                                        "role": "Engineer for the applicant", "role_kind": "applicant"})
        names = json.loads((batch / f"names-{m}-vidR1234567.json").read_text())
        assert names["SPEAKER_00"] == "Lisa Braccio" and names["SPEAKER_01"]["role_kind"] == "applicant"

        with pytest.raises(ValueError):
            tr.save_name(settings.data_dir, {"file": rel, "speaker": "SPEAKER_09", "name": "Nobody"})
        with pytest.raises(ValueError):
            tr.save_name(settings.data_dir, {"file": rel, "speaker": "SPEAKER_01", "name": "Bob (engineer)"})
        for bad in ("../x.json", "batch/names-1-x.json", "/etc/passwd"):
            with pytest.raises(ValueError):
                tr.resolve(settings.data_dir, bad)

        done = tr.import_file(conn, town.slug, settings.data_dir, {"file": rel})
        assert done["named"] == 2 and "Lisa Braccio" in done["speakers"]
        body = conn.execute("SELECT body FROM documents WHERE external_key='whisper:vidR1234567'").fetchone()["body"]
        assert "Bob Smith: I'm the engineer" in body
        assert tr.list_outputs(conn, town.slug, settings.data_dir)[0]["state"] == "imported"


def test_flag_queue_db(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, _, _ = _setup(conn, town)
        with pytest.raises(ValueError):
            et.flag(conn, town.slug, m, author="ed@example.org")          # no video transcript yet
        db.upsert_document(conn, town.slug, source_id="youtube", kind="transcript", external_key="yt:vidF1234567",
                           url="https://youtu.be/vidF1234567", content_hash="h", body="[0:00:01] hello", title="t",
                           meeting_id=m, content_type="text/plain", text_path=None, meta={"video_id": "vidF1234567"})
        conn.commit()
        assert et.candidates(conn, town.slug, flagged_only=True) == []
        et.flag(conn, town.slug, m, author="ed@example.org", note="budget hearing")
        got = et.candidates(conn, town.slug, flagged_only=True)
        assert [(r["meeting_id"], r["flagged"]) for r in got] == [(m, True)]
        et.unflag(conn, town.slug, m)
        assert et.candidates(conn, town.slug, flagged_only=True) == []
