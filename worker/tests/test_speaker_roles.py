import json
from datetime import date

from test_collect_db import ROOT, settings  # noqa: F401
from towndigest import db
from towndigest import enhanced_transcripts as et
from towndigest import speaker_roles as sr
from towndigest import speaker_voices as sv
from towndigest.config import load_town

D = date(2026, 9, 1)


def seat(first, last, board_id, *, slug=None, name=None, role=None, title=None, elected=True, source="roster", pos=0):
    return {"first": first, "last": last, "board_id": board_id, "board_slug": slug or f"b{board_id}",
            "board_name": name or f"Board {board_id}", "elected": elected, "role": role, "title": title,
            "position": pos, "source": source, "as_of": D}


SEATS = [
    seat("Lisa", "Braccio", 7, slug="planning-board", name="Planning Board", role="Chair"),
    seat("Deborah", "DeMuria", 7, slug="planning-board", name="Planning Board", role="Vice-Chair"),
    seat("Tom", "Truong", 7, slug="planning-board", name="Planning Board"),
    seat("Kathryn", "Cook", 1, slug="select-board", name="Select Board", role="Chair"),
    seat("Andrew", "Dennington", 1, slug="select-board", name="Select Board"),
    seat("Sam", "Stivers", 7, slug="planning-board", name="Planning Board", title="Select Board Rep."),
    seat("Sam", "Stivers", 1, slug="select-board", name="Select Board"),
    seat("Mark", "Purple", 3, slug="cipc", name="CIPC", title="Ex-Officio - Town Administrator", elected=False),
    seat("Lisa", "Braccio", None, slug=None, name="Emergency Planning Committee", title="Reception Care", elected=False),
]


def test_names_file_accepts_strings_and_role_objects():
    names = {"SPEAKER_00": "Kathryn Cook", "SPEAKER_01": {"name": "Bob Smith", "role": "Engineer for the applicant",
                                                          "role_kind": "applicant"},
             "SPEAKER_02": {"role": "Resident"}, "SPEAKER_03": ""}
    assert sr.check_names(names) == []
    plain, roles = sr.split_names(names)
    assert plain == {"SPEAKER_00": "Kathryn Cook", "SPEAKER_01": "Bob Smith", "SPEAKER_02": "", "SPEAKER_03": ""}
    assert roles["SPEAKER_01"] == {"role": "Engineer for the applicant", "role_kind": "applicant", "role_source": "editor"}
    assert roles["SPEAKER_02"]["role_kind"] == "other"
    assert sr.check_names({"S": {"name": "X", "role_kind": "boss"}, "T": 3, "U": {"nmae": "Y"}}) == [
        "S: role_kind must be one of chair, member, liaison, staff, official_guest, applicant, public, other",
        "S: role_kind without a role", "T: give a name, or an object with name and role", "U: unknown field(s) nmae"]


def test_resolve_role_for_this_board_and_elsewhere():
    pb, sb = 7, 1
    assert sr.resolve("Lisa Braccio", SEATS, pb)["role"] == "Chair"
    assert sr.resolve("Lisa Braccio", SEATS, pb)["role_kind"] == "chair"
    assert sr.resolve("Deborah DeMuria", SEATS, pb)["role"] == "Vice-Chair"
    assert sr.resolve("Tom Truong", SEATS, pb) | {} == {"role": "Member", "role_kind": "member", "role_board": "planning-board",
                                                       "role_source": "roster", "role_as_of": "2026-09-01"}
    # the same person at another board: an elected board's seat wins over a committee title, with the chair kept
    r = sr.resolve("Lisa Braccio", SEATS, sb)
    assert (r["role"], r["role_kind"], r["role_board"]) == ("Planning Board Chair", "official_guest", "planning-board")
    assert sr.resolve("Kathryn Cook", SEATS, pb)["role"] == "Select Board Chair"
    # a liaison seat on this board, an ordinary seat on their own
    assert sr.resolve("Sam Stivers", SEATS, pb)["role_kind"] == "liaison"
    assert sr.resolve("Sam Stivers", SEATS, sb)["role"] == "Member"
    # ex-officio staff, here and anywhere else
    assert sr.resolve("Mark Purple", SEATS, 3)["role"] == "Town Administrator"
    s = sr.resolve("Mark Purple", SEATS, sb)
    assert (s["role"], s["role_kind"], s["role_board"]) == ("Town Administrator", "staff", None)
    # nicknames by first three letters, suffixes dropped, first name alone only on this board and only if unique
    assert sr.resolve("Kathy Cook", SEATS, sb)["role"] == "Chair"
    assert sr.resolve("Andrew R. Dennington, II", SEATS, sb)["role"] == "Member"
    assert sr.resolve("Deborah", SEATS, pb)["role"] == "Vice-Chair"
    assert sr.resolve("Kathryn", SEATS, pb) is None
    assert sr.resolve("Lisa Brown", SEATS, pb) is None
    assert sr.resolve("", SEATS, pb) is None


