"""towndigest CLI.

  towndigest migrate                       apply db/migrations and sync towns/*.yaml
  towndigest run --town southborough-ma [--sources agendacenter,vacancies] [--since-days 180] [--ahead-days 14]
                 [--since 2026-01-01 --until 2026-03-31]   (a custom run: exactly those dates)
  towndigest serve [--port 8077]           migrate, then scheduler + Run-now API (what Docker runs)
  towndigest towns                         list configured towns and their sources
  towndigest schedule --town X [--runs-on NAME|'*'] [--pause | --resume]   show or change the timed jobs (Admin → Schedule)
  towndigest unpause --town X --source agendacenter   resume a source paused after connection refusals
  towndigest boards merge --town X [--apply]   fold the Agenda Center's duplicate school boards into the canonical ones (dry run by default)
  towndigest summarize --town X [--since-days 21]   AI summaries for changed meetings (+ Claude Desktop import/export)
  towndigest summarize --town X --export DIR [--meeting ID ...] [--since D --until D] [--redo]   hand-off to agents
  towndigest summarize --validate FILE...  check summary-out files
  towndigest summarize --town X --import FILE...   store checked meeting summaries
  towndigest topics sync|proposals --town X   rebuild topic evidence from summaries + cards; list the review queue
  towndigest topics areas --town X            add the starter topic areas and propose groupings (towns/X/topic_areas.yaml)
  towndigest topics create --town X --title T [--id ID] [--brief B] [--terms "a, b"] [--exclude "c"] [--parent P]
  towndigest topics update --town X --id ID [--title ..] [--brief ..] [--terms ..] [--boost 0|10|20|35 --reason R --until D]
                                       [--featured | --not-featured] [--hide | --unhide] [--status open|watching|closed]
  towndigest topics merge --town X ALIAS INTO   make ALIAS another name for INTO
  towndigest topics decide --town X PROPOSAL merge|create|reject [--into ID] [--title T]
  towndigest topics chunk --town X [--limit N]   index new/changed document text and match it to topics
  towndigest topics match --town X [--topic ID ...]   passages matching topics' search terms -> candidates (no AI)
  towndigest topics export --town X --judge DIR | --reconcile DIR | --dossier DIR | --roadmap DIR | --story DIR | --latest DIR [--topic ID ...] [--limit N] [--redo] [--tonight]
  towndigest topics validate FILE...       judge-out / reconcile-out / dossier-out / roadmap-out / story-out / latest-out files (no database needed)
  towndigest topics import --town X FILE...   store checked judge / reconcile / dossier files
  towndigest enrich status --town X        what the refresh process has waiting (docs/enrichment-design.md)
  towndigest enrich run --town X [--steps summaries,match,judge,rank] [--topic ID]   server-mode enrichment run
  towndigest topics rank --town X [--limit DAYS]   snapshot today's topic scores (and rebuild DAYS of history first)
  towndigest mcp --town X [--read-only]    MCP server on stdio: ask questions, run the refresh hand-off
  towndigest digest --town X [--end 2026-12-05] [--no-push]   weekly digest + topic updates (+ ntfy push)
  towndigest catalog --town X [--export DIR] [--import FILE...]   document catalog counts and model triage hand-off
  towndigest cards --town X --export DIR [--doc ID] [--doc-type T] [--high-value]   document cards (Pass A) hand-off
  towndigest cards --town X --export-chunk DIR [--format canonical|chat|gemini|openai|grok] [--max-files N] [--skip-low-ocr]
                                           [--max-chars N] [--split-chars N]
                                           self-contained JSONL chunk + prompt for external APIs / agents
  towndigest cards --validate FILE... [--manifest FILE]   check card-out or JSONL output files (schema, pages, quotes)
  towndigest cards --town X --import FILE... [--manifest FILE] [--provider P] [--model M]   store checked document cards
  towndigest previews --town X --export DIR [--meeting ID ...] [--days 14] [--redo] | --import FILE...
  towndigest headlines --town X --export DIR [--meeting ID ...] [--redo] | --import FILE... [--force]
  towndigest headlines --validate FILE...  meeting headlines (Pass H): newspaper headline per summary (Headlines page)
  towndigest previews --validate FILE...   meeting previews (Pass P): agenda + packet, item by item, for meeting prep
  towndigest discussion --town X --export DIR (--meeting ID ... | --topic ID | --since DATE) [--redo] | --import FILE...
  towndigest discussion --validate FILE... discussion notes (Pass N): who argued what on each item, from its transcript slice
  towndigest school-posts --town X --export DIR | --validate FILE... | --import FILE... | --five
                                           school newsletter summaries and each school's weekly Five
  towndigest transcribe --town X --export DIR (--meeting ID ... | --board SLUG [--since D]) [--redo]
                                           enhanced transcripts: jobs for tools/mac-transcribe (Whisper + speakers on a Mac)
  towndigest transcribe --compare FILE...  side by side with the YouTube captions (compare-*.md, names-*.json)
  towndigest transcribe --town X --import FILE... [--names NAMES.json] | --restore VIDEO_ID
  towndigest town-meeting --town X --load [--meeting KEY] | --check | --discover | [--meeting KEY]   Town Meeting articles
  towndigest transcribe --town X --speakers FILE...            match voices with people already named, prefill names, write the agent's digest
  towndigest transcribe --town X --apply-suggestions FILE...   check the agent's speakers-out files and fill the names file
  towndigest transcribe --town X --enroll-all | --voices | --forget NAME     the voice library (docs/manual-processes.md)
  towndigest transcribe --town X --range [--meeting ID [--start S --end S]] [--dry-run] [--force]
                                           where a meeting really starts/ends in its video (music before a Town Meeting)
  towndigest transcribe --town X --roles [--meeting ID ...]    redo speakers' roles from the rosters in effect on each meeting date
  towndigest extract <file-or-url>         text of a PDF, OCR'ing scanned pages (JSON)
  towndigest extract --missing --town X [--dry-run]   re-read stored PDFs that came back (nearly) empty
  towndigest ocr-worker [--jobs N] [--page-threads M] [--once]   read the download queue (what the ocr service runs)
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import sys
import threading
from datetime import date

from . import db
from .config import Settings, load_towns
from .runner import date_or_none, run_town, to_json


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="towndigest")
    p.add_argument("-v", "--verbose", action="store_true")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("migrate")
    sub.add_parser("towns")
    r = sub.add_parser("run")
    r.add_argument("--town", required=True)
    r.add_argument("--sources", default="")
    r.add_argument("--since-days", type=int)
    r.add_argument("--ahead-days", type=int)
    r.add_argument("--since", type=date_or_none, help="custom run: first meeting date (YYYY-MM-DD)")
    r.add_argument("--until", type=date_or_none, help="custom run: last meeting date (YYYY-MM-DD)")
    r.add_argument("--backfill", action="store_true", help="mark the run as a backfill")
    r.add_argument("--set", action="append", default=[], metavar="SOURCE.KEY=VALUE",
                   help="override a source option for this run, e.g. documents.backfill_per_run=7000")
    cat = sub.add_parser("catalog", help="document catalog: counts, export untriaged titles, import triage")
    cat.add_argument("--town", required=True)
    cat.add_argument("--export", metavar="DIR", help="write untriaged titles as triage-in-NNN.json batches")
    cat.add_argument("--batch", type=int, default=200)
    cat.add_argument("--limit", type=int)
    cat.add_argument("--import", dest="imports", nargs="+", metavar="FILE", help="triage-out JSON files to import")
    cat.add_argument("--by", default="model:claude-haiku", help="triage_by label for imported rows")
    cat.add_argument("--retriage", action="store_true", help="re-run the title rules on rule-sorted and unsorted rows")
    cat.add_argument("--sort", action="store_true", help="sort the waiting titles with the API now (enrich step sort-titles)")
    cat.add_argument("--sort-test", type=int, metavar="N", help="run the API over N titles already sorted (--sorted-by) and list where it differs; stores nothing")
    cat.add_argument("--sorted-by", default="human", help="with --sort-test: the triage_by value or LIKE pattern to compare with")
    cat.add_argument("--dry-run", action="store_true", help="with --retriage: list what would change, change nothing")
    cd = sub.add_parser("cards", help="document cards (Pass A): export parts for an agent or external API, validate, import")
    cd.add_argument("--town")
    cd.add_argument("--export", metavar="DIR", help="write card-in-<doc>-<part>.md tasks for parts without a current card")
    cd.add_argument("--export-chunk", metavar="DIR",
                    help="write a self-contained JSONL chunk (cards-chunk.jsonl + cards-prompt.md) for an external API/agent")
    cd.add_argument("--format", choices=["canonical", "chat", "gemini", "openai", "grok"], default="canonical",
                    help="JSONL request format for --export-chunk (default: canonical; chat = web chat upload + paste)")
    cd.add_argument("--max-chars", type=int, help="with --export-chunk: stop after this many characters of text")
    cd.add_argument("--split-chars", type=int, help="with --export-chunk: split into cards-chunk-01.jsonl, -02, ... of at most this many characters")
    cd.add_argument("--doc", type=int, action="append", default=[], help="only this document id (repeatable)")
    cd.add_argument("--doc-type", help="only catalog documents of this type")
    cd.add_argument("--high-value", action="store_true", help="only must-read documents")
    cd.add_argument("--limit", type=int, help="at most this many documents")
    cd.add_argument("--max-files", type=int, help="at most this many pending part files")
    cd.add_argument("--tier", choices=["high", "medium", "low"], default="low",
                    help="lowest impact tier to export, highest first (default low: all but skip; see `budget`)")
    cd.add_argument("--skip-low-ocr", action="store_true",
                    help="with --export-chunk: skip parts with low-confidence OCR pages")
    cd.add_argument("--redo", action="store_true", help="export parts that already have a current card too")
    cd.add_argument("--validate", nargs="+", metavar="FILE", help="check card-out or JSONL output files; no database needed")
    cd.add_argument("--import", dest="imports", nargs="+", metavar="FILE", help="card-out or JSONL output files to store")
    cd.add_argument("--manifest", metavar="FILE",
                    help="cards-manifest.json path when validating/importing JSONL from another folder")
    cd.add_argument("--provider", help="provider label override for imported cards (e.g. gemini, openai, grok)")
    cd.add_argument("--model", default=None,
                    help="model name for --export-chunk (openai/grok) or label override for --import")
    pv = sub.add_parser("previews", help="meeting previews (Pass P): agenda + packet item by item, for meeting prep")
    pv.add_argument("--town")
    pv.add_argument("--export", metavar="DIR", help="write prep-in-<meeting>.md tasks for upcoming meetings without a current preview")
    pv.add_argument("--meeting", type=int, action="append", default=[], help="only this meeting id (repeatable)")
    pv.add_argument("--days", type=int, default=14, help="export meetings this many days ahead (default 14)")
    pv.add_argument("--redo", action="store_true", help="export meetings that already have a current preview too")
    pv.add_argument("--validate", nargs="+", metavar="FILE", help="check prep-out files; no database needed")
    pv.add_argument("--import", dest="imports", nargs="+", metavar="FILE", help="prep-out files to store")
    pv.add_argument("--model", default="claude-haiku", help="model label for imported previews")
    hl = sub.add_parser("headlines", help="meeting headlines (Pass H): a newspaper headline per summary, for the Headlines page")
    hl.add_argument("--town")
    hl.add_argument("--export", metavar="DIR", help="write headlines-in-NNN.json batches for summaries without a headline")
    hl.add_argument("--meeting", type=int, action="append", default=[], help="only this meeting id (repeatable)")
    hl.add_argument("--redo", action="store_true", help="export meetings that already have a headline too")
    hl.add_argument("--batch", type=int, default=25, help="meetings per batch file (default 25)")
    hl.add_argument("--validate", nargs="+", metavar="FILE", help="check headlines-out files against the in file beside each; no database")
    hl.add_argument("--import", dest="imports", nargs="+", metavar="FILE", help="headlines-out files to store")
    hl.add_argument("--force", action="store_true", help="replace headlines meetings already have (an editor's too)")
    hl.add_argument("--model", default="claude-haiku", help="model label for imported headlines")
    dn = sub.add_parser("discussion", help="discussion notes (Pass N): positions, reasons and consensus per meeting item, from the transcript")
    dn.add_argument("--town")
    dn.add_argument("--export", metavar="DIR", help="write discussion-in-<meeting>.md/.json for items whose notes are missing or stale")
    dn.add_argument("--meeting", type=int, action="append", default=[], help="only this meeting id (repeatable)")
    dn.add_argument("--topic", help="only items on this topic, in every meeting with a transcript")
    dn.add_argument("--since", help="only meetings on or after YYYY-MM-DD")
    dn.add_argument("--redo", action="store_true", help="export items that already have current notes too")
    dn.add_argument("--validate", nargs="+", metavar="FILE", help="check discussion-out files against the in file beside each; no database")
    dn.add_argument("--import", dest="imports", nargs="+", metavar="FILE", help="discussion-out files to store")
    dn.add_argument("--model", default="claude-haiku", help="model label for imported notes")
    tr = sub.add_parser("transcribe", help="enhanced transcripts: list/export jobs for the Mac tool, compare, import, restore")
    tr.add_argument("--town")
    tr.add_argument("--list", action="store_true", help="list meetings with a YouTube transcript eligible for export")
    tr.add_argument("--export", metavar="DIR", help="write self-contained transcribe-job-<meeting>-<video>.json bundles")
    tr.add_argument("--meeting", type=int, action="append", default=[], help="only this meeting id (repeatable)")
    tr.add_argument("--board", action="append", default=[], help="only this board slug (repeatable), e.g. select-board")
    tr.add_argument("--since", help="meetings on or after this date (YYYY-MM-DD)")
    tr.add_argument("--redo", action="store_true", help="include videos that already have an enhanced transcript")
    tr.add_argument("--flagged", action="store_true", help="only meetings an editor flagged on the meeting page")
    tr.add_argument("--compare", nargs="+", metavar="FILE", help="transcribe-out files to compare with the YouTube captions")
    tr.add_argument("--import", dest="imports", nargs="+", metavar="FILE", help="transcribe-out files to store")
    tr.add_argument("--names", metavar="FILE|DIR|auto", help='speaker names file, directory, or "auto" (reads names-<meeting>-<video>.json beside each output)')
    tr.add_argument("--speakers", nargs="+", metavar="FILE",
                    help="transcribe-out files: match voices with the library, prefill names-*.json, write speakers-in-*.md")
    tr.add_argument("--apply-suggestions", nargs="+", metavar="FILE", help="speakers-out-*.json from the agent: check and apply")
    tr.add_argument("--min-confidence", choices=["high", "medium"], default="high", help="with --apply-suggestions")
    tr.add_argument("--enroll-all", action="store_true", help="store the voices of every imported transcript that has names")
    tr.add_argument("--voices", action="store_true", help="list the people in the voice library")
    tr.add_argument("--forget", metavar="NAME", help="remove a person from the voice library")
    tr.add_argument("--restore", metavar="VIDEO_ID", help="remove the enhanced transcript of this video; show YouTube's again")
    tr.add_argument("--range", action="store_true",
                    help="meeting start/end inside the video: with --meeting ID --start S --end S set one (S = seconds or h:mm:ss, "
                         "'-' clears), else propose ranges for Town Meetings from the captions (--dry-run to look, --force to redo)")
    tr.add_argument("--start", help="with --range: where the meeting starts in the video")
    tr.add_argument("--end", help="with --range: where the meeting ends in the video")
    tr.add_argument("--dry-run", action="store_true", help="with --range: show what would be set")
    tr.add_argument("--force", action="store_true", help="with --range: redo automatic ranges that exist")
    tr.add_argument("--roles", action="store_true",
                    help="redo the roles of imported speakers (Chair, member, staff, another board) for the meeting date; "
                         "roles from a names file stay")
    sp = sub.add_parser("school-posts", help="school newsletters: export for an agent, validate, import; build the Five")
    sp.add_argument("--town")
    sp.add_argument("--export", metavar="DIR", help="write post-in-<doc>.md tasks for posts without a current summary")
    sp.add_argument("--doc", type=int, action="append", default=[], help="only this post's document id (repeatable)")
    sp.add_argument("--redo", action="store_true", help="export posts that already have a current summary too")
    sp.add_argument("--validate", nargs="+", metavar="FILE", help="check post-out files; no database needed")
    sp.add_argument("--import", dest="imports", nargs="+", metavar="FILE", help="post-out files to store")
    sp.add_argument("--model", default="claude-haiku", help="model label for imported summaries")
    sp.add_argument("--five", action="store_true", help="rebuild this week's Five for every school")
    sp.add_argument("--today", help="build the Five as of this date (YYYY-MM-DD)")
    up = sub.add_parser("unpause", help="clear a source paused after the site refused connections")
    up.add_argument("--town", required=True)
    up.add_argument("--source", required=True)
    bd = sub.add_parser("boards", help="board maintenance")
    bd.add_argument("action", choices=["merge"])
    bd.add_argument("--town", required=True)
    bd.add_argument("--apply", action="store_true", help="write the changes (default: show them)")
    sm = sub.add_parser("summarize")
    sm.add_argument("--town")
    sm.add_argument("--since-days", type=int, default=21)
    sm.add_argument("--export", metavar="DIR", help="write summary-in-<meeting>.md tasks for agents")
    sm.add_argument("--meeting", type=int, action="append", default=[], help="only this meeting id (repeatable)")
    sm.add_argument("--since", type=date_or_none, help="with --export: first meeting date")
    sm.add_argument("--until", type=date_or_none, help="with --export: last meeting date")
    sm.add_argument("--redo", action="store_true", help="with --meeting: export even if the summary is current")
    sm.add_argument("--limit", type=int)
    sm.add_argument("--validate", nargs="+", metavar="FILE", help="check summary-out files")
    sm.add_argument("--import", dest="imports", nargs="+", metavar="FILE", help="summary-out files to store")
    sm.add_argument("--model", default="claude-haiku", help="model label for imported summaries")
    tp = sub.add_parser("topics", help="topic evidence, review queue and admin edits")
    tp.add_argument("action", choices=["sync", "proposals", "create", "update", "merge", "decide", "chunk", "match",
                                       "terms", "export", "validate", "import", "rank", "areas", "sources", "figures", "projects"])
    tp.add_argument("args", nargs="*")
    tp.add_argument("--town")
    tp.add_argument("--topic", action="append", default=[], help="only this topic (repeatable)")
    tp.add_argument("--check", action="store_true", help="figures: only validate headline_figures.yaml")
    tp.add_argument("--judge", metavar="DIR")
    tp.add_argument("--reconcile", metavar="DIR")
    tp.add_argument("--dossier", metavar="DIR")
    tp.add_argument("--roadmap", metavar="DIR", help="export: roadmap tasks (stages to each topic's decision)")
    tp.add_argument("--story", metavar="DIR", help="export: story tasks (latest, issues, stances, chapters; ai/story.py)")
    tp.add_argument("--latest", metavar="DIR", help="export: partial refresh tasks, The latest + next step only (ai/latest.py)")
    tp.add_argument("--redo", action="store_true", help="roadmap / story export: also topics whose roadmap or story is current")
    tp.add_argument("--tonight", action="store_true",
                    help="export: only tonight's slice (freshness.tonight: daily token allowance, cool-down, best first)")
    tp.add_argument("--limit", type=int)
    tp.add_argument("--model", default=None, help="model label for imported files")
    tp.add_argument("--id")
    tp.add_argument("--title")
    tp.add_argument("--brief")
    tp.add_argument("--terms")
    tp.add_argument("--exclude")
    tp.add_argument("--parent")
    tp.add_argument("--status")
    tp.add_argument("--boost", type=int)
    tp.add_argument("--reason")
    tp.add_argument("--until")
    tp.add_argument("--featured", action="store_true", default=None)
    tp.add_argument("--not-featured", dest="featured", action="store_false", default=None)
    tp.add_argument("--hide", dest="hidden", action="store_true", default=None)
    tp.add_argument("--unhide", dest="hidden", action="store_false", default=None)
    tp.add_argument("--into")
    tp.add_argument("--area", help="home area id (update/create)")
    tp.add_argument("--also", help="other area ids, comma-separated (update/create)")
    tp.add_argument("--force", action="store_true", help="sources: look every number up again, not only those without a source")
    tp.add_argument("--dry-run", action="store_true", help="projects: list what would be proposed, queue nothing")
    en = sub.add_parser("enrich", help="the refresh process (see docs/enrichment-design.md)")
    en.add_argument("action", choices=["status", "run"])
    en.add_argument("--town", required=True)
    en.add_argument("--steps", default=None, help="comma list of sort-titles,download,summaries,headlines,previews,match,judge,rank,school-five (default: the nightly steps)")
    en.add_argument("--topic", action="append", default=[], help="judge/match only this topic (repeatable)")
    mc = sub.add_parser("mcp", help="MCP server on stdio (docs/enrichment-design.md §5)")
    mc.add_argument("--town", help="town slug (default: the only configured town)")
    mc.add_argument("--read-only", action="store_true", help="question tools only, no admin or refresh tools")
    mc.add_argument("--http", action="store_true", help="streamable HTTP with bearer tokens from MCP_TOKENS")
    mc.add_argument("--host", default="127.0.0.1")
    mc.add_argument("--port", type=int, default=8078)
    dg = sub.add_parser("digest")
    dg.add_argument("--town", required=True)
    dg.add_argument("--end", help="last day of the week (YYYY-MM-DD); default today")
    dg.add_argument("--no-push", action="store_true")
    ex = sub.add_parser("extract", help="text of a PDF (OCR for scans), or re-read stored PDFs with missing text")
    ex.add_argument("target", nargs="?", help="a PDF file or URL")
    ex.add_argument("--town")
    ex.add_argument("--missing", action="store_true", help="re-read stored PDFs whose text looks missing")
    ex.add_argument("--garbled", action="store_true", help="re-read stored PDFs with unreadable (glyph code) text")
    ex.add_argument("--list", action="store_true", help="with --garbled: list them from the database; fetch nothing")
    ex.add_argument("--doc", type=int, action="append", default=[], help="re-read this document id (repeatable)")
    ex.add_argument("--dry-run", action="store_true")
    ex.add_argument("--high-value", action="store_true", help="keep an image of every scanned page (no cap)")
    ex.add_argument("--limit", type=int, default=200)
    ex.add_argument("--no-text", action="store_true", help="with a file/URL: print only the per-page summary")
    ow = sub.add_parser("ocr-worker", help="read queued PDFs (OCR for scans); run several with --scale ocr=N")
    ow.add_argument("--jobs", type=int, default=int(os.environ.get("OCR_JOBS", 2)),
                    help="files read at once (env OCR_JOBS, default 2)")
    ow.add_argument("--page-threads", type=int, default=int(os.environ.get("OCR_PAGE_THREADS", 3)),
                    help="scanned pages OCR'd at once per file (env OCR_PAGE_THREADS, default 3)")
    ow.add_argument("--once", action="store_true", help="stop when the queue is empty")
    sp = sub.add_parser("schedule", help="show the timed jobs; pick the instance that runs them; pause or resume them all")
    sp.add_argument("--town", required=True)
    sp.add_argument("--runs-on", metavar="NAME", help="'*' = every instance, or one instance's INSTANCE_NAME (system of record)")
    sp.add_argument("--pause", action="store_true")
    sp.add_argument("--resume", action="store_true")
    bp = sub.add_parser("budget", help="AI work budget: what each AI pass has waiting, its tokens and impact tier (no AI)")
    bp.add_argument("--town", required=True)
    bp.add_argument("--json", action="store_true", help="print the whole snapshot")
    fp = sub.add_parser("freshness", help="what AI-written text is behind, the queue and tonight's slice (no AI)")
    fp.add_argument("--town", required=True)
    fp.add_argument("--list", action="store_true", help="every written section that is behind")
    fp.add_argument("--queue", action="store_true", help="every topic waiting for a rewrite, best first")
    fp.add_argument("--allowance", type=int, metavar="TOKENS", help="set the daily token allowance")
    fp.add_argument("--auto-tiers", metavar="high,medium", help="tiers spent without asking (default: high)")
    pl = sub.add_parser("refresh-plan", help="hand-kept pages: which are due for a refresh and why (no AI; towns/<slug>/refresh.yaml)")
    pl.add_argument("--town", required=True)
    pl.add_argument("--json", action="store_true", help="with the steps for each")
    pl.add_argument("--check", action="store_true", help="only check the plan file, and that every hand-kept file is in it")
    pl.add_argument("--done", metavar="ID", help="mark an entry as compared with the record (edits refresh.yaml)")
    pl.add_argument("--on", type=date.fromisoformat, metavar="DATE", help="with --done: the date, if not today")
    rp = sub.add_parser("radar", help="Under the radar: score candidates and pick this week's cards")
    rp.add_argument("--town", required=True)
    rp.add_argument("--force", action="store_true", help="rebuild this week's picks")
    rp.add_argument("--list", action="store_true", help="print every candidate with its scores, don't store")
    rp.add_argument("--pin", metavar="REF")
    rp.add_argument("--hide", metavar="REF")
    rp.add_argument("--clear", metavar="REF")
    rp.add_argument("--reason")
    cp = sub.add_parser("capital", help="capital ledger: export capital pages for agents, validate, import, set item keys")
    cp.add_argument("--town")
    cp.add_argument("--export", metavar="DIR", help="write capital-in-<doc>.md tasks")
    cp.add_argument("--doc", type=int, action="append", default=[], help="with --export: document id (repeatable)")
    cp.add_argument("--pages", help="with --export and one --doc: pages to use, e.g. 30-32,40")
    cp.add_argument("--validate", nargs="+", metavar="FILE")
    cp.add_argument("--import", dest="imports", nargs="+", metavar="FILE")
    cp.add_argument("--keys", metavar="FILE", help="set item keys: JSON [{item_key, ids, note}]")
    cp.add_argument("--by", default="model", choices=["model", "human"], help="with --keys: who decided")
    gp = sub.add_parser("gaps", help="questions the record doesn't answer yet: load from the town's yaml files, check, list")
    gp.add_argument("--town", required=True)
    gp.add_argument("--load", action="store_true", help="load gaps.yaml, assets.yaml and schools.yaml gaps into the database")
    gp.add_argument("--check", action="store_true", help="only validate the yaml gaps (cites exist, dollar figures printed)")
    gp.add_argument("--topic", help="list: only this topic's gaps")
    gp.add_argument("--who", help="list: only gaps for this department or board id")
    gp.add_argument("--status", default="open", help="list: open (default), answered, dropped or all")
    tmp = sub.add_parser("town-meeting", help="Town Meeting articles: read warrants and Advisory reports, list, discover")
    tmp.add_argument("--town", required=True)
    tmp.add_argument("--load", action="store_true", help="read town_meetings.yaml, its warrants and Advisory reports (no AI)")
    tmp.add_argument("--check", action="store_true", help="only validate town_meetings.yaml")
    tmp.add_argument("--meeting", help="one Town Meeting key, e.g. stm-2026-10-17")
    tmp.add_argument("--discover", action="store_true", help="Town Meeting videos and the documents that name their date")
    ed = sub.add_parser("editors", help="people who can sign in to /admin (add, passwd, list, disable, enable)")
    ed.add_argument("action", choices=["add", "passwd", "list", "disable", "enable"])
    ed.add_argument("--email")
    ed.add_argument("--name")
    ed.add_argument("--role", choices=["admin", "editor"], default="admin")
    s = sub.add_parser("serve")
    s.add_argument("--port", type=int, default=8077)
    s.add_argument("--no-scheduler", action="store_true")
    a = p.parse_args(argv)

    logging.basicConfig(level=logging.DEBUG if a.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("pypdf").setLevel(logging.ERROR)   # "Rotated text discovered" on every rotated page
    settings = Settings.from_env()
    # Network-share guard: with REQUIRE_DATA_MARKER=1 the long-running services refuse to start unless DATA_DIR/.mounted exists
    # (create it once on the share). An unmounted share otherwise shows up as an empty folder and the worker would
    # start collecting into it from scratch.
    if os.environ.get("REQUIRE_DATA_MARKER", "").lower() in ("1", "true", "yes") and a.cmd in ("serve", "ocr-worker", "mcp"):
        if not (settings.data_dir / ".mounted").exists():
            print(f"{settings.data_dir}/.mounted is missing: the data share is not mounted (or the marker was never created). "
                  "Not starting.", file=sys.stderr)
            return 3
    towns = load_towns(settings.towns_dir)

    if a.cmd == "towns":
        for t in towns.values():
            print(f"{t.slug}: {t.name}, {t.state} — ingest '{t.schedule.ingest_cron}' ({t.timezone})")
            for src in t.sources:
                print(f"   - {src.id} [{src.type}]{'' if src.enabled else ' (disabled)'}")
        return 0

    if a.cmd == "extract" and a.target:
        # Stand-alone: no database needed.
        from .extract import extract_target

        out = extract_target(a.target)
        if a.no_text:
            out.pop("text")
        print(to_json(out))
        return 0 if out.get("text_method") != "none" else 1

    if a.cmd == "ocr-worker":
        # The worker service applies migrations; this one only waits for them.
        from .ocrqueue import run_worker, wait_for_schema

        wait_for_schema(settings)
        print(to_json(run_worker(settings, jobs=a.jobs, page_threads=a.page_threads, once=a.once)))
        return 0

    if a.cmd == "summarize" and a.validate:
        # Stand-alone: no database needed.
        from pathlib import Path

        from .ai.handoff import validate_file

        bad = 0
        for f in a.validate:
            problems, warnings = validate_file(Path(f))
            bad += bool(problems)
            print(f"{f}: " + ("OK" if not problems else f"{len(problems)} problem(s)")
                  + "".join(f"\n  problem: {p}" for p in problems) + "".join(f"\n  warning: {w}" for w in warnings))
        return 1 if bad else 0

    if a.cmd == "topics" and a.action == "validate":
        return _topics_validate(a.args)

    if a.cmd == "cards" and a.validate:
        # Stand-alone: no database needed.
        from pathlib import Path

        from .ai import cards

        bad = 0
        mpath = Path(a.manifest) if a.manifest else None
        for f in a.validate:
            problems = cards.validate_file(Path(f), manifest_path=mpath)
            bad += bool(problems)
            print(f"{f}: OK" if not problems else f"{f}: {len(problems)} problem(s)\n  " + "\n  ".join(problems))
        return 1 if bad else 0

    if a.cmd == "mcp":
        # stdout carries the protocol: no migrations or prints here (the worker container migrates on start).
        from .mcp_server import build_server

        if not a.town and len(towns) != 1:
            print(f"--town is needed: {', '.join(towns)}", file=sys.stderr)
            return 2
        town = towns[a.town] if a.town else next(iter(towns.values()))
        if not a.http:
            build_server(settings, town, admin=not a.read_only).run()
            return 0
        from mcp.server.transport_security import TransportSecuritySettings

        from .mcp_server import StaticTokens

        url = (os.environ.get("MCP_PUBLIC_URL") or f"http://{a.host}:{a.port}").rstrip("/")
        hosts = [h.strip() for h in os.environ.get("MCP_ALLOWED_HOSTS", "").split(",") if h.strip()]
        hosts += [f"localhost:{a.port}", f"127.0.0.1:{a.port}", url.split("://", 1)[-1].split("/", 1)[0]]
        server = build_server(settings, town, admin=not a.read_only, http_url=url,
                              tokens=StaticTokens(os.environ.get("MCP_TOKENS", "")))
        logging.info("MCP over HTTP at %s/mcp (allowed hosts: %s)", url, ", ".join(sorted(set(hosts))))
        server.run(transport="streamable-http", host=a.host, port=a.port,
                   transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=True,
                                                                allowed_hosts=sorted(set(hosts)), allowed_origins=[]))
        return 0

    _migrate(settings, towns)
    if a.cmd == "migrate":
        return 0

    if a.cmd == "topics":
        return _topics_cmd(settings, a)

    if a.cmd == "editors":
        return _editors_cmd(settings, a)

    if a.cmd == "enrich" and a.action == "run":
        from .enrich import NIGHTLY, STEPS, run_enrich

        steps = [s for s in (a.steps or ",".join(NIGHTLY)).split(",") if s]
        if any(s not in STEPS for s in steps):
            print(f"--steps must be some of {', '.join(STEPS)}", file=sys.stderr)
            return 2
        print(json.dumps(run_enrich(settings, towns[a.town], steps=steps, trigger="cli", topic_ids=a.topic or None),
                         indent=2, default=str))
        return 0

    if a.cmd == "enrich":
        from datetime import date as _date

        from . import topics
        from .ai.summarize import meetings_needing_summary

        with db.connect(settings.database_url) as conn:
            out = topics.status(conn, a.town)
            out["meetings_changed_or_new"] = len(meetings_needing_summary(conn, a.town, _date(2000, 1, 1), _date.today(), "status"))
        print(to_json(out))
        return 0

    if a.cmd == "summarize" and (a.export or a.imports):
        from pathlib import Path

        from .ai import handoff

        town = towns.get(a.town or "")
        if town is None:
            print("summarize --export/--import needs --town", file=sys.stderr)
            return 2
        out: dict = {}
        with db.connect(settings.database_url) as conn:
            if a.export:
                written = handoff.export_summaries(conn, town.slug, town.name, Path(a.export), meeting_ids=a.meeting or None,
                                                   since=a.since, until=a.until, redo=a.redo, limit=a.limit)
                out["exported"] = [f"{w['meeting_id']} {w['board']} {w['date']} ({w['chars']:,} chars)" for w in written]
            if a.imports:
                out.update(handoff.import_summaries(conn, town.slug, [Path(f) for f in a.imports], model=a.model))
        print(to_json(out))
        return 0 if not out.get("rejected") else 1

    if a.cmd == "run":
        town = towns.get(a.town)
        if town is None:
            print(f"unknown town {a.town!r}; have {list(towns)}", file=sys.stderr)
            return 2
        for kv in a.set:
            key, _, val = kv.partition("=")
            src_id, _, opt = key.partition(".")
            src = next((x for x in town.sources if x.id == src_id), None)
            if src is None or not opt:
                print(f"--set {kv!r}: expected SOURCE.KEY=VALUE with a source of {a.town}", file=sys.stderr)
                return 2
            src.__pydantic_extra__[opt] = int(val) if val.lstrip("-").isdigit() else val
        result = run_town(settings, town, trigger="backfill" if a.backfill else "cli",
                          sources=[x for x in a.sources.split(",") if x] or None,
                          since_days=a.since_days, ahead_days=a.ahead_days, since=a.since, until=a.until)
        print(to_json(result))
        return 0 if result["status"] == "ok" else 1

    if a.cmd == "catalog":
        from pathlib import Path

        from . import catalog

        with db.connect(settings.database_url) as conn:
            out: dict = {}
            if a.sort or a.sort_test:
                from .ai import sort_titles
                from .ai.providers import get_provider
                prov = get_provider("triage")
                if prov is None:
                    print("no API provider configured (AI_PROVIDER and its key)", file=sys.stderr)
                    return 2
                if a.sort_test:
                    print(to_json(sort_titles.compare(conn, a.town, prov, today=date.today(), limit=a.sort_test, by=a.sorted_by)))
                    return 0
                out["sorted"] = sort_titles.sort_with_api(conn, a.town, prov, today=date.today())
            if a.retriage:
                out["retriage"] = catalog.retriage(conn, a.town, dry_run=a.dry_run)
                conn.commit()
            if a.export:
                out["exported"] = [str(p) for p in catalog.export_untriaged(conn, a.town, Path(a.export),
                                                                            batch_size=a.batch, limit=a.limit)]
            if a.imports:
                out["imported"] = [catalog.import_triage(conn, a.town, Path(f), by=a.by) for f in a.imports]
                conn.commit()
            out["counts"] = conn.execute(
                """SELECT source, status, coalesce(doc_type, '(untriaged)') AS doc_type, keep, count(*) AS n
                     FROM doc_catalog WHERE town_slug=%s GROUP BY 1,2,3,4 ORDER BY 1,2,5 DESC""", (a.town,)).fetchall()
        print(to_json(out))
        return 0

    if a.cmd == "cards":
        from pathlib import Path

        from .ai import cards

        town = towns.get(a.town or "")
        if town is None or not (a.export or a.export_chunk or a.imports):
            print("cards needs --validate FILE, or --town with --export DIR, --export-chunk DIR, or --import FILE",
                  file=sys.stderr)
            return 2
        out: dict = {}
        with db.connect(settings.database_url) as conn:
            if a.export:
                written = cards.export_cards(conn, town.slug, town.name, Path(a.export), doc_ids=a.doc or None,
                                             doc_type=a.doc_type, high_value=a.high_value, limit=a.limit,
                                             max_files=a.max_files, redo=a.redo, tier=a.tier)
                out["exported"] = [f"{w['document_id']}-{w['part']} pages {w['page_from']}-{w['page_to']} ({w['chars']:,} chars)"
                                   for w in written]
            if a.export_chunk:
                written = cards.export_chunk(conn, town.slug, town.name, Path(a.export_chunk), fmt=a.format,
                                             model=a.model, doc_ids=a.doc or None, doc_type=a.doc_type,
                                             high_value=a.high_value, limit=a.limit, max_files=a.max_files,
                                             max_chars=a.max_chars, split_chars=a.split_chars,
                                             skip_low_ocr=a.skip_low_ocr, redo=a.redo)
                out["chunk_file"] = str(Path(a.export_chunk) / cards.CHUNK_FILE)
                out["prompt_file"] = str(Path(a.export_chunk) / cards.CHUNK_PROMPT)
                out["format"] = a.format
                out["exported"] = [f"{w['document_id']}-{w['part']} pages {w['page_from']}-{w['page_to']} ({w['chars']:,} chars)"
                                   for w in written]
            if a.imports:
                mpath = Path(a.manifest) if a.manifest else None
                out.update(cards.import_cards(conn, town.slug, [Path(f) for f in a.imports], model=a.model,
                                              provider=a.provider, manifest_path=mpath))
        print(to_json(out))
        return 0 if not out.get("rejected") else 1

    if a.cmd == "previews":
        from pathlib import Path

        from .ai import preview

        if a.validate:
            bad = 0
            for f in a.validate:
                problems = preview.validate_file(Path(f))
                bad += bool(problems)
                print(f"{f}: OK" if not problems else f"{f}: {len(problems)} problem(s)\n  " + "\n  ".join(problems))
            return 1 if bad else 0
        town = towns.get(a.town or "")
        if town is None or not (a.export or a.imports):
            print("previews needs --validate FILE, or --town with --export DIR or --import FILE", file=sys.stderr)
            return 2
        out: dict = {}
        with db.connect(settings.database_url) as conn:
            if a.export:
                written = preview.export_previews(conn, town.slug, town.name, Path(a.export), meeting_ids=a.meeting or None,
                                                  days=a.days, redo=a.redo)
                out["exported"] = [f"{w['meeting_id']} {w['date']} {w['board']}{' + packet' if w['packet'] else ''} "
                                   f"({w['chars']:,} chars)" for w in written]
            if a.imports:
                out.update(preview.import_previews(conn, town.slug, [Path(f) for f in a.imports], model=a.model))
        print(to_json(out))
        return 0 if not out.get("rejected") else 1

    if a.cmd == "headlines":
        from pathlib import Path

        from .ai import headlines

        if a.validate:
            bad = 0
            for f in a.validate:
                problems = headlines.validate_file(Path(f))
                bad += bool(problems)
                print(f"{f}: OK" if not problems else f"{f}: {len(problems)} problem(s)\n  " + "\n  ".join(problems))
            return 1 if bad else 0
        town = towns.get(a.town or "")
        if town is None or not (a.export or a.imports):
            print("headlines needs --validate FILE, or --town with --export DIR or --import FILE", file=sys.stderr)
            return 2
        out: dict = {}
        with db.connect(settings.database_url) as conn:
            if a.export:
                out["exported"] = headlines.export(conn, town.slug, Path(a.export), meeting_ids=a.meeting or None,
                                                   redo=a.redo, batch=a.batch)
            if a.imports:
                out.update(headlines.import_files(conn, town.slug, [Path(f) for f in a.imports], force=a.force, model=a.model))
        print(to_json(out))
        return 0 if not out.get("rejected") else 1

    if a.cmd == "discussion":
        from pathlib import Path

        from .ai import discussion

        if a.validate:
            bad = 0
            for f in a.validate:
                problems = discussion.validate_file(Path(f))
                bad += bool(problems)
                print(f"{f}: OK" if not problems else f"{f}: {len(problems)} problem(s)\n  " + "\n  ".join(problems))
            return 1 if bad else 0
        town = towns.get(a.town or "")
        if town is None or not (a.export or a.imports):
            print("discussion needs --validate FILE, or --town with --export DIR or --import FILE", file=sys.stderr)
            return 2
        if a.export and not (a.meeting or a.topic or a.since):
            print("discussion --export needs --meeting ID, --topic ID or --since DATE (it reads transcripts: choose what)", file=sys.stderr)
            return 2
        out: dict = {}
        with db.connect(settings.database_url) as conn:
            if a.export:
                written = discussion.export(conn, town.slug, Path(a.export), meeting_ids=a.meeting or None,
                                            topic_id=a.topic, since=a.since, redo=a.redo)
                out["exported"] = [f"{w['meeting_id']} {w['date']} {w['board']}: {w['items']} items, {w['caption_kind']} "
                                   f"({w['chars']:,} chars)" for w in written]
                out["total_chars"] = sum(w["chars"] for w in written)
            if a.imports:
                out.update(discussion.import_files(conn, town.slug, [Path(f) for f in a.imports], model=a.model))
        print(to_json(out))
        return 0 if not out.get("rejected") else 1

    if a.cmd == "transcribe":
        from pathlib import Path

        from . import enhanced_transcripts as et

        out: dict = {}
        with db.connect(settings.database_url) as conn:
            if a.compare:
                out["compared"] = [str(et.compare(conn, Path(f))) for f in a.compare]
            if (a.list or a.export or a.imports or a.restore or a.speakers or a.apply_suggestions or a.enroll_all or a.voices
                    or a.forget or a.roles or a.range):
                town = towns.get(a.town or "")
                if town is None:
                    print("transcribe needs --town for --list, --export, --import and --restore", file=sys.stderr)
                    return 2
                if a.list:
                    rows = et.candidates(conn, town.slug, meeting_ids=a.meeting or None, boards=a.board or None,
                                         since=date_or_none(a.since), redo=a.redo, flagged_only=a.flagged)
                    out["candidates"] = [
                        f"{r['meeting_id']} {r['meeting_date']} {r['board_slug']} {r['meta']['video_id']} "
                        f"({(r['meta'].get('duration_s') or 0) / 3600:.1f} h)"
                        + (" [enhanced]" if r["enhanced"] else "") + (" [flagged]" if r["flagged"] else "")
                        for r in rows
                    ]
                if a.export:
                    if not (a.meeting or a.board or a.flagged):
                        print("transcribe --export needs --meeting ID, --board SLUG or --flagged (start small)", file=sys.stderr)
                        return 2
                    jobs = et.export_jobs(conn, town.slug, town.name, settings.towns_dir, Path(a.export),
                                          meeting_ids=a.meeting or None, boards=a.board or None,
                                          since=date_or_none(a.since), redo=a.redo, flagged_only=a.flagged)
                    out["exported"] = [f"{j['meeting_id']} {j['date']} {j['board']} {j['video_id']} "
                                       f"({(j['duration_s'] or 0) / 3600:.1f} h)" for j in jobs]
                if a.imports:
                    files = [Path(f) for f in a.imports]
                    if a.names and (a.names == "auto" or Path(a.names).is_dir()):
                        out.update({"imported": [], "rejected": []})
                        ndir = None if a.names == "auto" else Path(a.names)
                        for f in files:
                            try:
                                parsed = et.load_out(f)
                                nfile = (ndir or f.parent) / f"names-{parsed['meeting_id']}-{parsed['video_id']}.json"
                                per_names = json.loads(nfile.read_text()) if nfile.exists() else None
                            except (ValueError, json.JSONDecodeError):
                                per_names = None
                            part = et.import_outputs(conn, town.slug, settings.data_dir, [f], names=per_names)
                            out["imported"] += part["imported"]
                            out["rejected"] += part["rejected"]
                    else:
                        names = json.loads(Path(a.names).read_text()) if a.names else None
                        out.update(et.import_outputs(conn, town.slug, settings.data_dir, files, names=names))
                if a.restore:
                    out.update(et.restore_youtube(conn, town.slug, a.restore))
                if a.range:
                    from . import meeting_range as mr

                    def secs(v):
                        if v in (None, "", "-"):
                            return None
                        p = [int(x) for x in str(v).split(":")]
                        return sum(x * 60 ** i for i, x in enumerate(reversed(p)))
                    if a.meeting and (a.start is not None or a.end is not None):
                        out["range"] = mr.set_range(conn, town.slug, settings.data_dir, a.meeting[0], secs(a.start),
                                                    secs(a.end), author="cli", reason="set from the command line")
                    else:
                        out["proposed"] = mr.detect_all(conn, town.slug, meeting_ids=a.meeting or None,
                                                        force=a.force, dry_run=a.dry_run)
                if a.roles:
                    from . import speaker_roles
                    out["roles"] = speaker_roles.recompute(conn, town.slug, a.meeting or None)
                if a.speakers or a.apply_suggestions or a.enroll_all or a.voices or a.forget:
                    from . import speaker_voices as sv
                    if a.speakers:
                        out["speakers"] = [sv.prepare(conn, town.slug, Path(f)) for f in a.speakers]
                    if a.apply_suggestions:
                        out["suggestions"] = [sv.check_suggestions(conn, town.slug, Path(f),
                                                                   Path(a.names) if a.names else None, a.min_confidence)
                                              for f in a.apply_suggestions]
                    if a.enroll_all:
                        out.update(sv.enroll_all(conn, town.slug, settings.data_dir))
                    if a.voices:
                        out["voices"] = sv.voices_summary(conn, town.slug)
                    if a.forget:
                        out["forgotten_samples"] = sv.forget(conn, town.slug, a.forget)
            elif not a.compare:
                print("transcribe needs --export, --compare, --import, --restore or --roles", file=sys.stderr)
                return 2
        print(to_json(out))
        return 0 if not out.get("rejected") else 1

    if a.cmd == "school-posts":
        from pathlib import Path

        from . import school_posts as sp_

        if a.validate:
            bad = 0
            for f in a.validate:
                problems = sp_.validate_file(Path(f))
                bad += bool(problems)
                print(f"{f}: OK" if not problems else f"{f}: {len(problems)} problem(s)\n  " + "\n  ".join(problems))
            return 1 if bad else 0
        town = towns.get(a.town or "")
        if town is None or not (a.export or a.imports or a.five):
            print("school-posts needs --validate FILE, or --town with --export DIR, --import FILE or --five", file=sys.stderr)
            return 2
        out: dict = {}
        with db.connect(settings.database_url) as conn:
            if a.export:
                written = sp_.export_posts(conn, town.slug, Path(a.export), doc_ids=a.doc or None, redo=a.redo)
                out["exported"] = [f"{w['document_id']} {w['school']} {w['posted']} {w['title']}" for w in written]
            if a.imports:
                out.update(sp_.import_posts(conn, town.slug, [Path(f) for f in a.imports], model=a.model))
            if a.five:
                out["five"] = sp_.build_fives(conn, town.slug, today=sp_._cli_date(a.today))
        print(to_json(out))
        return 0 if not out.get("rejected") else 1

    if a.cmd == "schedule":
        from . import schedules

        with db.connect(settings.database_url) as conn:
            if a.runs_on or a.pause or a.resume:
                cfg = schedules.load(conn, towns[a.town])
                if a.runs_on:
                    cfg["runs_on"] = a.runs_on
                if a.pause or a.resume:
                    cfg["paused"] = bool(a.pause)
                schedules.save(conn, towns[a.town], cfg)
            st = schedules.status(conn, towns[a.town])
        print(f"this instance: {st['instance']}{'' if st['instance_named'] else ' (host name; set INSTANCE_NAME)'}")
        print(f"runs on: {st['settings']['runs_on']}  paused: {st['settings']['paused']}  ->  {st['why']}")
        for sc in st["settings"]["schedules"]:
            how = {"daily": f"daily {sc['time']} days {sc['days']}", "cron": sc["cron"], "after": f"after {sc['after']}"}[sc["mode"]]
            what = ", ".join(sc.get("steps") or sc.get("sources") or [])
            print(f"  {'on ' if sc['enabled'] else 'off'} {sc['name']:28} {sc['kind']:8} {how:34} next {st['next'][sc['id']]['next'] or '-'}"
                  + (f"\n      {what}" if what else ""))
            if unknown := schedules.unknown_steps(sc):
                print(f"      WARNING: this version has no step {', '.join(unknown)}; it is skipped")
        return 0

    if a.cmd == "budget":
        from .ai import budget

        town = towns.get(a.town)
        with db.connect(settings.database_url) as conn:
            snap = budget.snapshot(conn, town.slug, town.name, towns_dir=settings.towns_dir)
        print(json.dumps(snap, indent=1, default=str) if a.json else budget.report(snap))
        return 0

    if a.cmd == "freshness":
        from . import freshness

        with db.connect(settings.database_url) as conn:
            if a.allowance is not None or a.auto_tiers:
                freshness.set_allowance(conn, a.town, daily_tokens=a.allowance,
                                        auto_tiers=a.auto_tiers.split(",") if a.auto_tiers else None)
            if a.list:
                out = freshness.ledger(conn, a.town, settings.towns_dir)
            elif a.queue:
                out = freshness.queue(conn, a.town)
            else:
                out = freshness.tonight(conn, a.town)
        print(json.dumps(out, indent=2, default=str))
        return 0

    if a.cmd == "refresh-plan":
        from pathlib import Path

        from . import refresh_plan as plan

        file = plan.path(settings.towns_dir, a.town)
        if a.done:
            file.write_text(plan.done(file.read_text(), a.done, a.on or date.today()))
            print(f"{a.done}: checked {a.on or date.today()}")
        entries = plan.load(settings.towns_dir, a.town)
        errs = plan.check(entries)
        repo = Path(settings.towns_dir).resolve().parent
        if not errs and (repo / "web" / "content").exists():
            errs = [f"{f}: no entry lists this file" for f in plan.unclaimed(entries, repo, a.town)]
        if errs or a.check:
            print("\n".join(errs) or "OK")
            return 1 if errs else 0
        with db.connect(settings.database_url) as conn:
            rows = plan.snapshot(conn, a.town, settings.towns_dir)
        print(json.dumps(rows, indent=1) if a.json else plan.report(rows))
        return 0

    if a.cmd == "radar":
        from . import radar

        with db.connect(settings.database_url) as conn:
            if a.pin or a.hide or a.clear:
                out = radar.override(conn, a.town, a.pin or a.hide or a.clear, "pin" if a.pin else "hide" if a.hide else None,
                                     author="cli", reason=a.reason)
            elif a.list:
                out = [{k: c[k] for k in ("ref", "kind", "title", "stakes", "attention", "radar", "stakes_reasons", "attention_line")}
                       for c in radar.candidates(conn, a.town)]
            else:
                out = radar.build(conn, a.town, force=a.force)
        print(json.dumps(out, indent=2, default=str))
        return 0

    if a.cmd == "capital":
        from pathlib import Path

        from . import capital

        with db.connect(settings.database_url) as conn:
            if a.validate:
                bad = 0
                for f in a.validate:
                    errs = capital.validate_file(conn, Path(f))
                    print(f"{f}: OK" if not errs else f"{f}:\n  " + "\n  ".join(errs))
                    bad += bool(errs)
                return 1 if bad else 0
            if not a.town:
                print("--town is required", file=sys.stderr)
                return 2
            if a.export:
                pages = None
                if a.pages:
                    pages = sorted({p for part in a.pages.split(",") for p in (
                        range(int(part.split("-")[0]), int(part.split("-")[1]) + 1) if "-" in part else [int(part)])})
                out = capital.export(conn, a.town, Path(a.export), a.doc, pages=pages)
            elif a.imports:
                out = capital.import_files(conn, a.town, [Path(f) for f in a.imports])
            elif a.keys:
                out = capital.set_keys(conn, a.town, json.loads(Path(a.keys).read_text()), by=a.by)
            else:
                out = conn.execute("""SELECT fiscal_year, stage, count(*) AS n, sum(amount) AS dollars FROM capital_requests
                                       WHERE town_slug=%s GROUP BY 1,2 ORDER BY 1,2""", (a.town,)).fetchall()
        print(json.dumps(out, indent=2, default=str))
        return 1 if isinstance(out, dict) and out.get("errors") else 0

    if a.cmd == "gaps":
        from . import gaps

        with db.connect(settings.database_url) as conn:
            if a.load or a.check:
                out = gaps.load(conn, a.town, settings.towns_dir, check_only=a.check)
            else:
                out = gaps.listing(conn, a.town, topic_id=a.topic, who=a.who,
                                   status=None if a.status == "all" else a.status)
        print(json.dumps(out, indent=2, default=str))
        return 1 if isinstance(out, dict) and out.get("errors") else 0

    if a.cmd == "town-meeting":
        from . import town_meeting

        with db.connect(settings.database_url) as conn:
            if a.load or a.check:
                out = town_meeting.load(conn, a.town, settings.towns_dir, only=a.meeting, check_only=a.check)
            elif a.discover:
                out = town_meeting.discover(conn, a.town)
            else:
                out = town_meeting.listing(conn, a.town, a.meeting)
        print(json.dumps(out, indent=2, default=str))
        return 1 if isinstance(out, dict) and out.get("errors") else 0

    if a.cmd == "unpause":
        with db.connect(settings.database_url) as conn:
            n = conn.execute("DELETE FROM source_state WHERE town_slug=%s AND source_id=%s AND key='paused_until'",
                             (a.town, a.source)).rowcount
        print(f"{a.source}: {'unpaused' if n else 'was not paused'}")
        return 0

    if a.cmd == "boards":
        from .boardmerge import merge_school_meetings

        town = towns[a.town]
        with db.connect(settings.database_url) as conn:
            res = merge_school_meetings(
                conn, town, "agendacenter",
                ["school-committee-southborough", "northborough-southborough-regional-school-district-committee"],
                dry_run=not a.apply)
            if not a.apply:
                conn.rollback()
        print("\n".join(res.pop("detail")))
        print(json.dumps(res), "(applied)" if a.apply else "(dry run: add --apply)")
        return 0

    if a.cmd in ("summarize", "digest"):
        from datetime import date as _date

        from .ai.pipeline import digest_step, summarize_step

        town = towns.get(a.town)
        if town is None:
            print(f"unknown town {a.town!r}; have {list(towns)}", file=sys.stderr)
            return 2
        if a.cmd == "summarize":
            out = summarize_step(settings, town, since_days=a.since_days)
        else:
            out = digest_step(settings, town, end=_date.fromisoformat(a.end) if a.end else None, notify_push=not a.no_push)
        print(to_json(out))
        return 0

    if a.cmd == "extract":
        from .extract import find_garbled, find_unread, reextract
        from .http import PoliteClient

        town = towns.get(a.town or "")
        if town is None or not (a.missing or a.garbled or a.doc) or (a.list and not a.garbled):
            print("extract needs a file/URL, or --town with --missing, --garbled [--list] or --doc", file=sys.stderr)
            return 2
        with db.connect(settings.database_url) as conn:
            if a.doc:
                docs = conn.execute(
                    """SELECT id, kind, title, url, chars, body, meta, text_path, meeting_id FROM documents
                        WHERE town_slug=%s AND id = ANY(%s) ORDER BY id""", (town.slug, a.doc)).fetchall()
            elif a.garbled:
                docs = find_garbled(conn, town.slug)[:a.limit]
            else:
                docs = find_unread(conn, town.slug)[:a.limit]
            if a.list:
                print(to_json({"candidates": len(docs), "documents": [
                    {k: d[k] for k in ("id", "kind", "meeting_id", "title", "garbled_pages", "url")} for d in docs]}))
                return 0
            with PoliteClient(min_interval=town.http.min_interval_seconds, retries=town.http.retries) as http:
                results = reextract(conn, http, settings.data_dir, town.slug, docs, dry_run=a.dry_run, high_value=a.high_value)
        print(to_json({"candidates": len(docs), "results": results}))
        return 0 if all(r["status"] != "error" for r in results) else 1

    if a.cmd == "serve":
        from .api import serve
        from .scheduler import Scheduler

        with db.connect(settings.database_url) as conn:
            n = db.close_interrupted_runs(conn)
            if n:
                logging.warning("marked %d run(s) interrupted by a worker restart", n)
        sched = None if a.no_scheduler else Scheduler(settings, towns)
        if sched:
            threading.Thread(target=sched.run_forever, daemon=True, name="scheduler").start()
        serve(settings, towns, sched, port=a.port)
        return 0
    return 2


def _topics_validate(files: list[str]) -> int:
    from pathlib import Path

    from . import work

    bad = 0
    for f in files:
        problems, warnings = work.validate(Path(f))
        bad += bool(problems)
        print(f"{f}: " + ("OK" if not problems else f"{len(problems)} problem(s)\n  " + "\n  ".join(problems))
              + "".join(f"\n  warning: {w}" for w in warnings))
    return 1 if bad else 0


def _topics_import(conn, town: str, files: list[str], model: str | None) -> dict:
    from pathlib import Path

    from . import work

    return work.import_files(conn, town, [Path(f) for f in files], model=model)


def _editors_cmd(settings: Settings, a) -> int:
    import getpass

    from . import editors

    def ask() -> str:
        pw = getpass.getpass("Password (12+ characters): ")
        if pw != getpass.getpass("Again: "):
            raise ValueError("the passwords don't match")
        return pw

    with db.connect(settings.database_url) as conn:
        try:
            if a.action == "list":
                out = editors.list_editors(conn)
            elif not a.email:
                print(f"editors {a.action} needs --email", file=sys.stderr)
                return 2
            elif a.action == "add":
                out = editors.add(conn, a.email, a.name or a.email, ask(), a.role)
            elif a.action == "passwd":
                out = editors.set_password(conn, a.email, ask())
            else:
                out = editors.set_disabled(conn, a.email, a.action == "disable")
        except ValueError as e:
            print(f"error: {e}", file=sys.stderr)
            return 1
    print(to_json(out))
    return 0


def _topics_cmd(settings: Settings, a) -> int:
    from . import topics

    fields = {k: v for k, v in {
        "topic_id": a.id, "title": a.title, "brief": a.brief, "search_terms": a.terms, "exclude_terms": a.exclude,
        "parent_topic_id": a.parent, "status": a.status, "boost": a.boost, "boost_reason": a.reason,
        "boost_until": a.until, "featured": a.featured, "hidden": a.hidden, "area_id": a.area,
        "also_area_ids": a.also}.items() if v is not None}
    if not a.town:
        print("topics needs --town", file=sys.stderr)
        return 2
    with db.connect(settings.database_url) as conn:
        try:
            if a.action == "rank":
                from .enrich import snapshot

                from .enrich import backfill

                out = {"backfill": backfill(conn, a.town, a.limit)} if a.limit else {}
                out.update(snapshot(conn, a.town))
            elif a.action == "chunk":
                from . import sweep

                out = sweep.index_new(conn, a.town, limit=a.limit)
            elif a.action == "match":
                from . import sweep

                out = sweep.match_topics(conn, a.town, topic_ids=a.topic or None)
            elif a.action == "terms":
                from . import sweep

                rows = sweep.term_report(conn, a.town, topic_ids=a.topic or None)
                out = {"noisy": [r for r in rows if r["noisy"]],
                       "how_to_fix": 'quote an acronym for exact case ("PILOT"), add context words '
                                     "(Encompass + prevention | coalition), or move the term to exclude terms",
                       **({"all": rows} if a.topic else {})}
            elif a.action == "projects":
                from . import projects

                out = projects.propose(conn, a.town, dry_run=a.dry_run)
            elif a.action == "export":
                from pathlib import Path

                from . import sweep
                from .ai import topic_passes as tpass

                out = {}
                if a.judge:
                    out["judge"] = sweep.export_judge(conn, a.town, Path(a.judge), topic_ids=a.topic or None, limit=a.limit)
                if a.reconcile:
                    out["reconcile"] = tpass.export_reconcile(conn, a.town, Path(a.reconcile), limit=a.limit)
                from . import freshness

                def ids(layer: str) -> list[str] | None:
                    """--topic as given; with --tonight, the slice's topics that need this layer."""
                    if not a.tonight:
                        return a.topic or None
                    return freshness.tonight_topics(conn, a.town, layer) or ["-none-"]

                if a.dossier:
                    out["dossier"] = tpass.export_dossiers(conn, a.town, Path(a.dossier), topic_ids=ids("dossier"),
                                                           limit=a.limit)
                if a.roadmap:
                    from .ai import roadmap

                    out["roadmap"] = roadmap.export_roadmaps(conn, a.town, Path(a.roadmap), topic_ids=ids("roadmap"),
                                                             redo=a.redo, limit=a.limit, only_behind=a.tonight)
                if a.story:
                    from .ai import story

                    out["story"] = story.export_stories(conn, a.town, Path(a.story), topic_ids=ids("story"),
                                                        redo=a.redo, limit=a.limit, only_behind=a.tonight)
                if a.latest:
                    from .ai import latest

                    out["latest"] = latest.export_latest(conn, a.town, Path(a.latest), topic_ids=ids("latest"), limit=a.limit)
                if not out:
                    raise topics.TopicError("export needs --judge DIR, --reconcile DIR, --dossier DIR, --roadmap DIR, --story DIR or --latest DIR")
            elif a.action == "import":
                out = _topics_import(conn, a.town, a.args, a.model)
            elif a.action == "sync":
                out = topics.sync_all(conn, a.town)
            elif a.action == "sources":
                from .ai import number_sources

                out = number_sources.backfill(conn, a.town, a.topic or None, force=a.force)
            elif a.action == "figures":
                from . import headline_figures

                out = headline_figures.load(conn, a.town, settings.towns_dir, check_only=a.check)
                if out["problems"]:
                    raise topics.TopicError("; ".join(out["problems"]))
            elif a.action == "areas":
                import yaml

                path = topics.areas_path(settings.towns_dir, a.town)
                if not path.is_file():
                    raise topics.TopicError(f"no {path}")
                out = topics.load_areas(conn, a.town, yaml.safe_load(path.read_text()))
            elif a.action == "proposals":
                out = conn.execute(
                    """SELECT id, kind, topic_id, target_id, title, payload FROM topic_proposals
                        WHERE town_slug=%s AND status='pending' ORDER BY (payload->>'mentions')::int DESC NULLS LAST""",
                    (a.town,)).fetchall()
            elif a.action == "create":
                out = topics.create_topic(conn, a.town, fields)
            elif a.action == "update":
                tid = fields.pop("topic_id", None)
                if not tid:
                    raise topics.TopicError("update needs --id")
                out = topics.update_topic(conn, a.town, tid, fields)
            elif a.action == "merge":
                if len(a.args) != 2:
                    raise topics.TopicError("merge needs ALIAS INTO")
                out = topics.merge_topics(conn, a.town, a.args[0], a.args[1])
            else:
                if len(a.args) != 2:
                    raise topics.TopicError("decide needs PROPOSAL_ID merge|create|reject")
                out = topics.decide_proposal(conn, a.town, int(a.args[0]), a.args[1], target=a.into, title=a.title)
        except topics.TopicError as e:
            print(str(e), file=sys.stderr)
            return 2
    print(to_json(out))
    return 0


def _migrate(settings: Settings, towns) -> None:
    with db.connect(settings.database_url) as conn:
        applied = db.migrate(conn, settings.migrations_dir)
        if applied:
            logging.info("applied migrations: %s", ", ".join(applied))
        for t in towns.values():
            db.sync_town(conn, t, settings.towns_dir)


if __name__ == "__main__":
    raise SystemExit(main())
