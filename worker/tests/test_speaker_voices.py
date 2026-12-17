import json
import random

from test_collect_db import ROOT, settings  # noqa: F401
from towndigest import db
from towndigest.config import load_town

from towndigest import speaker_voices as sv


def vec(seed, noise=0.0, base=None):
    r = random.Random(seed)
    v = base or [r.gauss(0, 1) for _ in range(64)]
    return [x + r.gauss(0, noise) for x in v]


def make_out(emb, secs):
    return {"meeting_id": 7, "video_id": "vid", "board": "B", "date": "2026-01-01",
            "speakers": {k: {"seconds": secs.get(k, 300), "turns": 5, "first_s": i} for i, k in enumerate(emb)},
            "speaker_embeddings": emb, "segments": []}


def test_match_strong_possible_none_short():
    ann, bob = vec(1), vec(2)
    lib = {"Ann Lee": [ann], "Bob Ray": [bob]}
    out = make_out({"S0": vec(9, 0.3, ann), "S1": vec(3), "S2": vec(4, 0.3, ann), "S3": vec(5)}, {"S3": 5})
    m = sv.match_speakers(out, lib)
    assert m["S0"]["verdict"] == "strong" and m["S0"]["best"][0][0] == "Ann Lee"
    assert m["S1"]["verdict"] == "none"
    assert m["S3"]["verdict"] == "short"
    # two labels for one person are both matched and flagged
    assert m["S0"]["note"].startswith("also matched by S2") and m["S2"]["verdict"] == "strong"


def test_margin_blocks_strong_between_two_lookalikes():
    ann = vec(1)
    lib = {"Ann Lee": [ann], "Ann Twin": [vec(5, 0.01, ann)]}
    out = make_out({"S0": vec(9, 0.05, ann)}, {})
    assert sv.match_speakers(out, lib)["S0"]["verdict"] != "strong"


def test_prefill_never_overwrites(tmp_path):
    ann = vec(1)
    out = make_out({"S0": vec(9, 0.1, ann), "S1": vec(9, 0.1, ann)}, {})
    f = tmp_path / "names.json"
    f.write_text(json.dumps({"S1": "Someone Else"}))
    names = sv.prefill_names(f, out, sv.match_speakers(out, {"Ann Lee": [ann]}))
    assert names == {"S0": "Ann Lee", "S1": "Someone Else"}


SEGS = [
    {"s": 0, "e": 5, "spk": "S0", "text": "Good evening. Roger, can you tell us about the roof plan?"},
    {"s": 5, "e": 20, "spk": "S1", "text": "Sure. The roof will cost 400 thousand dollars over three years."},
    {"s": 20, "e": 25, "spk": "S0", "text": "Thank you, Roger. My name is Chelsea Malinowski by the way."},
]


def out_with_segments():
    return {"meeting_id": 7, "video_id": "vid", "speakers": {"S0": {"seconds": 100, "turns": 2}, "S1": {"seconds": 90, "turns": 1}},
            "segments": SEGS}


def test_validate_suggestions_checks_quote_and_name():
    out = out_with_segments()
    sugg = {"video_id": "vid", "speakers": {
        "S1": {"name": "Roger Challen", "confidence": "high", "quote": "Roger, can you tell us about the roof plan"},
        "S0": {"name": "Chelsea Malinowski", "confidence": "high", "quote": "this phrase is not in the meeting"},
        "S9": {"name": "Nobody", "confidence": "high", "quote": "Good evening"}}}
    kept, problems = sv.validate_suggestions(sugg, out, ["Roger Challen (Member)"])
    assert list(kept) == ["S1"]
    assert any("S0" in p and "quote" in p for p in problems) and any("S9" in p for p in problems)
    sugg["speakers"]["S1"]["name"] = "Zed Quux"
    kept, problems = sv.validate_suggestions(sugg, out, [])
    assert "S1" not in kept and any("name is not" in p for p in problems)
    assert sv.validate_suggestions({**sugg, "video_id": "other"}, out, [])[0] == {}


def test_apply_suggestions_respects_existing_and_voice(tmp_path):
    out = out_with_segments()
    f = tmp_path / "names.json"
    f.write_text(json.dumps({"S0": "Chelsea Malinowski", "S1": ""}))
    kept = {"S0": {"name": "Someone Else", "confidence": "high", "quote": "q"},
            "S1": {"name": "Roger Challen", "confidence": "medium", "quote": "q"}}
    res = sv.apply_suggestions(kept, f, out, None, "high")
    assert json.loads(f.read_text())["S1"] == "" and len(res["skipped"]) == 2
    res = sv.apply_suggestions(kept, f, out, None, "medium")
    assert json.loads(f.read_text())["S1"] == "Roger Challen"
    # a strong voice match for someone else blocks the agent
    f.write_text(json.dumps({"S1": ""}))
    m = {"S1": {"verdict": "strong", "best": [("Bill Cundiff", 0.8)]}}
    res = sv.apply_suggestions({"S1": kept["S1"]}, f, out, m, "medium")
    assert json.loads(f.read_text())["S1"] == "" and "voice says" in res["skipped"][0]


def test_digest_picks_addressed_and_intro_turns():
    sn = sv.digest_snippets(out_with_segments(), ["Roger Challen"])
    assert any("Roger, can you" in s["before"] for s in sn["S1"])       # addressed just before speaking
    assert any("My name is Chelsea" in s["turn"] for s in sn["S0"])       # introduction


def test_enroll_library_forget_db(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    ann = vec(1)
    out = make_out({"S0": ann, "S1": vec(2), "S2": vec(3)}, {"S1": 30})
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        assert sv.enroll(conn, town.slug, out, {"S0": "Ann Lee", "S1": "Too Short", "S2": ""}) == ["Ann Lee"]
        assert sv.library(conn, town.slug, exclude_video="vid") == {}            # not matched against itself
        lib = sv.library(conn, town.slug, exclude_video="other")
        assert list(lib) == ["Ann Lee"] and lib["Ann Lee"][0] == ann
        sv.enroll(conn, town.slug, out, {"S0": "Ann Lea"})                        # re-import with a corrected name
        assert list(sv.library(conn, town.slug)) == ["Ann Lea"]
        sv.enroll(conn, town.slug, out, {"S0": ""})                               # name removed: sample forgotten
        assert sv.library(conn, town.slug) == {}
        sv.enroll(conn, town.slug, out, {"S0": "Ann Lee"})
        assert sv.forget(conn, town.slug, "ann lee") == 1
