# Topic pages that tell the story: latest, where everyone stands, how we got here

Proposal, 2026-12-20. ROADMAP §20. Built: step 1 (the reorder with today's data, `web/src/lib/topic-story.ts`), step 2 (discussion notes, `worker/towndigest/ai/discussion.py`) and the story pass (`worker/towndigest/ai/story.py`, first run on FY28 2026-12-20). Worked example: `fy28-town-budget`
("FY28 town budget and a likely Proposition 2½ override").

---

## 1. What's wrong today

The topic page is a set of **facets** (what it is, why it matters, decision path, risks / opportunities / questions, what to
read, key numbers, timeline, document passages). Each one is fine on its own. None of them answers the reader's three
questions:

1. **What's the latest?** What changed since I last looked, and what happens next.
2. **Where does everyone stand?** What's been proposed, which boards have recommended or approved what, by what vote,
   and where they disagree.
3. **How did we get here?** The story, from the first meeting to now, with the turning points marked.

What the FY28 budget page shows instead:

| On the page | Problem |
|---|---|
| Catch me up = `what_it_is` + `why_it_matters` | A definition, not an update. Says "$1.4 million short" but not that the estimate was $2.5M in September, or that Dec 2 was spent on special accounts. |
| Decision path (roadmap, 7 stages) | Good. But a stage says "Departments submit Budgets A and B", not which boards voted for which, or by how much. |
| Risks / opportunities / questions | Good. 9 risks in a flat list, not tied to the choices they bear on (the fire ambulance risk belongs to "Budget B for fire"). |
| What to read | Useful for researchers, and it sits above the story. |
| Key numbers | Separate cards for $2.5M (Sep) and $1.4M (Nov). It's one number that moved, but it's shown as two facts. |
| Timeline | 23 entries from 9 boards, all the same weight. The Personnel Board's 4-0 vote reads like a library budget review. Nothing marks a milestone. |
| Every mention / In the town's documents | Flat lists of passages with no link to the timeline or the stages. This is where the page stops making sense. |

**Root cause in the data.** Meeting summary items store `decision.outcome` and `decision.vote`, but nothing records **who
argued what**: no positions, arguments for and against, or concerns. The dossier pass writes facets, not a narrative.
So even a perfect page layout has nothing to show for contention, consensus or the story. The layout and the parsing both
need to change.

**Why re-running today's topic rewrite won't fix it** (checked 2026-12-20, `DOSSIER_INSTRUCTIONS` and `evidence()` in
`ai/topic_passes.py`):
- It asks for facets: what it is, why it matters, key numbers, risks, opportunities, open questions, and *new* timeline
  sentences. Nothing asks what changed lately, what is driving the change, how positions moved, or for a narrative.
- Its input per meeting item is the title, the 1-2 sentence summary, the decision, amounts, risks and opportunities.
  No discussion, speakers or transcript text reach it. Even a perfect prompt couldn't write "the Select Board moved
  from expecting an override (Nov 17) to a draft without one (Dec 15) because of the stormwater fund" unless the
  items happen to say so.
- It keeps the old page and corrects it ("keep what is still true"). That's good for accuracy, but it makes the page
  a running fact sheet rather than an account in order.
So hold the topic rewrites until the story pass (3.3) exists. Nothing rewrites them on its own today: the dossier step
is not in the nightly enrichment steps, only in the hand-run refresh.

---

## 2. The page, top to bottom (FY28 budget as the example)

Order follows the reader: latest → where things stand → the choices → the story → the record.

### 2.1 Header strip: where it stands, in one line
> **Stage 4 of 7 · Select Board reviewing department budgets** · Last discussed Dec 2 · Next: Select Board, Jan 5 (vote the budget)

The roadmap rail stays right under it (already built: `roadmapPath`).

### 2.2 The latest (replaces "Catch me up" at the top)
Two columns, as today: **Since Nov 17** on the left (3-4 dated, cited bullets), **What happens next** on the right (kept).

> **Since Nov 17**
> - **Dec 2, Select Board:** went through recreation, senior center, library and youth budgets. The library director said
>   Budget A leaves materials ~$8,000 under the state certification share.
> - **Dec 2:** finance staff found special accounts that could help (cemetery lot money, an unused $30,000 tree article,
>   $89,000 of opioid settlement funds).
> - **Nov 17:** fire, police and public works presented. The board said it expects to need an override and asked
>   public works for a Budget B about $100,000 lower.

"Since" is the reader's last visit when we know it (cookie, like `myschools`), else the last 30 days. `what_it_is` /
`why_it_matters` move into a **"What this is"** fold under it: open for first-time visitors, closed once they've been here.

### 2.3 Where everyone stands (new)
A small matrix: **proposals × bodies**, one cell per stance, built from votes and recommendations. (The cells below
are drafted by hand from the timeline to show the shape. Some still need checking against the meetings.)

| | Departments | Personnel Board | Board of Health | Select Board | CIPC | Advisory | Town Meeting |
|---|---|---|---|---|---|---|---|
| Budget A (level service, needs override) | submitted | ✓ recommended 4-0 | ✓ preferred | reviewing | — | not yet | Mar 20 |
| Budget B (flat, ~14-15 positions cut) | submitted | ✓ recommended 4-0 | approved | reviewing | — | not yet | Mar 20 |
| Operating override (~$1.4M) | — | — | — | "expects to need one", no vote | — | not yet | ballot, May |
| Capital at $2.2M vs $1.2M placeholder | requested | — | — | asked to set the minimum | discussing | not yet | Mar 20 |

Each cell uses the existing status glyphs (`STATUS`, `StatusPill`) plus the vote count (`VoteDots`), and links to the meeting
item. A **split vote** gets its own mark: "split 3-2" is news, "5-0" is not. Simple shows the row for the main proposal
only. Research shows the full grid.

### 2.4 What's being decided (new; it absorbs Risks / Opportunities / Questions)
The 2-5 **choices on the table**, one card each. This is where contention and consensus go.

> **Budget A with an override, or Budget B with cuts?** · `open` · decides: Select Board Jan 5 → Town Meeting → voters
> - **For Budget A / override:** keeps the second ambulance staffed (fire chief, Nov 17); library keeps state
>   certification (library director, Dec 2).
> - **For Budget B / against an override:** new growth is falling (down $97,300), so more lands on existing taxpayers
>   (Select Board, Nov 4); a School Committee member asked for a clearer explanation of the override (Dec 2025).
> - **Where boards agree:** every board that voted sent both versions; no board has picked one yet.
> - **Risks tied to this choice:** fire ISO rating, ~14-15 positions, one-time free cash leaving a bigger gap next year.
> - **Still open:** how big the override is, single-year vs five-year ($8-10M over five years, Sep 8).

> **How much capital to fund from taxes?** · `open` · $2.2M requested vs $1.2M placeholder (CIPC, Nov 16)

Risks, opportunities and open questions that don't belong to a choice stay in a short "Also worth knowing" list below.

### 2.5 How we got here (new; replaces the flat timeline at this position)
3-6 **chapters**. Each has a title, a date range, a 2-4 sentence narrative, and the milestone(s) it contains, marked with an
icon. Each chapter folds open to its timeline entries.

> **1 · The warning (Dec 2025 – Jul 2026).** Override talk starts at the School Committee. In July the Select Board
> discusses a five-year operating override, about $2M for FY28 and $10M over five years. ◆ *no vote*
>
> **2 · Two budgets from everyone (Aug – Oct 2026).** On Aug 11 the Select Board asks every department for Budget A
> (level service) and Budget B (no increase). The finance director puts the gap at $2.5M. Boards vote both versions by
> Oct 13. ◆ *Aug 11 process set* · ◆ *Oct 13 deadline met*
>
> **3 · The gap narrows, the override firms up (Nov 2026).** Members credit health insurance changes with about $1M of
> savings, and the Budget A gap is put at about $1.4M. New growth drops. The Select Board says it expects to need an override. Capital requests come in
> $1M over the placeholder. ◆ *Nov 4 gap $1.4M*
>
> **4 · Finding money at the margins (Dec 2026 – now).** Special accounts, grants, the library's certification line.

Chapters are a story of the **past**. The roadmap is the **process** (past and future). They link but are kept apart: a
chapter lists the roadmap stages it covers.

### 2.6 Numbers that moved (replaces "Key numbers", lower on the page)
Group key numbers into **threads** by `role` and label, oldest → newest, with a tiny line or step:
"Shortfall: $2.5M (Sep 8) → $1.4M (Nov 4)". Single figures stay as cards. The headline pin (§19) still leads.

### 2.7 The record (bottom, folded)
- **Timeline** (full log), filterable by board, each entry tagged with its kind glyph: vote ✓, proposal, presentation,
  discussion. Grouped under its chapter.
- **Sources**: "What to read" and "In the town's documents" merged into one shelf, **grouped by document** (each passage
  under its document, not a flat list). Research only, open by default there; folded in Simple.
- Every mention in meeting summaries (Research, as today).

---

## 3. What has to change in the parsing

Three layers, cheapest first. No `PROMPT_VERSION` bump: nothing re-summarizes the 195 meetings.

### 3.1 No AI: use what's already stored
- **Entry kind** for each timeline entry and meeting item: from `item.kind` / `decision.outcome` / `decision.vote`
  (vote, approved, recommended, proposal, presentation, discussion). Drives the milestone glyphs and the matrix's
  "voted" cells.
- **Vote parsing**: `decision.vote` ("4-0", "4-1, Smith opposed") → `{yes, no, abstain, unanimous, opposed[]}`.
  The same rule as Town Meeting's counts (for – against – abstaining).
- **Number threads**: group `key_numbers` by `role` + similar label, order by `as_of`.
- **"Since your last visit"**: from items newer than a cookie date. No account needed.

This alone covers 2.1, 2.6, 2.7 and half of 2.3, with no new model calls.

### 3.2 Per-item discussion notes (the ROADMAP §17 add-on, scoped for topics)
New table `item_notes` (one row per meeting item, its own `input_hash`; it never rewrites the summary). The input is the
transcript slice around the item's `transcript_times`, with a SPEAKERS block when the transcript is enhanced, plus the
minutes passage. Model: Haiku (`town-reader`). Output:

```json
{
  "consensus": "unanimous | split | no_vote | not_discussed",
  "positions": [{
    "who": "Fire Chief", "who_kind": "staff | member | resident | official_guest", "body": "Select Board",
    "on": "Budget B for fire",
    "stance": "for | against | concern | question | neutral",
    "point": "Cutting $100,000 of overtime would sideline the second ambulance most of the time.",
    "quote": "verbatim, checked against the slice", "time": "1:12:40"
  }],
  "proposals": [{"what": "Budget B about $100,000 lower", "by": "Select Board", "status": "asked"}],
  "reasons": [{"for": "the outcome or recommendation", "why": "the reason the board gave for it, in one sentence",
               "quote": "...", "time": "..."}],
  "changes": [{"who": "Select Board", "from": "expects an override", "to": "draft balances without one",
               "because": "stormwater enterprise fund would absorb $506,000", "quote": "..."}],
  "public": {"speakers": 3, "for": ["theme"], "against": ["theme"], "concerns": ["theme"]},
  "open": ["questions a member asked that weren't answered"]
}
```

- `reasons` is the "why" behind a vote or recommendation: what the members said they weighed. This is the piece that
  makes a recommendation trustworthy to a resident.
- `changes` records a shift said out loud ("last month we thought…, now…"). Shifts across meetings are worked out at
  the topic level (3.3), not here.
- `public`: counts and themes only. Residents are never named, even when a transcript or the minutes give a name.
  The quote checks still apply to each theme.

Rules: `who` is a role (Simple) or a role plus a name (Research, from `meta.speakers`). Residents are always "Resident",
never named, as on the Town Meeting page. Every `point` needs a quote found in the slice (the validator checks it, as the
card validator does). With only YouTube captions there are no speakers, so `who` comes from what's said ("the chief said")
or stays "a member". The page says so in Research.

Scope it by cost (AI budget tiers): items on the Five topics and the radar, last 180 days, Select Board / Advisory /
School Committee / CIPC first. The FY28 budget is about 60 items, all slices, so it's cheap.

### 3.3 The story pass (topic-level, Sonnet `town-writer`)
A new pass next to the dossier and the roadmap: `topics export --story DIR` → validate → import. Like the roadmap, it keeps
`by='human'` versions and dossier imports keep it. Input: the topic's meeting items (with their `item_notes`), the roadmap,
key numbers and accepted document evidence. Output in `topics.data.story`:

```json
{
  "latest": [{"date": "2026-12-02", "body": "Select Board", "text": "...", "items": ["mi:4:3"]}],
  "chapters": [{"title": "Two budgets from everyone", "from": "2026-08-11", "to": "2026-10-13",
                "text": "2-4 sentences", "milestones": ["mi:61:1"], "items": ["..."], "stages": [0, 1]}],
  "issues": [{"question": "Budget A with an override, or Budget B with cuts?", "status": "open | settled",
              "decided_by": ["Select Board", "Town Meeting", "voters"],
              "options": ["Budget A", "Budget B"],
              "for": [{"option": "Budget A", "point": "...", "items": ["mi:..."]}],
              "against": [...], "agreement": "one sentence on where boards agree", "risks": [0, 3]}],
  "stances": [{"proposal": "Budget A", "body": "Personnel Board", "stance": "recommended",
               "vote": "4-0", "date": "2026-10-30", "item": "mi:..."}],
  "drivers": [{"what": "New growth tax revenue is falling", "effect": "more of any increase lands on existing taxpayers",
               "items": ["mi:7:2"]}],
  "shifts": [{"issue": 0, "who": "Select Board", "date": "2026-12-15", "from": "expects to need an override (Nov 17)",
              "to": "draft budget balances without one, if Town Meeting approves a stormwater fund",
              "because": "...", "items": ["mi:4:1", "mi:1599:3"]}]
}
```

- `drivers`: the forces behind the change (falling new growth, health insurance savings, debt service rising). Each
  is cited, and the page shows it next to "The latest".
- `shifts`: how a position moved between meetings, and why. This answers "how have the differences of opinion
  changed". Each shift cites the item before and the item after.
- Each `issues[]` entry also gets `consensus`: `unanimous | broad | split | unclear`. It is worked out from votes
  first, then from `item_notes.consensus` across meetings, with a one-line reason.

The writer gets the items **in date order** (oldest first) with their `item_notes`, rather than the dossier's newest-first
evidence list. A story is told forwards.

The validator checks: every item id exists and belongs to the topic; each `for` / `against` point is backed by an
`item_notes` position (or a quote) on the cited item; dollar figures and percents are printed in the cited evidence (the
existing sentence-cites rule); chapters don't overlap and cover the first to the last item; `stances` with a vote match
the parsed `decision.vote`. The deterministic stances from 3.1 are merged in first, and the writer fills only what the
votes don't say ("expects to need an override, no vote").

**Built 2026-12-20** as above, with two changes from this sketch: `stances` are drawn as one row per board (a board ×
proposal grid is nearly empty when each department stands on its own budget), and `issues[].points` carry `option`,
`side` and `who` in one list. The deterministic stances from 3.1 are not merged in yet; the writer reads the votes.

The gate is the dossier gate (`dossier_gate`): Five topics, a new meeting item, an editor addition. The `latest` block
is cheap to redo, so it can refresh on any new item without rewriting the chapters.

### 3.4 What an enhanced transcript sets off: today, and what it should

**Today** (traced in the code, 2026-12-20):
1. `transcribe --import` adds the Whisper transcript and marks the YouTube one `superseded_by`.
2. The meeting's summary input changes (`summarize.input_hash` covers the meeting's documents), so the next
   `summaries` step re-summarizes it. That step runs in the nightly enrichment via the API, or in the refresh hand-off.
