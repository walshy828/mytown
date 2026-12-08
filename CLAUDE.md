# mytown (Town Dashboard)

Python worker (`worker/`, package `towndigest`), Postgres 17 in Docker (`127.0.0.1:5433`), Next.js web app (`web/`, :3000).
Plans and ideas live in [ROADMAP.md](ROADMAP.md).

## Delegating to subagents: use the cheapest model that can do the job

When Claude (in Claude Desktop / Claude Code) does content work for this project itself, delegate it to subagents on a smaller model
instead of doing it on the main model or spawning subagents that inherit it:

| Work | Agent | Model |
|---|---|---|
| Summarize meetings or documents, write document cards, read scanned PDFs / page images | `town-reader` | haiku |
| Categorize, sort, triage or tag items (document titles, topics, goal tags) | `town-triage` | haiku |
| Broad read-only code search | `Explore` | haiku or sonnet |
| Reconcile across batches (merge topic ids, resolve entities), design, code changes, final review | main model | — |

- Always pass `model: "haiku"` (or use the agents above) for bulk reading and classifying. Do not use Opus for it.
- Split bulk work into batches of independent items and run several agents in parallel. Give each a self-contained brief
  (input files, output files, schema, validator), since agents start with no context.
- Check what the agents return (validate the files, spot-check content) on the main model before importing anything.
- Run OCR with `towndigest extract` first. Have an agent look at page images only where OCR confidence is low.

## Document catalog triage (Phase 1)

Titles that the rules in `worker/towndigest/catalog.py` can't sort wait in `doc_catalog` with no `doc_type`. To sort them here:

1. `towndigest catalog --town southborough-ma --export <dir>` writes `triage-in-NNN.json` batches (200 titles each,
   with the instructions and output format inside).
2. Run one `town-triage` (Haiku) agent per few batches, in parallel. Each writes `triage-out-NNN.json` next to its input.
3. Spot-check a sample on the main model, then `towndigest catalog --town southborough-ma --import <dir>/triage-out-*.json`.

Rows set by hand (`triage_by = 'human'`) are never overwritten.

## Document cards (Pass A)

1. `towndigest cards --town southborough-ma --export <dir> --doc ID ...` (or `--doc-type report --high-value`) writes one
   `card-in-<doc>-<part>.md` per part (instructions + text), `document_card.schema.json` and `cards-manifest.json`.
   Parts that already have a current card are skipped.
2. One `town-reader` (Haiku) agent per few parts. Each writes `card-out-<doc>-<part>.json` and runs
   `towndigest cards --validate <file>` until OK (the validator checks each quote is on the page it cites).
3. Spot-check, then `towndigest cards --town southborough-ma --import <dir>/card-out-*.json`.

## Working notes

- The town site needs a 3-second request pace (`PoliteClient`). Don't burst it.
- The worker and web images bake in the code. After changing worker or web code, the containers stay stale until rebuilt.
  Rebuilding the worker ends a catalog run in progress. Rebuild the `ocr` service alone with `--no-deps`, or compose
  restarts the worker too.
- Tests: `cd worker && .venv/bin/python -m pytest -q`. The database tests need `DATABASE_URL` pointing at `localhost:5433`.
