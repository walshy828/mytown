# Master refresh plan

Built 2026-12-26. Topics, meetings, headlines and links refresh on a schedule. About twenty other pages rest on files a person or Claude Code keeps: money plan,
schools plans, golf, assets, elections, history, staff. Nothing said when they were out of date. The refresh plan does.

## How it works

`towns/<slug>/refresh.yaml` has an entry per page or list. It is due when any of these is true since it was last checked:

| Trigger | Example |
|---|---|
| `every`: too many months | Learn pages, every 6 |
| `expect`: a yearly event should be on record | Election results by May 31 |
| `watch`: the record mentions it | A capital committee item on the debt outlook |

`watch` waits `rest` days (14 unless set) after a check, so a busy board doesn't make a page due every week. No AI is used to decide.

The nightly `freshness` step works it out, stores it in `app_settings` (`refresh_plan`) and sends one alert when something becomes due. Admin → Refresh plan lists every
page with its reasons, links and steps, and a prompt to paste into Claude Code. The Overview shows how many are due. Nothing is rewritten on its own: these
pages carry judgment (what is likely, what a figure means), so a person approves the changes.

## New features join the plan

A test (`worker/tests/test_refresh_plan.py`) fails when a file in `towns/<slug>/` or `web/content/` belongs to no entry. Pages whose hand-written part is code list
the code file (`lib/org.ts`, `/how-it-works`).

## Why dates live in the file, not the database

`checked` moves in the same commit as the page's changes and goes live with them. A copy of the site that hasn't been rebuilt still says the page is due, which is true there.

## Next

- Draft updates from a new source, as schools.yaml has (`--pending`, `--export`, `--draft`, `--apply`): money_plan.yaml first.
- After a few months, drop `watch` words that fire without leading to a change.
