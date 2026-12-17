import json

import pytest
from test_collect_db import ROOT, settings  # noqa: F401
from test_speaker_roles import _setup
from towndigest import db
from towndigest import enhanced_transcripts as et
from towndigest import speaker_edits as se
from towndigest.config import load_town


def _speakers(conn):
    return conn.execute("SELECT id, body, meta FROM documents WHERE external_key='whisper:vidE'").fetchone()


def test_editor_names_and_roles_a_speaker_then_undoes_db(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, _, _ = _setup(conn, town)
        out = {"kind": "transcribe-out", "meeting_id": m, "video_id": "vidE", "engine": {"diarizer": "pyannote"},
               "speakers": {"SPEAKER_00": {"seconds": 600, "turns": 9, "first_s": 0},
                            "SPEAKER_01": {"seconds": 300, "turns": 4, "first_s": 5}},
               "segments": [{"s": 0, "spk": "SPEAKER_00", "text": "Call to order."},
                            {"s": 5, "spk": "SPEAKER_01", "text": "I'm the engineer for the applicant."}]}
        store = settings.data_dir / "enhanced-transcripts"
        store.mkdir(parents=True)
        (store / "vidE.json").write_text(json.dumps(out))
        et.import_outputs(conn, town.slug, settings.data_dir, [store / "vidE.json"], names={"SPEAKER_00": "Lisa Braccio"})
        doc = _speakers(conn)
        assert doc["meta"]["speakers"]["SPEAKER_00"]["role"] == "Chair"
        assert "Speaker 2: I'm the engineer" in doc["body"]

        r = se.save(conn, town.slug, settings.data_dir, {"document_id": doc["id"], "speaker": "SPEAKER_01",
                    "name": "Bob Smith", "role": "Engineer for the applicant", "role_kind": "applicant",
                    "reason": "says so at 0:00:05"}, author="ed@example.org")
        assert r["label"] == "Bob Smith" and r["role_source"] == "editor" and r["text_changed"]
        doc = _speakers(conn)
        assert "Bob Smith: I'm the engineer" in doc["body"]
        assert doc["meta"]["speakers"]["SPEAKER_00"]["role"] == "Chair"            # others untouched
        # clearing the role: back to the rosters (none for Bob), name kept
        r2 = se.save(conn, town.slug, settings.data_dir, {"document_id": doc["id"], "speaker": "SPEAKER_01",
                     "name": "Bob Smith", "role": ""}, author="ed@example.org")
        assert _speakers(conn)["meta"]["speakers"]["SPEAKER_01"].get("role") is None
        with pytest.raises(ValueError, match="changed again"):
            se.undo(conn, town.slug, settings.data_dir, r["id"], by="ed")
        se.undo(conn, town.slug, settings.data_dir, r2["id"], by="ed")
        assert _speakers(conn)["meta"]["speakers"]["SPEAKER_01"]["role"] == "Engineer for the applicant"
        se.undo(conn, town.slug, settings.data_dir, r["id"], by="ed")
        doc = _speakers(conn)
        assert doc["meta"]["speakers"]["SPEAKER_01"]["name"] is None and "Speaker 2: I'm" in doc["body"]
        with pytest.raises(ValueError, match="already undone"):
            se.undo(conn, town.slug, settings.data_dir, r["id"], by="ed")
        # an editor's role on a roster member wins over the roster
        se.save(conn, town.slug, settings.data_dir, {"document_id": doc["id"], "speaker": "SPEAKER_00",
                "name": "Lisa Braccio", "role": "Acting Chair", "role_kind": "chair"}, author="ed")
        assert _speakers(conn)["meta"]["speakers"]["SPEAKER_00"]["role"] == "Acting Chair"


def test_speaker_edit_checks_its_input_db(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    bad = [({"speaker": "S1"}, "SPEAKER_03"), ({"speaker": "SPEAKER_01", "name": "Bob (Engineer)"}, "letters"),
           ({"speaker": "SPEAKER_01", "name": "Bob", "role": "x", "role_kind": "boss"}, "role kind"),
           ({"speaker": "SPEAKER_01", "name": "Bob", "document_id": 999999}, "not an enhanced transcript")]
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        for body, msg in bad:
            with pytest.raises(ValueError, match=msg):
                se.save(conn, town.slug, settings.data_dir, {"document_id": 999999, **body}, author="ed")