def test_board_page_wins_for_the_chair():
    seats = [seat("Kathryn", "Cook", 1, role="Chair"), seat("Andrew", "Pfaff", 1, role="Vice-Chair"),
             seat("Andrew", "Pfaff", 1, role="Chair", source="board-page"),
             seat("Kathryn", "Cook", 1, source="board-page")]
    assert sr.resolve("Andrew Pfaff", seats, 1)["role"] == "Chair"
    assert sr.resolve("Andrew Pfaff", seats, 1)["role_source"] == "board-page"


def test_assign_keeps_editor_roles_and_redoes_the_rest():
    labels = {"S0": {"label": "Lisa Braccio", "name": "Lisa Braccio", "role": "old", "role_source": "roster"},
              "S1": {"label": "Bob Smith", "name": "Bob Smith"},
              "S2": {"label": "Speaker 3", "name": None}}
    editor = {"S1": {"role": "Engineer for the applicant", "role_kind": "applicant", "role_source": "editor"}}
    sr.assign(None, "x", None, labels, editor)        # no meeting: editor roles only, stale roles cleared
    assert "role" not in labels["S0"] and labels["S1"]["role"] == "Engineer for the applicant"
    assert sr.editor_roles(labels) == {"S1": editor["S1"]}


def test_names_file_roles_survive_prefill_and_suggestions(tmp_path):
    out = {"meeting_id": 7, "video_id": "vid", "speakers": {"S0": {}, "S1": {}}, "segments": []}
    path = tmp_path / "names.json"
    path.write_text(json.dumps({"S0": {"role": "Engineer for the applicant", "role_kind": "applicant"}}))
    sv.prefill_names(path, out, {"S0": {"verdict": "strong", "best": [("Bob Smith", 0.8)]}})
    sv.apply_suggestions({"S1": {"name": "Ann Lee", "confidence": "high", "quote": "x"}}, path, out, None)
    assert json.loads(path.read_text()) == {
        "S0": {"name": "Bob Smith", "role": "Engineer for the applicant", "role_kind": "applicant"}, "S1": "Ann Lee"}


def _setup(conn, town):
    db.sync_town(conn, town)
    b = {r["slug"]: r["id"] for r in conn.execute("SELECT slug, id FROM boards WHERE town_slug=%s", (town.slug,))}
    pb, sb = b["planning-board"], b["select-board"]
    m = conn.execute("INSERT INTO meetings (town_slug, board_id, meeting_date) VALUES (%s,%s,%s) RETURNING id",
                     (town.slug, pb, date(2026, 10, 1))).fetchone()["id"]
    early = conn.execute("INSERT INTO meetings (town_slug, board_id, meeting_date) VALUES (%s,%s,%s) RETURNING id",
                         (town.slug, pb, date(2025, 6, 1))).fetchone()["id"]

    def snapshot(as_of, rows):
        sid = conn.execute("INSERT INTO roster_snapshots (town_slug, as_of, total_seats, total_vacant) "
                           "VALUES (%s,%s,%s,0) RETURNING id", (town.slug, as_of, len(rows))).fetchone()["id"]
        for i, (board, bid, first, last, role) in enumerate(rows):
            conn.execute("INSERT INTO roster_entries (snapshot_id, board_name, board_id, elected, position, first_name, "
                         "last_name, role) VALUES (%s,%s,%s,true,%s,%s,%s,%s)", (sid, board, bid, i, first, last, role))
    snapshot(date(2026, 8, 6), [("Planning Board", pb, "Lisa", "Braccio", "Chair"),
                                ("Planning Board", pb, "Tom", "Truong", None),
                                ("Select Board", sb, "Kathryn", "Cook", "Chair")])
    snapshot(date(2026, 11, 1), [("Planning Board", pb, "Tom", "Truong", "Chair"),
                                 ("Planning Board", pb, "Lisa", "Braccio", None)])
    conn.commit()
    return m, early, pb


