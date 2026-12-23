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

        # A re-run that hears the same words is a new run until it is imported, and not after.
        f.write_text(json.dumps({**_out(m), "created": "2026-12-21T10:00:00"}))
        assert tr.list_outputs(conn, town.slug, settings.data_dir)[0]["state"] == "newer"
        tr.import_file(conn, town.slug, settings.data_dir, {"file": rel})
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


def test_cleanup_only_after_import_and_voices_reused(settings):  # noqa: F811
    from towndigest import speaker_voices as sv
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, _, _ = _setup(conn, town)
        root = settings.data_dir / "enhanced-transcripts"
        batch = root / "batch"
        (batch / "work" / "vidR1234567").mkdir(parents=True)
        (batch / "work" / "vidR1234567" / "audio16k.f32").write_bytes(b"x" * 1000)
        out = _out(m)
        vec = [1.0] + [0.0] * 255
        out["speaker_embeddings"] = {"SPEAKER_00": vec, "SPEAKER_01": [0.0, 1.0] + [0.0] * 254}
        f = batch / f"transcribe-out-{m}-vidR1234567.json"
        f.write_text(json.dumps(out))
        for k in ("transcribe-job", "names", "compare"):
            (batch / f"{k}-{m}-vidR1234567.json").write_text("{}")
        rel = f"batch/{f.name}"

        # a voice learned from an earlier meeting: the review matches it and fills the name in
        conn.execute("""INSERT INTO speaker_voices (town_slug, name, video_id, speaker, seconds, embedding)
                        VALUES (%s,'Lisa Braccio','otherVideo01','SPEAKER_03',300,%s)""",
                     (town.slug, json.dumps(vec)))
        conn.commit()
        r = tr.review(conn, town.slug, settings.data_dir, rel)
        s0 = next(s for s in r["speakers"] if s["id"] == "SPEAKER_00")
        assert s0["name"] == "Lisa Braccio" and s0["voice_filled"]

        # not imported: nothing is deleted
        res = tr.cleanup(conn, town.slug, settings.data_dir, {"file": rel})
        assert res["removed"] == 0 and res["kept"] and f.exists()

        tr.import_file(conn, town.slug, settings.data_dir, {"file": rel})
        listed = tr.list_outputs(conn, town.slug, settings.data_dir)
        assert listed[0]["state"] == "imported" and listed[0]["cleanable_bytes"] >= 1000

        # the stored copy goes missing: still refuses
        stored = root / "vidR1234567.json"
        keep = stored.read_text()
        stored.unlink()
        assert tr.cleanup(conn, town.slug, settings.data_dir, {"all": True})["removed"] == 0 and f.exists()
        stored.write_text(keep)

        res = tr.cleanup(conn, town.slug, settings.data_dir, {"all": True})
        assert res["freed_bytes"] >= 1000 and not f.exists() and not (batch / "work" / "vidR1234567").exists()
        assert not list(batch.glob("names-*")) and stored.exists()
        assert sv.library(conn, town.slug)["Lisa Braccio"]          # voices stay in the library


def test_import_with_cleanup_in_one_step(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, _, _ = _setup(conn, town)
        batch = settings.data_dir / "enhanced-transcripts" / "batch"
        (batch / "work" / "vidR1234567").mkdir(parents=True)
        (batch / "work" / "vidR1234567" / "audio16k.f32").write_bytes(b"x" * 500)
        f = batch / f"transcribe-out-{m}-vidR1234567.json"
        f.write_text(json.dumps(_out(m)))
        done = tr.import_file(conn, town.slug, settings.data_dir, {"file": f"batch/{f.name}", "cleanup": True})
        assert done["cleanup"]["freed_bytes"] >= 500 and not done["cleanup"]["kept"]
        assert not f.exists() and (settings.data_dir / "enhanced-transcripts" / "vidR1234567.json").exists()


def test_cleanup_finds_folders_whose_output_is_gone(settings):  # noqa: F811
    import os
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, _, _ = _setup(conn, town)
        root = settings.data_dir / "enhanced-transcripts"
        batch, work = root / "batch", root / "batch" / "work" / "vidR1234567"
        work.mkdir(parents=True)
        audio = work / "audio16k.f32"
        audio.write_bytes(b"x" * 1000)
        never = root / "batch" / "work" / "vidN1234567"             # never imported
        never.mkdir()
        (never / "audio16k.f32").write_bytes(b"x")
        f = batch / f"transcribe-out-{m}-vidR1234567.json"
        f.write_text(json.dumps(_out(m)))
        found = lambda: [o["folder"] for o in tr.orphans(conn, town.slug, settings.data_dir)]  # noqa: E731
        tr.import_file(conn, town.slug, settings.data_dir, {"file": f"batch/{f.name}"})
        stored = root / "vidR1234567.json"
        then = stored.stat().st_mtime
        os.utime(audio, (then - 60, then - 60))
        assert found() == []                                        # its output is still there: the normal clean-up's
        f.unlink()
        assert found() == ["batch/work/vidR1234567"]

        job = batch / f"transcribe-job-{m}-vidR1234567.json"        # a redo is waiting or running
        job.write_text("{}")
        assert found() == []
        job.unlink()
        os.utime(audio, (then + 60, then + 60))                     # written since the import
        assert found() == []
        os.utime(audio, (then - 60, then - 60))
        text = stored.read_text()
        stored.write_text(json.dumps({**json.loads(text), "created": "2026-12-01T00:00:00"}))    # not the imported run
        assert found() == []
        stored.write_text(text)

        res = tr.cleanup(conn, town.slug, settings.data_dir, {"all": True})
        assert res["removed"] == 1 and res["freed_bytes"] == 1000
        assert not work.exists() and never.exists() and stored.exists()