3. Storing the new summary re-runs `topics.sync_meeting`, which deletes and re-adds the meeting's topic mentions with a
   new `created_at`.
4. That makes the topic's page "due" in `dossier_gate` (a new meeting item). It is rewritten only when someone runs the
   topic refresh.

So yes, it re-triggers, but the richer text is mostly lost on the way. The summary schema has no place for positions or
reasons, so the meeting is squeezed back into 1-2 sentence items, and the topic writer sees only those. One more risk:
a re-summary can renumber a meeting's items, and roadmap stages cite items as `mi:<meeting>:<n>`. After a
re-summary, a stage can point at the wrong item, or at none.

**Should be:**
1. Import → re-summary (as now). Match the new items to the old ones by title, so `mi:` refs that roadmaps and stances
   cite are moved, not lost (or re-run the roadmap for the topics touched).
2. Import → **discussion notes** (3.2) for that meeting's items, keyed to the transcript's hash. They are redone whenever
   the transcript changes, including speaker-name fixes from `speaker_save`.
3. New or changed discussion notes count as material evidence in the story gate. The story pass for those topics comes
   due, and the meeting page's "The discussion" fills in (3.5).

### 3.5 The same debate on the meeting page

The discussion notes are per meeting item, so the meeting page gets them first-hand (this is ROADMAP §17's
"Discussion and major points"). Under each summary item, after the outcome:

