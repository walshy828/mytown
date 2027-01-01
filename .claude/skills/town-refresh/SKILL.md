---
name: town-refresh
description: Process new or changed town content for the mytown dashboard - meeting summaries, document cards, topic matching, reconciling topic ids, topic dossiers and ranking - using Haiku subagents. Use when asked to "refresh the town data", "process new content", "run the summaries", "reprocess" meetings or documents, or to add a topic (e.g. "add a topic for Costco") and find content about it.
---

# Town refresh

The process is designed in [docs/enrichment-design.md](../../../docs/enrichment-design.md) §3; what the agents write is
in [docs/ai-writing-guide.md](../../../docs/ai-writing-guide.md). Each step below says whether its commands exist yet.
**If a step's commands are not built, say so in the report and skip it. Don't improvise scripts for it.**

Town: `southborough-ma`. Commands run from `worker/` as `.venv/bin/python -m towndigest.cli ...` with `DATABASE_URL`
pointing at `localhost:5433`. Work folder: `data/southborough-ma/work/<YYYY-MM-DD-HHMM>/` (one per refresh).

The same steps are MCP tools on the `mytown` server (`.mcp.json`): `enrichment_status`, `find_topic_content`,
`export_work`, `validate_work`, `import_work`, topic edits. Either way works; the CLI is used below. The worker also runs summaries, matching and ranking by itself after every
daily collection (an "Enrichment" run in the admin Run history), so a refresh here is mostly cards, judging, the review
queue and topic pages. Where you can't
start subagents (Claude Desktop), do a few tasks inline with `read_work_file` + `submit_work`.

## Decide the scope first

| The user says | Scope |
|---|---|
| "refresh", "process new content" | everything whose input changed (default) |
| "reprocess the October meetings", "redo meeting 812" | those meetings, with `--redo` |
| "card document 6039", "card the 2019 annual report" | those documents |
| "add a topic for X", "follow X", "find everything on X" | check it doesn't exist under another name (`topics proposals`, admin Topics tab); create it or set its terms (propose title, brief, search terms, exclude terms and confirm), then steps 4–5 and 7 for that topic only |
| "boost X", "feature X in the Five" | admin change only: `topics update --id X --boost 20 --reason R [--until D]` or `--featured`; confirm level, reason and end date first. Boosts are shown on the site |
| "review the topic queue" | `topics proposals`, then `topics decide ID merge --into X` / `create` / `reject` (or Admin → Review queue) |

Bulk reprocessing (more than ~40 meetings or ~20 documents): state the count and ask before starting.

## Steps

### 0. Status — *built*
`enrich status --town southborough-ma`: topics, evidence, review queue, documents without cards, meetings new or changed.
Tell the user what's waiting per step before running anything large.
Then `budget --town southborough-ma`: per step, items and tokens (in / out) by impact tier. Default scope is the
**high tier**; quote its token estimate, and ask before running medium or low (catch-up) work.

### 1. Read (OCR)
Runs on its own in the `ocr` service. Only act on documents whose text is missing: `extract --missing --town southborough-ma`.

### 2. Meeting summaries — `town-reader` (Haiku) — *built*
`summarize --town southborough-ma --export DIR [--since D --until D | --meeting ID ... --redo]` → one
`summary-in-<id>.md` each (the API path's prompt, with cleaned text; KNOWN TOPICS gives briefs only for topics the
meeting names), plus `summaries-shared.md` (instructions, read once per agent); agents write
`summary-out-<id>.json` and run `summarize --validate FILE` until OK (it also warns about dollar amounts not printed in
the documents); spot-check, then `summarize --town southborough-ma --import DIR/summary-out-*.json`.
Importing rebuilds the meeting's topic evidence; an item with a new topic id is held, and recommended in the review queue when it keeps coming back.

### 2b. Meeting previews — `town-reader` (Haiku) — *built*
For meetings in the next two weeks whose agenda or packet is new or changed (the nightly `previews` step does the same
with the API): `towndigest previews --town X --export DIR [--days 14] [--meeting ID ...]` → one agent per few
`prep-in-<meeting>.md` (one alone for a big packet), each writes `prep-out-<meeting>.json` and runs
`previews --validate` until OK → spot-check one with a packet → `previews --town X --import DIR/prep-out-*.json`.
An agenda with no items passes with a caveat. Import refuses a file when the agenda or packet changed since export.

