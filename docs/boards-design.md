# Boards and committees: a page for every board

Goal: list every board, committee, commission and elected office, and give each one a page that answers
*who is on it, how they got there, why it exists, when it meets, what it decides or recommends, and what it has done.*

## Pages

- `/boards`: every body in one table, grouped by what it looks after (same groups as the /government chart).
  Each row shows how the seats are filled (**Elected**, **Appointed by the Select Board**, **Appointed by the
  Moderator**, **Ex officio / mixed**), whether it's standing, ad hoc (with its end point), regional or state-run,
  what it does (decides / recommends / advises / manages), seats and open seats, last and next meeting. Filters:
  elected/appointed, standing/ad hoc, area. Search by name.
- `/boards/<slug>`: one board.
  1. Header: name, icon, selection badge, kind badge, one-line purpose, seat grid.
  2. **Why does it exist?** The full charge first (`getChargeDoc`: a Document Center file with "charge" and the board's name in
     its title, newest version; else the law on malegislature.gov or the page that describes it), then the charge in plain words, the legal basis (Massachusetts General Laws section, town bylaw,
     Town Meeting vote, Select Board charge), its powers, who it reports or recommends to, sunset/deliverable for
     ad hoc committees. Every line cited (document page with a verbatim quote, or a law link).
  3. **What has it done?** (`BoardResults`, components/board-work.tsx) Milestones: the profile's outcomes, with summarized
     meetings newer than them on top (rules), so the list is never older than the record. Beside them the latest votes,
     without minutes and other housekeeping. Research adds the counts.
  4. **Who makes the final decision?** (`FinalSayPath`) This board → the boards it recommends to → Town Meeting → voters, each
     with the items that were its to decide (`lib/final-say.ts` reads a summary's `decided_by_body`; the furthest step named
     wins). A board set up around one subject also shows Town Meeting's votes on it.
  4b. **What have other boards asked of it?** Still open, taken up, boards it works with; plain mentions folded.
  5. **Meetings**: next meetings (agenda posted or not) and the latest ones with their headlines.
  6. **Who serves**: the Town Clerk roster (seat, role, term end, open seats, appointed-by title), the board's own
     page roster (chair, emails), and **Members over time**: person × year grid from the annual reports (2013–) and
     roster snapshots.
  7. Links: annual-report history (`/government/<history id>`), topics it works on, open questions (gaps).
- `/government` tiles and "Every board" link point to the board pages; `/who-serves` cards link there too.

## Data

| Layer | Where | How |
|---|---|---|
| Charter: selection, appointed by, kind, legal basis, charge, powers, sunset | `towns/<slug>/boards/<board>.yaml`, `charter:` | Haiku (`town-reader`) from an evidence pack, quotes checked; editors fix by hand (`by: human` is never overwritten) |
| Profile: what it does in practice, focus, pattern, outcomes, good to know | same file, `profile:` | Sonnet (`town-writer`) from the board's meeting items + annual-report history; refs checked |
| Roster now, open seats, term ends | `roster_entries` (Town Clerk PDF), `board_members` (board page) | live |
| Meetings, decision counts, referrals | `meetings`, `meeting_summaries.items[].decision` | live, rules |
| Members over time | `content/government/history.json` (annual-report staff by year) + roster snapshots | rules |

Static parts build into `web/content/government/boards.json` with
`cd worker && .venv/bin/python -m towndigest.board_profiles --town southborough-ma --build` (no database needed;
`--check` validates only).

### Board file

```yaml
slug: planning-board          # = boards.slug where the board has meetings; else slugified roster name
name: Planning Board
roster_names: [Planning Board]  # Town Clerk roster headings that are this board
history: planning-board       # department history id, if any
area: development             # /government group
parent: null                  # subcommittees: the parent board's slug
charter:
  by: agent                   # agent | human
  kind: standing              # standing | ad_hoc | regional | state | office | subcommittee | joint
  selection: elected          # elected | appointed | mixed | ex_officio
  appointed_by: []            # select-board | moderator | town-administrator | planning-board | school-committee | ...
  seats: 5
  term_years: 5
  basis: mgl                  # mgl | bylaw | town_meeting | select_board | state | intermunicipal | unknown
  law: "M.G.L. c. 41, § 81A"
  established: "1955"         # as printed, or null
  charge: "..."               # 1-3 plain sentences
  powers: decides             # decides | recommends | advises | manages | mixed
  decides: ["subdivision plans", "site plan review"]
  recommends_to: [town-meeting]
  ends: null                  # ad hoc: what finishes it ("after the building opens", "2027 report")
  cites: [{doc: 154, page: 210, quote: "...", supports: [basis, charge]}]
profile:
  by: agent
  summary: "..."
  focus: ["..."]
  pattern: "..."
  outcomes: [{date: 2026-04-11, what: "...", kind: decided, ref: "mi:2140:3"}]
  good_to_know: ["..."]
```

Every charter fact sits on a cite whose `quote` the validator finds on that page (`doc`) or that is a law link
(`url`, malegislature.gov). A fact with no source is left null and the page says "the record doesn't say" rather
than guessing. Outcome refs: `mi:<meeting>:<item index>` (meeting-summary item) or `doc:<id>:<page>`.

## Hand-off (agents)

1. `--export DIR [--board SLUG ...]` writes `board-charter-in-<slug>.md` (every body) and `board-profile-in-<slug>.md`
   (bodies with 2+ summarized meetings or an annual-report history), plus `boards-shared.md` (instructions, schema).
   Evidence: roster seats and titles; the board's annual-report sections by year; document pages that name the board
   next to "established", "charge", "General Laws", "bylaw", "appointed by" (charges, warrants, Town Meeting minutes);
   its meeting-summary items oldest first with decision fields and refs; rule counts.
2. `town-reader` (Haiku) writes `board-charter-out-<slug>.json`; `town-writer` (Sonnet) writes
   `board-profile-out-<slug>.json`. Each runs `--validate FILE` until OK.
3. Spot-check on the main model, then `--import FILES` (merges into the board file, keeps `by: human` sections), then
   `--build`.

Refresh: re-export profiles when a board has 3+ new summarized meetings (later: a nightly gate, like `dossier_gate`).

## Not yet

- The General Bylaws (eCode360 refuses automated reads): collect them as documents (a person downloads the PDF, or the
  Town Clerk's copy) so bylaw-based committees cite the bylaw text itself.
- More roster snapshots over time make "Members over time" precise between annual reports.
- Attendance per member from minutes (`attendance.py` already reads "Members present").