> **The discussion** · consensus: *broad, no vote*
> - **For Budget A:** the fire chief said Budget B would sideline the second ambulance most of the time. ▶ 1:12:40
> - **Concern:** a member asked whether one-time free cash just moves the gap to FY29. ▶ 1:31:05
> - **Why the board asked for a lower DPW Budget B:** … ▶ 1:44:10
> - **Public comment:** 2 residents, both on ambulance response times. *(Residents are not named.)*
> - **Still open:** …

- Time links use `seekLink`, so they play in the page's video.
- Simple shows the consensus word, one line for and one against, and the reason for the outcome. Research shows
  everything, names from `meta.speakers`, and roles.
- Debate across meetings belongs to the topic page (`shifts`). The meeting page links each item there: "How this
  has changed: FY28 budget →".
- Meetings without a transcript get notes from the minutes alone. Those are thinner, and the page says "From the
  minutes; no recording was transcribed."

### 3.6 Where enhanced transcripts help most
- **Positions with names and roles** (3.2) instead of "a member said".
- **Consensus that isn't a vote**: three members say they expect an override, none against. That's agreement without a
  motion, and only the transcript shows it.
- **Time per issue** across meetings ("about 2 hours 40 minutes of Select Board time on the FY28 budget since August"),
  an attention signal for the header strip and the radar.
