import json

from towndigest.ai import discussion as d


def test_segments_follow_each_items_runs():
    items = [{"transcript_times": ["0:17:50", "0:19:14", "0:20:36", "0:25:02", "0:30:44"]},
             {"transcript_times": ["0:21:20", "0:22:57", "0:23:52", "0:37:37"]},
             {"transcript_times": ["3:34:51", "4:14:40"]},          # Whisper: [start, end]
             {"transcript_times": []}]
    segs = d.item_segments(items)
    clock = {i: [(d._clock(a), d._clock(b)) for a, b in s] for i, s in segs.items()}
    assert clock[0] == [("0:17:20", "0:21:20"), ("0:24:32", "0:34:44")]
    assert clock[1][0] == ("0:20:50", "0:25:02")                    # stops where item 0 picks up again
    assert clock[2] == [("3:34:21", "4:18:40")]                      # start to end, plus the tail
    assert 3 not in segs


def test_only_people_with_a_role_keep_their_name():
    meta = {"speakers": {"S0": {"name": "Kathryn Cook", "role": "Chair", "role_kind": "chair"},
                         "S1": {"name": "Pat Resident"},
                         "S2": {"name": "Lee Speaker", "role": "Resident", "role_kind": "public"}}}
    hide, roles = d.masked_names(meta)
    assert roles == {"Kathryn Cook": "Chair"} and hide == {"Pat Resident", "Lee Speaker"}
    body = ("[0:01:00] Kathryn Cook: Thank you, Mrs. Resident, um, go ahead.\n"
            "[0:01:30] Pat Resident: I live on Elm Street and I I oppose it.\n")
    out = d.slice_text(body, [(0, 120)], hide)
    assert "Pat Resident" not in out and "Mrs. Resident" not in out
    assert "Other speaker: I live on Elm Street and I oppose it." in out   # cleaned too
    assert "Kathryn Cook:" in out


def _notes(**kw):
    base = {"item": 0, "consensus": "broad", "consensus_note": "Most agreed.", "positions": [], "reasons": [],
            "changes": [], "public": None, "still_open": []}
    base.update(kw)
    return d.ItemNotes.model_validate(base)


def test_checks_quotes_times_and_names():
    src = {"slice": "[0:10:00] Fire Chief: Budget B would take the second ambulance out of service.",
           "segments": [(600, 700)]}
    good = {"who": "Fire Chief", "who_kind": "staff", "on": "Budget B", "stance": "against",
            "point": "It cuts the second ambulance.", "quote": "take the second ambulance out of service", "time": "0:10:00"}
    assert d.check_item(_notes(positions=[good]), src, []) == []
    bad_quote = dict(good, quote="remove the ambulance")
    assert "isn't in the slice" in d.check_item(_notes(positions=[bad_quote]), src, [])[0]
    late = dict(good, time="1:00:00")
    assert "outside" in d.check_item(_notes(positions=[late]), src, [])[0]
    named = dict(good, who="Pat Resident", who_kind="resident")
    probs = d.check_item(_notes(positions=[named]), src, ["Pat Resident"])
    assert any("write 'Resident'" in p for p in probs) and any("without a role" in p for p in probs)
    assert d.check_item(_notes(consensus="none", positions=[good]), src, [])


def test_validate_file_roundtrip(tmp_path):
    task = {"meeting_id": 7, "hidden": [], "items": [
        {"item": 2, "title": "Budget", "slice": "[0:01:00] We need an override this year.", "segments": [(0, 120)],
         "input_hash": "x"}]}
    (tmp_path / "discussion-in-7.json").write_text(json.dumps(task))
    out = {"meeting_id": 7, "items": [{"item": 2, "consensus": "unclear", "consensus_note": "Only one member spoke.",
                                       "positions": [{"who": "a Select Board member", "who_kind": "member", "on": "override",
                                                      "stance": "for", "point": "Says one is needed.",
                                                      "quote": "we need an override this year", "time": "0:01:00"}],
                                       "reasons": [], "changes": [], "public": None, "still_open": []}]}
    f = tmp_path / "discussion-out-7.json"
    f.write_text(json.dumps(out))
    assert d.validate_file(f) == []
    out["items"] = []
    f.write_text(json.dumps(out))
    assert d.validate_file(f) == ["item 2: not written"]


def test_long_slice_keeps_start_and_end(monkeypatch):
    monkeypatch.setattr(d, "MAX_SLICE", 2000)
    body = "\n".join(f"[0:{m:02d}:00] Point {m} " + " ".join(f"w{m}x{k}" for k in range(60)) for m in range(60))
    out = d.slice_text(body, [(0, 3600)], set())
    assert out.startswith("[0:00:00] Point 0") and "Point 59" in out and "left out for length" in out
    assert len(out) <= 2100


def test_hidden_name_is_matched_in_the_text_only_by_whole_word():
    src = {"slice": "[0:01:00] What about the timing?", "segments": [(0, 120)]}

    def notes(point):
        return d.ItemNotes.model_validate({
            "item": 0, "consensus": "unclear", "consensus_note": "Nobody answered.",
            "positions": [{"who": "a member", "who_kind": "member", "on": "timing", "stance": "question", "point": point,
                           "quote": "what about the timing", "time": "0:01:00"}],
            "reasons": [], "changes": [], "public": None, "still_open": []})

    assert d.check_item(notes("Asked about the timing."), src, ["Tim"]) == []      # not the "time" key, not "timing"
    for point in ("Asked Tim about it.", "Repeated tim's question."):
        assert any("without a role" in p for p in d.check_item(notes(point), src, ["Tim"]))


def test_best_part_picks_the_video_that_talks_about_the_item():
    golf = "the golf course irrigation system needs more money from the revolving fund"
    trail = "the footbridge over the brook completes the peninsula trail"
    assert d.best_part("Golf course irrigation funding", [trail, golf]) == 1
    assert d.best_part("Golf course irrigation funding", [golf, trail]) == 0
    assert d.best_part("Minutes", ["", "nothing alike"]) == 1