def test_seats_follow_the_meeting_date_db(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, early, pb = _setup(conn, town)
        # Oct 1 uses the Aug 6 roster (Lisa chairs), not the newer Nov 1 one (Tom chairs)
        assert sr.board_seats(conn, town.slug, pb, date(2026, 10, 1))[0] == {"name": "Lisa Braccio", "role": "Chair"}
        assert sr.board_seats(conn, town.slug, pb, date(2026, 12, 1))[0] == {"name": "Tom Truong", "role": "Chair"}
        assert sv.board_people(conn, town.slug, m)[:2] == ["Lisa Braccio (Chair)", "Tom Truong"]
        # long before the first roster: nothing, rather than today's chair
        assert sr.seats_on(conn, town.slug, date(2025, 6, 1)) == []
        assert sv.board_people(conn, town.slug, early) == []
        # shortly before the first roster: that roster, dated after the meeting
        s = sr.seats_on(conn, town.slug, date(2026, 7, 1))
        assert s and s[0]["as_of"] == date(2026, 8, 6)


def test_import_adds_roles_and_keeps_editor_roles_db(settings, tmp_path):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, _, _ = _setup(conn, town)
        out = {"kind": "transcribe-out", "meeting_id": m, "video_id": "vidR", "engine": {"diarizer": "pyannote"},
               "speakers": {"S0": {"seconds": 600, "turns": 9, "first_s": 0}, "S1": {"seconds": 300, "turns": 4, "first_s": 5},
                            "S2": {"seconds": 200, "turns": 3, "first_s": 9}},
               "segments": [{"s": 0, "spk": "S0", "text": "Call to order."}, {"s": 5, "spk": "S1", "text": "Thanks."},
                            {"s": 9, "spk": "S2", "text": "Hello."}]}
        f = tmp_path / "transcribe-out-x.json"
        f.write_text(json.dumps(out))
        names = {"S0": "Lisa Braccio", "S1": "Kathryn Cook",
                 "S2": {"name": "Bob Smith", "role": "Engineer for the applicant", "role_kind": "applicant"}}
        res = et.import_outputs(conn, town.slug, settings.data_dir, [f], names=names)
        assert not res["rejected"]
        spk = conn.execute("SELECT meta->'speakers' AS s FROM documents WHERE external_key='whisper:vidR'").fetchone()["s"]
        assert (spk["S0"]["role"], spk["S0"]["role_kind"], spk["S0"]["role_as_of"]) == ("Chair", "chair", "2026-08-06")
        assert (spk["S1"]["role"], spk["S1"]["role_kind"]) == ("Select Board Chair", "official_guest")
        assert (spk["S2"]["role"], spk["S2"]["role_source"]) == ("Engineer for the applicant", "editor")
        assert spk["S0"]["name"] == "Lisa Braccio" and spk["S0"]["label"] == "Lisa Braccio"
        # re-import without a names file: names and the editor's role stay
        et.import_outputs(conn, town.slug, settings.data_dir, [f])
        spk = conn.execute("SELECT meta->'speakers' AS s FROM documents WHERE external_key='whisper:vidR'").fetchone()["s"]
        assert spk["S2"]["role"] == "Engineer for the applicant" and spk["S0"]["role"] == "Chair"
        # recompute: same answers, editor role kept
        done = sr.recompute(conn, town.slug, [m])
        assert done[0]["changed"] == 0
        # a bad names file is refused before anything is stored
        bad = et.import_outputs(conn, town.slug, settings.data_dir, [f], names={"S0": {"name": "X", "role_kind": "boss"}})
        assert bad["rejected"] and not bad["imported"]


def test_spelling_parentheses_and_department_titles():
    seats = SEATS + [seat("Marnie", "Hoolahan", 7, slug="planning-board", name="Planning Board"),
                     seat("Karina", "Quinn", None, name="Emergency Planning Committee", title="Planning & Zoning Dept.",
                          elected=False),
                     seat("Keith", "Lavoie", 10, title="Ex-Officio - Asst. School Superintendent", elected=False)]
    assert sr.resolve("Marnie Houlihan", seats, 7)["role"] == "Member"        # spelled as it sounds, own board
    assert sr.resolve("Marnie Houlihan", seats, 1) is None                    # but not across boards
    assert sr.resolve("Karina Quinn", seats, 7) is None
    assert sr.resolve("Keith Lavoie", seats, 1)["role"] == "Asst. School Superintendent"
    assert sr.resolve("Tom Truong (Planning)", seats, 7)["role"] == "Member"


def test_minutes_seats_give_staff_titles_and_the_meeting_chair_db(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        m, early, pb = _setup(conn, town)
        sb = conn.execute("SELECT id FROM boards WHERE town_slug=%s AND slug='select-board'", (town.slug,)).fetchone()["id"]
        # minutes of an older meeting (before any roster): members with roles, staff with titles
        conn.execute("INSERT INTO documents (town_slug, source_id, kind, external_key, url, content_hash, body, meeting_id) "
                     "VALUES (%s,'agendacenter','minutes','min:early','u','h1',%s,%s)",
                     (town.slug, "Members present: Chair Tom Truong and Member Lisa Braccio. Also present: Town "
                      "Planner Karina Quinn, and Ann Roy, Select Board. Call to order", early))
        conn.commit()
        seats = sr.seats_on(conn, town.slug, date(2025, 6, 1), pb)
        assert sr.resolve("Tom Truong", seats, pb)["role"] == "Chair"             # the minutes of that meeting
        assert sr.resolve("Tom Truong", seats, pb)["role_source"] == "minutes"
        q = sr.resolve("Karina Quinn", seats, pb)
        assert (q["role"], q["role_kind"]) == ("Town Planner", "staff")
        assert sr.resolve("Ann Roy", seats, pb)["role_kind"] == "official_guest"
        assert sr.board_seats(conn, town.slug, pb, date(2025, 6, 1))[0] == {"name": "Tom Truong", "role": "Chair"}
        # more than MINUTES_WINDOW_DAYS later those minutes no longer count; the roster in effect does
        seats = sr.seats_on(conn, town.slug, date(2026, 10, 1), pb)
        assert sr.resolve("Karina Quinn", seats, pb) is None
        assert sr.resolve("Lisa Braccio", seats, pb)["role"] == "Chair"
        # minutes of one board say nothing at another board's meeting
        assert sr.resolve("Karina Quinn", sr.seats_on(conn, town.slug, date(2025, 6, 1), sb), sb) is None


def test_list_heading_loses_to_a_real_title():
    seats = [seat("Greg", "Martineau", 5, title="Administration", source="minutes") | {"also": True, "generic": True},
             seat("Greg", "Martineau", 10, title="Ex-Officio - School Superintendent", elected=False),
             seat("Rebecca", "Pellegrino", 5, title="Administration", source="minutes") | {"also": True, "generic": True}]
    assert sr.resolve("Greg Martineau", seats, 5)["role"] == "School Superintendent"
    assert sr.resolve("Rebecca Pellegrino", seats, 5)["role"] == "Administration"


def _out_with(texts):
    return {"meeting_id": 7, "video_id": "vid", "speakers": {k: {"seconds": 300, "turns": 3, "first_s": i}
                                                            for i, k in enumerate(texts)},
            "segments": [{"s": i, "spk": k, "text": t} for i, (k, t) in enumerate(texts.items())]}


def test_agent_roles_need_their_own_quote():
    out = _out_with({"S0": "Good evening, I'm Bob Smith, the engineer for the applicant with BSC Group.",
                     "S1": "I live on Main Street and I have a question about traffic.",
                     "S2": "Thank you Lisa."})
    sugg = {"video_id": "vid", "speakers": {
        "S0": {"name": "Bob Smith", "confidence": "high", "quote": "I'm Bob Smith", "role": "Engineer for the applicant (BSC Group)",
               "role_kind": "applicant", "role_quote": "the engineer for the applicant with BSC Group"},
        "S1": {"name": None, "confidence": "high", "quote": "", "role": "Resident, Main Street", "role_kind": "public",
               "role_quote": "I live on Main Street"},
        "S2": {"name": "Lisa Braccio", "confidence": "high", "quote": "Thank you Lisa", "role": "Chair",
               "role_kind": "chair", "role_quote": "Thank you Lisa"}}}
    kept, problems = sv.validate_suggestions(sugg, out, ["Lisa Braccio (Chair)"])
    assert kept["S0"]["role"] == "Engineer for the applicant (BSC Group)"
    assert kept["S1"] == {"name": None, "confidence": "high", "quote": "", "role": "Resident, Main Street",
                          "role_kind": "public", "role_quote": "I live on Main Street"}
    assert "role" not in kept["S2"] and kept["S2"]["name"] == "Lisa Braccio"          # chair is the rosters' to say
    assert problems == ["S2: role_kind must be one of applicant, public, staff, official_guest, other"]
    bad = {"video_id": "vid", "speakers": {"S1": {"confidence": "high", "role": "Resident", "role_quote": "I live in Boston"}}}
    assert sv.validate_suggestions(bad, out, [])[0] == {}


def test_agent_roles_fill_only_empty_slots_off_the_rosters(tmp_path):
    out = _out_with({"S0": "a", "S1": "b", "S2": "c", "S3": "d"})
    path = tmp_path / "names.json"
    path.write_text(json.dumps({"S2": {"name": "Ann Roy", "role": "Abutter"}, "S3": "Lisa Braccio"}))
    kept = {"S0": {"name": "Bob Smith", "confidence": "high", "quote": "x", "role": "Engineer for the applicant",
                   "role_kind": "applicant", "role_quote": "q"},
            "S1": {"name": None, "confidence": "high", "quote": "", "role": "Resident", "role_kind": "public", "role_quote": "q"},
            "S2": {"name": None, "confidence": "high", "quote": "", "role": "Resident", "role_kind": "public", "role_quote": "q"},
            "S3": {"name": None, "confidence": "high", "quote": "", "role": "Resident", "role_kind": "public", "role_quote": "q"}}
    res = sv.apply_suggestions(kept, path, out, None, roster_role=lambda n: sr.resolve(n, SEATS, 7))
    names = json.loads(path.read_text())
    assert names["S0"] == {"name": "Bob Smith", "role": "Engineer for the applicant", "role_kind": "applicant",
                           "role_source": "agent"}
    assert names["S1"] == {"role": "Resident", "role_kind": "public", "role_source": "agent"}
    assert names["S2"] == {"name": "Ann Roy", "role": "Abutter"}                     # yours stays
    assert names["S3"] == "Lisa Braccio"                                              # the rosters know her
    assert any("rosters say Chair" in x for x in res["skipped"])
    _, roles = sr.split_names(names)
    assert roles["S0"]["role_source"] == "agent" and roles["S2"]["role_source"] == "editor"


def test_hand_kept_school_staff(tmp_path):
    d = tmp_path / "t"
    d.mkdir()
    (d / "schools.yaml").write_text(
        "as_of: 2026-12-09\ndistrict:\n  leaders:\n    - {name: Gregory L. Martineau, role: Superintendent of Schools}\n"
        "schools:\n  - {id: woodward, name: Woodward School, principal: Steve Mucci}\n")
    staff = sr.hand_kept_staff("t", tmp_path)
    assert [(s["first"], s["last"], s["staff"]) for s in staff] == [
        ("Gregory", "Martineau", "Superintendent of Schools"), ("Steve", "Mucci", "Principal, Woodward School")]
    seats = SEATS + staff + [seat("Greg", "Martineau", 10, title="Ex-Officio - School Superint", elected=False)]
    r = sr.resolve("Greg Martineau", seats, 1)
    assert (r["role"], r["role_kind"], r["role_source"]) == ("Superintendent of Schools", "staff", "schools.yaml")
    assert sr.resolve("Steve Mucci", seats, 1)["role"] == "Principal, Woodward School"
    assert sr.hand_kept_staff("none", tmp_path) == []


def test_summary_input_lists_speakers_with_roles():
    from towndigest.ai.summarize import speaker_block
    meta = {"caption_kind": "whisper", "diarized": True, "speakers": {
        "S0": {"name": "Lisa Braccio", "role": "Chair", "role_kind": "chair", "seconds": 600},
        "S1": {"name": "Tom Truong", "role": "Member", "role_kind": "member", "seconds": 100},
        "S2": {"name": "Bob Smith", "role": "Engineer for the applicant", "role_kind": "applicant", "seconds": 400},
        "S3": {"name": "Bob Smith", "seconds": 50},
        "S4": {"name": "Ann Roy", "seconds": 10},
        "S5": {"name": None, "seconds": 900}}}
    b = speaker_block(meta)
    assert b.splitlines()[1:4] == ["- Lisa Braccio: Chair of this board", "- Bob Smith: Engineer for the applicant",
                                   "- Tom Truong: member of this board"]
    assert "Ann Roy" not in b
    assert speaker_block({"caption_kind": "auto"}) == ""