- Priority for Whisper runs: the Select Board budget meetings from August on, then the Advisory Committee's budget hearings
  when they start.

---

## 4. Simple vs Research

| Section | Simple | Research |
|---|---|---|
| Header strip + rail | yes | yes |
| The latest / What happens next | yes | yes, with sources |
| What this is | folded | folded |
| Where everyone stands | main proposal row only | full grid, vote dots, links |
| What's being decided | question, status, one line for / against | all points, who said them, quotes, transcript links |
| How we got here | chapter titles + narratives | plus the timeline entries under each |
| Numbers that moved | threads only | plus sources |
| Record (timeline, sources, mentions) | folded | open |

---

## 5. Order of work

1. **Reorder the page with today's data** (3.1). **Built 2026-12-20.** Status line, The latest (top steps of the last three
   weeks by board tier, then votes; two per meeting; meeting items newer than the timeline added and marked "New"),
   "What this is" folded, entry kinds and vote dots on the timeline ("How we got here", with the at-a-glance tiles),
   number threads ("Earlier: ~$2.5M (Sep 8)"), Sources at the bottom (search, What to read, passages grouped by
   document). A roadmap stage also counts its own board's item on its own date (`roadmapPath`). Not done: "since your
   last visit" (open question 3); the stance grid needs 3.2.
