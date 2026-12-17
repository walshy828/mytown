import io
import json
import random
import sys
from pathlib import Path

from test_collect_db import ROOT, settings  # noqa: F401
from test_speaker_roles import _setup
from towndigest import db
from towndigest import enhanced_transcripts as et
from towndigest import speaker_voices as sv
from towndigest.config import load_town

MAC_DIR = ROOT / "tools" / "mac-transcribe"
if str(MAC_DIR) not in sys.path:
    sys.path.insert(0, str(MAC_DIR))

import speakers as mac_spk  # noqa: E402


def _vec(seed, noise=0.0, base=None):
    r = random.Random(seed)
    v = base or [r.gauss(0, 1) for _ in range(64)]
    return [x + r.gauss(0, noise) for x in v]


def _sample_out(ann, bob):
    return {
        "kind": "transcribe-out",
        "version": 1,
        "meeting_id": 42,
        "video_id": "vid42",
        "url": "https://www.youtube.com/watch?v=vid42",
        "board": "Select Board",
        "date": "2026-12-15",
        "duration_s": 600.0,
        "engine": {"asr": "mlx-whisper", "asr_version": "0.4", "model": "turbo", "diarizer": "pyannote", "prompted": True},
        "timing": {"words_s": 60.0, "speakers_s": 30.0},
        "speakers": {
            "SPEAKER_00": {"seconds": 180.0, "turns": 2, "first_s": 0.0},
            "SPEAKER_01": {"seconds": 120.0, "turns": 2, "first_s": 25.0},
            "SPEAKER_02": {"seconds": 90.0, "turns": 1, "first_s": 200.0},
        },
        "speaker_embeddings": {
            "SPEAKER_00": _vec(10, 0.1, ann),
            "SPEAKER_01": _vec(11, 0.1, bob),
            "SPEAKER_02": _vec(99),
        },
        "segments": [
            {"s": 0.0, "e": 24.0, "spk": "SPEAKER_00", "text": "Good evening, let us call the Select Board meeting to order. Thank you, Bob."},
            {"s": 25.0, "e": 60.0, "spk": "SPEAKER_01", "text": "My name is Chris Heisler and I am an engineer for the applicant on the Main Street plan."},
            {"s": 100.0, "e": 140.0, "spk": "SPEAKER_00", "text": "Let us review the town budget numbers and capital requests for next fiscal year in detail now."},
            {"s": 200.0, "e": 250.0, "spk": "SPEAKER_02", "text": "I live on Main Street and I have a question about the drainage plan along the front lot."},
        ],
    }


def test_rank_review_clips_prioritizes_intros_and_prerolls():
    ann, bob = _vec(1), _vec(2)
    out = _sample_out(ann, bob)
    clips = mac_spk.rank_review_clips(out, ["Ann Lee (Chair)", "Bob Ray"], out["url"])
    # SPEAKER_01 has intro cue + addressed before turn -> pre-rolled before previous turn end (24 - 6 = 18s)
    c1 = clips["SPEAKER_01"][0]
    assert "intro cue" in c1["why"]
    assert "addressed before turn" in c1["why"]
    assert c1["play_s"] == 18
    assert c1["url"] == "https://www.youtube.com/watch?v=vid42&t=18s"
    # SPEAKER_02 has role cue + clear solo turn
    c2 = clips["SPEAKER_02"][0]
    assert "role cue" in c2["why"]
    assert c2["play_s"] == 196