### 3. Document cards — `town-reader` (Haiku) — *built*
`cards --town southborough-ma --export DIR --tier high` (highest impact first; `--tier medium|low` to go further, or
`--doc ID ...`). Skip-tier documents (property listings, no text, marked not worth reading) are never exported. Agents write
`card-out-<doc>-<part>.json` and run `cards --validate` until OK, spot-check, then `cards --import`.
The export also writes `cards-shared.md` (instructions): each agent reads it once, then only its parts.
Text is cleaned first (headers, page numbers, spacing; a page repeated from another document points to it).
Importing rebuilds the document's topic evidence; initiative ids that aren't topics go to the review queue.

### 4–5. Match and judge — `town-triage` (Haiku) — *built*
- Passages: `topics chunk --town southborough-ma` (only new or changed text; the worker also does this after every
  collection run, then matches the new passages against every topic's search terms).
- Match: `topics match --town southborough-ma [--topic ID]` searches every stored passage (no AI). At most 3 passages per
  document per topic; passages from a meeting the topic already has a summary item for are skipped.
- Judge: `topics export --town southborough-ma --judge DIR [--topic ID]` writes `judge-in-NNN.json` (25 passages, one
  topic each; instructions inside). One `town-triage` agent per 2 files writes `judge-out-NNN.json` and runs
  `topics validate FILE` until OK (quotes must be in the passage). Spot-check a few "about" and "not" verdicts against
  the passages, then `topics import --town southborough-ma DIR/judge-out-*.json`. High/medium confidence becomes
  evidence; low is stored as proposed.
- Noisy terms: `topics terms --town southborough-ma` lists terms judged "not" in half of 8+ passages (`topics match`
  prints them too). Propose a tighter term to the user (don't change it yourself): `"PILOT"` (exact case) or
  `needs assessment + youth | family` (only with one of those words). `topics match` then drops the pending passages
  the new term no longer matches.
- A topic with no search terms is never matched: for "find everything on X", set terms first
  (`topics update --id X --terms "a, b"`; confirm them with the user).

### 6. Reconcile new topic ids — `town-triage` (Haiku) or main model — *built*
`topics export --town southborough-ma --reconcile DIR` writes `reconcile-in-NNN.json` (60 queue entries + the topic list).
Agents write `reconcile-out-NNN.json` (merge / create / reject, each with a reason) and validate; spot-check, then
`topics import`. This only stores a recommendation on each queue entry: **the user decides** in Admin → Review queue
(the recommendation is shown and pre-filled) or tells you which to apply with `topics decide`.

### 7. Topic pages — `town-writer` (Sonnet) — *built*
**Default: tonight's slice.** `towndigest freshness --town southborough-ma` (also run by the nightly `freshness` step)
picks the topics to rewrite today: material evidence only (votes, scheduled decisions, dollar figures, dates, "about"
passages), a weekly cool-down per topic, a decision within 7 days or editor additions first,
then tier, up to the daily token allowance (`--allowance N`, `--auto-tiers high`). Run steps 7 and 7b and the story export with
`--tonight` instead of whole exports: `topics export --dossier DIR --tonight`, import, then `--roadmap DIR --tonight`,
import, then `--story DIR --tonight`, then `--latest DIR --tonight` (the partial pass: topics whose only change is new
meeting items since a page under 30 days old, or one still in cool-down, get just The latest + next step rewritten; one
`town-reader` (Haiku) agent per few `latest-in-<topic>.md`, writes `latest-out-<topic>.json`, `topics validate`, then
`topics import`). Quote the slice's token total first. Medium/low topics outside the auto tiers are
listed under `ask`: ask before running them. A whole export (no `--tonight`) is for when the user asks for a catch-up.
`topics export --town southborough-ma --dossier DIR [--topic ID]` writes `dossier-in-<topic>.md` for topics whose
rewrite is due (Five topics, a new meeting item, 3+ new passages, editor additions, no page yet; `--topic ID` forces one). One `town-writer` agent per ~4 topics writes `dossier-out-<topic>.json` and validates
(key numbers must be printed in the evidence; timeline meetings must be in it). Read one whole page yourself against its
evidence before `topics import`. The title is never changed by the writer.
Editors' decisions are already in each task (REMOVED BY THE EDITOR, EDITOR ADDITIONS) and the import re-checks them:
`topics import` returns `honoured` per topic (removals kept out, additions built on, restated removals and duplicate
editor numbers dropped, timeline events skipped). A topic with `dropped_restated_removals` means the writer ignored an
editor removal: read that page again before the next run.

### 7b. Roadmaps — `town-writer` (Sonnet) — *built*
`topics export --town southborough-ma --roadmap DIR [--topic ID] [--redo]` writes `roadmap-in-<topic>.md` for open
topics with no roadmap or one older than their page (run it after step 7). One `town-writer` agent per ~4 topics writes
`roadmap-out-<topic>.json`: 3-7 stages of the current round (this year's budget, not last year's), each with the
meeting items behind it, and one stage on the NEXT DEADLINE date. Validate, read one against its items, then
`topics import`. Home's Five cards and the topic page draw the same stages (`roadmapPath` in
`web/src/lib/decision-path.ts`). A roadmap with `by = 'human'` is never overwritten.

### 8. Rank — *built*
`topics rank --town southborough-ma` snapshots today's scores and reports the Five and what changed (the nightly
enrichment run does this too). Put the Five before/after in the report.

