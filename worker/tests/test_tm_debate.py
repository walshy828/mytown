"""Pass T: the checks that keep a picked quote honest (no database, no AI)."""
from towndigest import tm_debate, town_record

BODY = """[0:10:00] Pat Moderator: Article 4. Any comment or question?
[0:10:20] Robin Lee: We support this because the roof has leaked for two winters
[0:10:30] and it cannot wait any longer.
[0:11:00] Speaker 7: I am against it. We were told the figure was $500,000 and I do not believe it."""
TASK = {"lines": [0, 4], "articles": [4]}
META = {"speakers": {"SPEAKER_01": {"name": "Robin Lee", "role": "Select Board member"},
                     "SPEAKER_07": {"label": "Speaker 7", "name": None}}}


def row(**kw):
    return {"num": 4, "quote": "the roof has leaked for two winters and it cannot wait", "stance": "for",
            "point": "The roof has leaked and the work cannot wait.", "speaking_as": "board", **kw}


def test_lines_keep_the_speaker_and_a_quote_may_run_over_two_lines():
    lines = tm_debate.lines_of(BODY)
    assert [x["name"] for x in lines] == ["Pat Moderator", "Robin Lee", "Robin Lee", "Speaker 7"]
    good, bad = tm_debate.check([row()], lines, TASK)
    assert not bad and good[0]["line"] == 1
    assert tm_debate.speaker_of(META, "Robin Lee") == ("SPEAKER_01", "Robin Lee", "Select Board member")
    assert tm_debate.speaker_of(META, "Speaker 7") == ("SPEAKER_07", None, None)


def test_rejects_made_up_quotes_figures_addresses_and_other_articles():
    lines = tm_debate.lines_of(BODY)
    for bad_row, why in (
            (row(quote="the roof is perfectly fine and needs nothing done to it"), "not in the transcript"),
            (row(quote="cannot wait any longer. I am against it."), "not in the transcript"),  # two speakers joined
            (row(point="The work would cost $900,000 in all."), "figures"),
            (row(point="A resident of 21 Darlene Drive backed it."), "addresses"),
            (row(num=9), "not one of the articles"),
            (row(stance="maybe"), "stance")):
        good, bad = tm_debate.check([bad_row], lines, TASK)
        assert not good and why in bad[0], (why, bad)


def test_long_sessions_are_cut_into_overlapping_parts():
    lines = [{"t": "0:00:01", "name": "A", "text": "word " * 200} for _ in range(120)]
    cut = tm_debate.parts(lines)
    assert len(cut) > 1 and cut[0][0] == 0 and cut[-1][1] == 120
    assert all(b[0] < a[1] for a, b in zip(cut, cut[1:]))


def test_elections_filter(tmp_path):
    (tmp_path / "t").mkdir()
    (tmp_path / "t" / "elections.yaml").write_text(
        "- {date: '2025-05-13', kind: annual, contests: [{office: Town Clerk}], questions: []}\n"
        "- {date: '2026-05-12', kind: annual, contests: [], questions: [{num: '1', yes: 2, no: 1}]}\n")
    assert [e["date"] for e in town_record.elections(tmp_path, "t")["elections"]] == ["2026-05-12", "2025-05-13"]
    assert town_record.elections(tmp_path, "t", office="clerk")["elections"][0]["date"] == "2025-05-13"
    assert len(town_record.elections(tmp_path, "t", questions_only=True)["elections"]) == 1