2. **Discussion notes pass** (3.2). **Built 2026-12-20** (`ai/discussion.py`, migration 0047, "The discussion" on the
   meeting page). Piloted on the Nov 17 and Dec 15 Select Board meetings (6 items, Haiku, all quotes checked). The
   schema as built: `consensus` + `consensus_note`, `positions` (who, who_kind, on, stance, point, quote, time),
   `reasons` (outcome, why), `changes` (before / after / because), `public` (speakers, themes), `still_open`. Still to
   do: the trigger on transcript import (3.4; today run it with `--meeting`), a nightly API step, and sharper stance
   labels (the pilot tagged a chief arguing against Budget B as "concern").
3. **Whisper the FY28 budget meetings** (Select Board from August, CIPC, Advisory when it starts) and run step 2 on
   them. Fix the `mi:` renumbering on re-summary before this, since these meetings get re-summarized.
4. **Hand-make the FY28 story** with `town-writer` from those notes, and review it together.
5. **Story pass** (3.3): CLI, gate, validator. Five topics first, then the stance grid, issue cards, drivers and shifts
   on the page.
6. **Retire the old topic rewrite's narrative role.** The dossier keeps the facts (key numbers, who decides,
   definitions), and the story pass owns latest, chapters, issues and drivers. Topic rewrites stay on hold until then.

## 6. Open questions

1. Is **"What's being decided"** (choices with for / against) the right frame for contention? Or would you rather see
   contention per roadmap stage?
2. Should **"What to read"** go to the bottom as part of Sources, or stay higher in Research?
3. **"Since your last visit"** needs a cookie with the date of the last visit per topic. Is that OK, or should it always
   be "last 30 days"?
4. Should we start Whisper runs on the FY28 Select Board budget meetings now, so step 2 has named positions?
