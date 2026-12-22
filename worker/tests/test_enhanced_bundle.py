import gzip
import io
import json
import random
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from test_collect_db import ROOT, settings  # noqa: F401
from test_speaker_roles import _setup
from towndigest import db
from towndigest import enhanced_transcripts as et
from towndigest import speaker_voices as sv
from towndigest.api import make_handler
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
    # Compact hints are embedded into transcribe-out for the web SpeakerEditor
    persisted_out = json.loads(out_path.read_text())
    h1 = persisted_out["speaker_hints"]["SPEAKER_01"]
    assert h1["status"] == "conflict" and h1["ai"]["name"] == "Chris Heisler"
    assert h1["voice"][0]["name"] == "Bob Ray" and h1["clips"][0]["secs"] == 18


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
            """INSERT INTO documents (town_slug, source_id, kind, external_key, url, title, content_hash, meeting_id, body, meta)
               VALUES (%s,'youtube','transcript','yt:vidBundle','https://youtu.be/vidBundle','SB 12/15/26',%s,%s,%s,%s)""",
            (town.slug, "vidBundle", m, "[0:00:05] Good evening everyone.", json.dumps({"video_id": "vidBundle", "duration_s": 120})),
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


def test_mac_remote_pull_and_gzip_push(tmp_path, monkeypatch):
    """Mac CLI remote helpers fetch candidates/job and push gzipped results to the Worker HTTP contract."""
    seen: list[dict] = []

    class FakeResp:
        def __init__(self, body: dict):
            self._raw = json.dumps(body).encode()

        def read(self):
            return self._raw

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

    def fake_urlopen(req, timeout=0, context=None):
        hdrs = {k.lower(): v for k, v in req.header_items()}
        assert hdrs["x-api-token"] == "tok123"
        if req.get_method() == "GET" and "/transcribe/candidates" in req.full_url:
            return FakeResp({"town": "southborough-ma", "candidates": [
                {"meeting_id": 42, "date": "2026-12-15", "board_slug": "select-board",
                 "video_id": "vid42", "title": "SB", "duration_s": 3600, "enhanced": False},
            ]})
        if req.get_method() == "GET" and "/transcribe/job" in req.full_url:
            assert "meeting=42" in req.full_url
            return FakeResp({"town": "southborough-ma", "jobs": [
                {"kind": "transcribe-job", "version": 2, "meeting_id": 42, "video_id": "vid42",
                 "town_slug": "southborough-ma", "url": "https://www.youtube.com/watch?v=vid42"},
            ]})
        assert req.get_method() == "POST" and "/transcribe/import" in req.full_url
        assert hdrs["content-encoding"] == "gzip"
        seen.append(json.loads(gzip.decompress(req.data)))
        return FakeResp({"ok": True, "imported": {"meeting_id": 42}, "enrich_started": True})

    monkeypatch.setattr(mac_spk.urllib.request, "urlopen", fake_urlopen)
    base = "http://homelab:8077"
    cands = mac_spk.fetch_candidates(base, "tok123", "southborough-ma")
    assert len(cands) == 1 and cands[0]["meeting_id"] == 42
    jobs = mac_spk.fetch_jobs(base, "tok123", "southborough-ma", tmp_path, meetings=[42])
    assert len(jobs) == 1 and jobs[0].exists()
    out_p = tmp_path / "transcribe-out-42-vid42.json"
    names_p = tmp_path / "names-42-vid42.json"
    out_p.write_text(json.dumps({"kind": "transcribe-out", "meeting_id": 42, "video_id": "vid42",
                                 "engine": {"diarizer": "pyannote"}, "segments": [{"s": 0, "spk": "SPEAKER_00", "text": "Hi"}],
                                 "speaker_hints": {"SPEAKER_00": {"status": "unknown"}}}))
    names_p.write_text(json.dumps({"SPEAKER_00": "Ann Lee"}))
    res = mac_spk.push_result(base, "tok123", "southborough-ma", out_p, names_p)
    assert res["ok"] and res["enrich_started"]
    assert seen[0]["names"] == {"SPEAKER_00": "Ann Lee"}
    assert seen[0]["hints"]["SPEAKER_00"]["status"] == "unknown"


def test_worker_transcribe_api_auth_and_roundtrip_db(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, _bid, _ = _setup(conn, town)
        conn.execute(
            """INSERT INTO documents (town_slug, source_id, kind, external_key, url, title, content_hash, meeting_id, body, meta)
               VALUES (%s,'youtube','transcript','yt:vidApi','https://youtu.be/vidApi','SB 12/15/26',%s,%s,%s,%s)""",
            (town.slug, "vidApi", m, "[0:00:05] Good evening.", json.dumps({"video_id": "vidApi", "duration_s": 60})),
        )
        conn.commit()
    s = settings.model_copy(update={"worker_api_token": "tokApi"})
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(s, {town.slug: town}, None))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{httpd.server_address[1]}"
    try:
        cands = mac_spk.fetch_candidates(base, "tokApi", town.slug)
        assert any(c["meeting_id"] == m for c in cands)
        jobs = mac_spk.fetch_jobs(base, "tokApi", town.slug, tmp_path, meetings=[m])
        assert len(jobs) == 1
        out_p = tmp_path / f"transcribe-out-{m}-vidApi.json"
        names_p = tmp_path / f"names-{m}-vidApi.json"
        out_p.write_text(json.dumps({
            "kind": "transcribe-out", "meeting_id": m, "video_id": "vidApi",
            "engine": {"diarizer": "pyannote"},
            "speakers": {"SPEAKER_00": {"seconds": 90, "turns": 1, "first_s": 0}},
            "segments": [{"s": 0, "spk": "SPEAKER_00", "text": "Call to order."}],
            "speaker_hints": {"SPEAKER_00": {"status": "auto_voice", "clips": [{"at": "0:00:00", "secs": 0, "why": "first turn", "turn": "Call to order."}]}},
        }))
        names_p.write_text(json.dumps({"SPEAKER_00": "Lisa Braccio"}))
        res = mac_spk.push_result(base, "tokApi", town.slug, out_p, names_p, summarize=False)
        assert res["ok"] and res["imported"]["meeting_id"] == m
        with db.connect(settings.database_url) as conn:
            doc = conn.execute("SELECT meta FROM documents WHERE external_key='whisper:vidApi'").fetchone()
        assert doc["meta"]["speakers"]["SPEAKER_00"]["hints"]["status"] == "auto_voice"
    finally:
        httpd.shutdown()