def test_resolve_speakers_locally_detects_conflicts_and_writes_reports(tmp_path, monkeypatch):
    ann, bob = _vec(1), _vec(2)
    out = _sample_out(ann, bob)
    out_path = tmp_path / "transcribe-out-42-vid42.json"
    out_path.write_text(json.dumps(out))
    job = {
        "kind": "transcribe-job",
        "version": 2,
        "meeting_id": 42,
        "video_id": "vid42",
        "url": out["url"],
        "board": "Select Board",
        "date": "2026-12-15",
        "people": [{"name": "Ann Lee", "role": "Chair"}],
        "roster": ["Ann Lee (Chair)", "Bob Ray"],
        "known_roles": {"Ann Lee": "Chair"},
        "voice_library": {"Ann Lee": [ann], "Bob Ray": [bob]},
        "youtube_lines": [[0, "Good evening"], [25, "My name is Chris Heisler"]],
        "prompt": "The Southborough Select Board meeting on December 15, 2026, with Chair Ann Lee.",
    }

    # Simulate an AI pass where SPEAKER_01 contradicts Bob's voice match (conflict!) and SPEAKER_02 gets a resident role
    def fake_ai(_digest, _provider):
        return {
            "meeting_id": 42,
            "video_id": "vid42",
            "speakers": {
                "SPEAKER_01": {
                    "name": "Chris Heisler",
                    "confidence": "high",
                    "quote": "My name is Chris Heisler and I am an engineer",
                    "role": "Engineer for the applicant",
                    "role_kind": "applicant",
                    "role_quote": "I am an engineer for the applicant",
                },
                "SPEAKER_02": {
                    "name": None,
                    "confidence": "high",
                    "quote": "",
                    "role": "Resident, Main Street",
                    "role_kind": "public",
                    "role_quote": "I live on Main Street",
                },
            },
        }

    monkeypatch.setattr(mac_spk, "detect_ai_provider", lambda _p="auto": "gemini")
    monkeypatch.setattr(mac_spk, "call_small_ai", fake_ai)

    cmp_path = mac_spk.write_compare(job, out, out_path)
    assert cmp_path.exists() and "Side by side" in cmp_path.read_text()

    info = mac_spk.resolve_speakers_locally(job, out, out_path, log=lambda _m: None)
    assert info["names"]["SPEAKER_00"] == "Ann Lee"
    # Voice matched Bob Ray, AI quote said Chris Heisler -> conflict flagged, Bob Ray kept as voice prefill
    assert "SPEAKER_01" in info["conflicts"]
    assert "Bob Ray" in info["conflicts"]["SPEAKER_01"] and "Chris Heisler" in info["conflicts"]["SPEAKER_01"]
    assert info["names"]["SPEAKER_02"]["role"] == "Resident, Main Street"
    assert info["review_path"].exists()
    review_txt = info["review_path"].read_text()
    assert "CONFLICT" in review_txt and "https://www.youtube.com/watch?v=vid42&t=" in review_txt


def test_interactive_match_updates_names(tmp_path, monkeypatch):
    ann, bob = _vec(1), _vec(2)
    out = _sample_out(ann, bob)
    out_path = tmp_path / "transcribe-out-42-vid42.json"
    out_path.write_text(json.dumps(out))
    job = {
        "meeting_id": 42, "video_id": "vid42", "url": out["url"],
        "roster": ["Ann Lee (Chair)", "Bob Ray"],
        "voice_library": {"Ann Lee": [ann]},
        "known_roles": {"Ann Lee": "Chair"},
    }
    info = mac_spk.resolve_speakers_locally(job, out, out_path, ai_provider="none", log=lambda _m: None)
    # Enter -> review unresolved (SPEAKER_01, SPEAKER_02), pick "Chris Heisler / Engineer", then "2" (Bob Ray)
    inputs = iter(["", "Chris Heisler / Engineer", "2"])
    monkeypatch.setattr("builtins.input", lambda _prompt="": next(inputs))
    monkeypatch.setattr(sys, "stdout", io.StringIO())
    updated = mac_spk.interactive_match(out, info, None)
    assert updated["SPEAKER_01"] == {
        "name": "Chris Heisler", "role": "Engineer", "role_kind": "other", "role_source": "editor",
    }
    assert updated["SPEAKER_02"] == "Bob Ray"
    saved = json.loads(info["names_path"].read_text())
    assert saved["SPEAKER_01"]["name"] == "Chris Heisler"


def test_export_jobs_self_contained_bundle_db(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, _bid, _ = _setup(conn, town)
        conn.execute(
            """INSERT INTO documents (town_slug, source_id, kind, external_key, url, title, meeting_id, body, meta)
               VALUES (%s,'youtube','transcript','yt:vidBundle','https://youtu.be/vidBundle','SB 12/15/26',%s,%s,%s)""",
            (town.slug, m, "[0:00:05] Good evening everyone.", json.dumps({"video_id": "vidBundle", "duration_s": 120})),
        )
        ann = _vec(1)
        sv.enroll(conn, town.slug, {"meeting_id": m, "video_id": "otherVid",
                                    "speakers": {"SPEAKER_00": {"seconds": 120}},
                                    "speaker_embeddings": {"SPEAKER_00": ann}}, {"SPEAKER_00": "Lisa Braccio"})
        conn.commit()
        jobs = et.export_jobs(conn, town.slug, town.name, ROOT / "towns", tmp_path, meeting_ids=[m])
        assert len(jobs) == 1
        job = json.loads(Path(jobs[0]["path"]).read_text())
        assert job["version"] == 2
        assert job["town_slug"] == town.slug
        assert "Lisa Braccio" in job["voice_library"]
        assert job["known_roles"].get("Lisa Braccio") == "Chair"
        assert job["youtube_lines"] == [[5, "Good evening everyone."]]
        assert any("Lisa Braccio" in r for r in job["roster"])