### 9. Schools plans — `town-reader` (Haiku) — *built*
`python -m towndigest.schools --pending`, then `--export`, `--validate`, `--draft` and `--apply`: CLAUDE.md, "Schools page", "Drafting that update from a new packet".

### 10. Hand-kept pages (the refresh plan) — main model, `town-reader` for packets — *built*
`towndigest refresh-plan --town southborough-ma` lists the pages kept by hand that are due, why, and links to what is new
(`--json` adds each entry's `steps`). When asked to refresh one, or all that are due, take them one at a time:
1. Read the entry's steps in `towns/southborough-ma/refresh.yaml` and the CLAUDE.md section on that page.
2. Compare the page's file with every meeting and document since `checked`, not only the ones listed.
3. Show the user what would change (old, new, source) before saving. Changes of judgment (`likely` on /borrowing, hand-written sentences) need their yes.
4. Run the file's own check and build, look at the page, then `towndigest refresh-plan --town southborough-ma --done ID`, also when nothing had to change.
In a general "refresh the town data", only report what is due; don't start these unless asked. A `medium` or `large` one needs a token estimate first.

## Running agents

- One agent per batch of independent items, several in parallel. Haiku for steps 2, 3, 5 (`town-reader`, `town-triage`),
  never Opus. See CLAUDE.md. Where you can't start subagents (Claude Desktop), don't write summaries or cards inline
  on a bigger model: leave them for Claude Code or the nightly API run.
- Batch by size, not count: about 100,000 characters of task files per agent (the manifest gives `chars`); a part
  bigger than that gets an agent of its own. An agent's context grows with every file it reads.
- Each brief is self-contained: the input files, the output file names, the schema file, the validator command, and
  "follow docs/ai-writing-guide.md". Agents start with no context.
- Brief template:
  > Read `docs/ai-writing-guide.md` (section *<step>*) and `<DIR>/<kind>-shared.md` (cards and summaries) once.
  > Inputs: `<DIR>/<pattern>` files <list>. For each, write `<DIR>/<out-name>` matching `<schema file>`. Run
  > `<validator> <file>` until it prints OK; fix what it reports with Edit, don't rewrite the file. Reply one line per item:
  > `id | OK or problem | headline`, then any new topic ids with one line each on why no known topic fit.

## Check before importing

- Validators pass for every file (the importers re-check, but fix first).
- Spot-check on the main model: one output per agent, compared with its source. Look for invented numbers, wrong
  topic ids, missing must-know items, and quotes that don't support the claim.
- Anything wrong in more than one file from the same agent: re-run that agent's batch, don't hand-patch.

## Report

End with: what was processed per step (counts), new topic ids and proposals waiting for review, topics added to or
dropped from the Five, rejected files and why, and steps skipped because they aren't built yet.
Then the editor's decisions the run kept to: from `enrich --town southborough-ma status` (or `enrichment_status`) the live editor curations,
additions and corrections, and from each `topics import` the `honoured` counts per topic. Name every correction that
now needs review (`corrections_needing_review`, listed by `list_curations` or Admin → Corrections): the AI rewrote that
source and the editor's correction no longer fits, so the editor must redo or undo it. Never change editor decisions
yourself during a refresh.
