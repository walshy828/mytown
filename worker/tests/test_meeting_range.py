import pytest

from towndigest import meeting_range as mr

BODY = "\n".join([
    "[0:00:00] [Music]",
    "[0:01:05] [Music] la la",
    "[0:35:22] folks can you hear me okay we are just a couple minutes away okay hang tough thank you",
    "[0:37:56] good evening folks welcome to the reconvening of our special town meeting that was adjourned last night",
    "[0:38:56] so you can actually push the button and see what comes up should just take a couple of minutes",
    "[0:39:57] and then when you press your buttons in a minute or thirty seconds when I stop talking you will see",
] + [f"[1:{m:02d}:00] the motion is on the floor and we have a speaker at the microphone now please" for m in range(0, 40)]
  + ["[1:40:00] [Music]", "[1:50:00] [Music]", "[2:10:00] "])


class Conn:
    def __init__(self, body, dur):
        self.row = {"body": body, "meta": {"duration_s": dur}}

    def execute(self, *a, **k):
        return self

    def fetchone(self):
        return self.row


def test_detect_finds_opening_and_dead_tail():
    d = mr.detect(Conn(BODY, 9000), 1)
    assert d["start"] == 37 * 60 + 56
    assert d["end"] == 3600 + 39 * 60 + 90 and "no speech" in d["reason"]


def test_detect_leaves_clean_start_alone():
    body = "\n".join(f"[0:{m:02d}:00] good evening everyone welcome to tonight's meeting and the first item is up now"
                     for m in range(0, 30))
    assert mr.detect(Conn(body, 1800), 1) is None


def test_trim_body_and_in_range():
    rng = {"start": 2250, "end": 4000}
    out = mr.trim_body(BODY, rng)
    assert out.startswith("[0:37:56]") and "[Music]" not in out.split("\n")[0]
    assert mr.in_range(2250, rng) and not mr.in_range(4000, rng) and not mr.in_range(10, rng)
    assert mr.trim_body(BODY, None) == BODY


def test_apply_to_out_drops_noise_speakers():
    out = {"segments": [{"s": 5, "e": 9, "spk": "SPEAKER_09", "text": "la"},
                        {"s": 2300, "e": 2310, "spk": "SPEAKER_01", "text": "hi"},
                        {"s": 2400, "e": 2420, "spk": "SPEAKER_01", "text": "again"}],
           "words": [{"s": 5, "e": 6, "w": "la"}, {"s": 2300, "e": 2301, "w": "hi"}],
           "speakers": {"SPEAKER_09": {}, "SPEAKER_01": {}}, "speaker_embeddings": {"SPEAKER_09": [1], "SPEAKER_01": [2]}}
    r = mr.apply_to_out(out, {"start": 2200, "end": None})
    assert list(r["speakers"]) == ["SPEAKER_01"] and r["speakers"]["SPEAKER_01"]["turns"] == 2
    assert len(r["words"]) == 1 and list(r["speaker_embeddings"]) == ["SPEAKER_01"]


def test_clean_validates():
    assert mr.clean(0, None) == (None, None)
    assert mr.clean("2276", "") == (2276, None)
    with pytest.raises(ValueError):
        mr.clean(500, 400)


def test_detect_skips_video_that_opens_mid_meeting():
    body = "\n".join(f"[0:{m:02d}:00] " + "thank you mr moderator very quickly can we get our slides up here my name is Matthew " * 6
                     for m in range(0, 16)
                     ) + "\n[0:16:00] good evening everybody welcome to the next part of tonight's meeting we move on to the budget now\n" + \
        "\n".join(f"[0:{m:02d}:30] we continue with the budget discussion and the motion before us tonight" for m in range(17, 30))
    assert (mr.detect(Conn(body, 1800), 1) or {}).get("start") is None  # busy head
