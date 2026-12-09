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

## Decide the scope first

| The user says | Scope |
|---|---|
| "refresh", "process new content" | everything whose input changed (default) |
| "reprocess the October meetings", "redo meeting 812" | those meetings, with `--redo` |
| "card document 6039", "card the 2019 annual report" | those documents |
| "add a topic for X", "follow X" | create the topic (ask for or propose title, brief, search terms, exclude terms), then sweep it |
| "boost X", "feature X in the Five" | admin change only: `topics update --id X --boost 20 --reason R [--until D]` or `--featured`; confirm level, reason and end date first. Boosts are shown on the site |
| "review the topic queue" | `topics proposals`, then `topics decide ID merge --into X` / `create` / `reject` (or the admin Topics tab) |

Bulk reprocessing (more than ~40 meetings or ~20 documents): state the count and ask before starting.

## Steps

### 0. Status — *built*
`enrich status --town southborough-ma`: topics, evidence, review queue, documents without cards, meetings new or changed.
Tell the user what's waiting per step before running anything large.

### 1. Read (OCR)
Runs on its own in the `ocr` service. Only act on documents whose text is missing: `extract --missing --town southborough-ma`.

### 2. Meeting summaries — `town-reader` (Haiku) — *built*
`summarize --town southborough-ma --export DIR [--since D --until D | --meeting ID ... --redo]` → one
`summary-in-<id>.md` each (the exact prompt the API path sends, with KNOWN TOPICS and their briefs); agents write
`summary-out-<id>.json` and run `summarize --validate FILE` until OK (it also warns about dollar amounts not printed in
the documents); spot-check, then `summarize --town southborough-ma --import DIR/summary-out-*.json`.
Importing rebuilds the meeting's topic evidence; an item with a new topic id creates a `discovered` topic.

### 3. Document cards — `town-reader` (Haiku) — *built*
`cards --town southborough-ma --export DIR --doc ID ...` (or `--doc-type report --high-value`), agents write
`card-out-<doc>-<part>.json` and run `cards --validate` until OK, spot-check, then `cards --import`.
Importing rebuilds the document's topic evidence; initiative ids that aren't topics go to the review queue.

### 4–5. Match and judge — `town-triage` (Haiku) — *Phase 2*
`topics match --town southborough-ma [--topic ID]`, then `topics export --judge DIR`; agents write
`topic-judge-out-*.json` per the guide; `topics validate`, then `topics import`.

### 6. Reconcile new topic ids — main model
*Built:* the review queue (`topics proposals`; name-based suggestions only). *Phase 2:* `topics export --reconcile DIR`
for a model pass. Until then you can draft recommendations yourself from `topics proposals` (it needs the whole topic list
in view), but **the user decides**: list your recommendations in the report; run `topics decide` only for the ones they approve.

### 7. Dossiers — `town-writer` (Sonnet) — *Phase 2*
`topics export --dossier DIR` for topics with new evidence; one agent per ~5 topics; validate, spot-check one, import.

### 8. Rank — *Phase 4* (`topics rank`). Until then the site ranks on each request; read the Five from the home page.

## Running agents

- One agent per batch of independent items, several in parallel. Haiku for steps 2, 3, 5 (`town-reader`, `town-triage`),
  never Opus. See CLAUDE.md.
- Each brief is self-contained: the input files, the output file names, the schema file, the validator command, and
  "follow docs/ai-writing-guide.md". Agents start with no context.
- Brief template:
  > Read `docs/ai-writing-guide.md` (section *<step>*). Inputs: `<DIR>/<pattern>` files <list>. For each, write
  > `<DIR>/<out-name>` matching `<schema file>`. Run `<validator> <file>` until it prints OK. Reply one line per item:
  > `id | OK or problem | headline`, then any new topic ids with one line each on why no known topic fit.

## Check before importing

- Validators pass for every file (the importers re-check, but fix first).
- Spot-check on the main model: one output per agent, compared with its source. Look for invented numbers, wrong
  topic ids, missing must-know items, and quotes that don't support the claim.
- Anything wrong in more than one file from the same agent: re-run that agent's batch, don't hand-patch.

## Report

End with: what was processed per step (counts), new topic ids and proposals waiting for review, topics added to or
dropped from the Five, rejected files and why, and steps skipped because they aren't built yet.
