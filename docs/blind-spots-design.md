# Blind spots: what matters but isn't getting attention

_Design, 2026-12-14. Status: steps 1 (development pipeline), 2 (gaps), 3 (capital ledger, `/capital`) and 4 (stakes/attention scores, Home band) built 2026-12-14; step 5 `idea`. Editors pin and hide cards in Admin → Topics → Under the radar (or `towndigest radar --pin/--hide`). ROADMAP §12._

The Southborough Five answers "what's hot": the topics with the most activity, deadlines and money. This adds the other
half: **what's important but quiet**, and **what the record can't tell us yet**. On the site it's called "Under the radar",
not "blind spots", because "blind spots" sounds like a criticism of the boards. The site says what the record shows and
doesn't show. It never says a board missed something.

## The example that started this

A developer has proposed 60 apartments at **0 Southville Road** (Map 5, Parcel 8) under MBTA Communities zoning, and the
Planning Board is holding a public hearing. It was inside the topic `mbta-communities-housing` ("MBTA Communities
multifamily housing"), so the title showed the policy, not the project. A resident only found the 60 apartments by
opening the topic and reading. Anything that adds dozens of homes is something residents want to know about, even while
it's still in early hearings.

It also showed a second problem: YouTube auto-transcripts hear "Southville" as "South Hill". The topic page picked up
"0 South Hill Road" from the transcripts, though the printed packet says 0 Southville Rd. A list of local street names
for transcript text and summaries would prevent this (follow-up).

## Three kinds of blind spot

| Kind | Question | Example | What it needs |
|---|---|---|---|
| **A. Quiet but consequential** | What big thing is moving with little attention? | 60 apartments at 0 Southville Road | Stakes score vs attention score; development pipeline |
| **B. Information gap** | What matters that the record doesn't answer? | Total 10-year capital need; what the water plan adds up to | `gaps` entries, site-wide |
| **C. Deferred consequence** | What did we put off, and what does putting it off cost? | A plow truck deferred in FY26, back in FY28 at a higher price | Capital ledger + asset age |

### A. Quiet but consequential

**Stakes score** (new, 0-100): what a topic or project would change, read from its evidence and key numbers:
- size: housing units, acres, square feet, dollars (ignore `usd_ignore`)
- permanence: a zoning change, land sale or purchase, an operating override, a long contract or easement count more than
  a one-year spend
- the boards involved: Planning, ZBA, Conservation, Water/DPW, Town Meeting
- filings: 40B, MBTA Communities, site plan review, special permit, subdivision, Chapter 61 right of first refusal
- what it affects: schools (enrollment), traffic, water and sewer capacity, tax base

**Attention score**: what `rank.py` already counts (activity, Select Board time, reader interest from `topic_views_daily`,
and every board's activity on the topic). If ROADMAP §11 (visit analytics) is built, its page-view counts feed in too.

**Under the radar = high stakes, low attention.** It's the mirror image of the Five, and an item never shows in both.
The scores are worked out each night beside the daily rank snapshot, with the reasons attached ("60 units; 2 Planning
Board hearings; not on a Select Board agenda"), so a card can say *why* it's there. `rank.py` and `priority.ts` stay in
step as they do today.

**Development pipeline.** Each development project gets its own topic: titled by address first, a child of the policy
topic (`parent_topic_id` is meant for real sub-projects like this), area `development`. For example:
`0-southville-road` "0 Southville Road (60 apartments, MBTA Communities)" under `mbta-communities-housing`. It carries:
- address, units or square feet, the permit route (40B, MBTA site plan, special permit, subdivision), the applicant
- stage: filed → hearing open → hearing continued → decision → appeal period → built, plus the next hearing date
  (`roadmap` stages and `next_deadline` already do this)
- the boards involved, drawn with `BodyChain`

`120-turnpike-road` is already set up this way; `comprehensive-permits-40b` is the same project under a different name
and should be merged into it.

To find projects, a sweep runs over Planning, ZBA and ConCom agendas, legal notices and packets. It looks for an address
together with a permit type, plus "units", "lots" or "square feet". Each match becomes a `topic_proposals` entry (create,
or attach to an existing project) that an editor approves. The sweep never creates topics on its own.

### B. Information gaps

The `gaps:` pattern from assets.yaml and the Algonquin page, applied across the site. A gap has:
- `what`: the question in plain words
- `known`: what the record does say, cited (`{doc, page}` or `{meeting}`)
- `missing`: what it doesn't say
- `who`: the board or department that could answer it
- `ask`: the question, phrased for public comment or an email (see below)
- `closed_by`: the cite that answered it, once it's answered

Gaps attach to a topic, a board or a page. Store them in a new `gaps` table so editors can add them in Admin and the
dossier writer can propose them. When the topic writer is given a question its evidence can't answer, it writes the gap
instead of guessing.

### C. Deferred consequences: the capital ledger

This is the hardest of the three and the most useful. The goal is to show that a cut or deferral this year moves the
cost into a later year, usually larger.

**Ledger** (new table `capital_requests`): one row per request per year.

| Field | Notes |
|---|---|
| `item_key` | ties together the same need across years (e.g. `dpw-plow-truck-12`) |
| `fiscal_year`, `department`, `title`, `amount` | as requested |
| `asset_ref` | the row in assets.yaml it would replace, if any |
| `outcome` | requested / recommended by CIPC / funded (article, free cash, borrowing, enterprise fund) / reduced / deferred / withdrawn |
| `cite` | the request sheet, CIPC ranking or Town Meeting vote |

From the ledger the page shows:
- **Deferred backlog**: total requested but not funded, by the year it was first asked for, and whether it's growing
- **Back, and bigger**: items requested again after a deferral, with both amounts and both cites
- **End-of-life wall**: assets.yaml year plus expected life per kind. A chart of how many vehicles, roofs and systems reach
  end of life in each future year. A big bar in one year is the snowball made visible.
- **Long-range plans**: the 2020 10-year plan and the Water System Capital Improvement Plan (doc 315), compared with what
  was actually funded year by year

**What we hold today** (checked 2026-12-14):
- Topic `capital-plan` (4 key numbers) and `capital-improvement-committee-general`
- CIPC agendas and packets for Nov-Dec 2026 (docs 11, 21, 28, 1700) and the Nov 2025 joint meeting with the Select Board (doc 1742)
- *Fiscal Year 2023 Capital Request Approvals* (doc 226, one page)
- *Water System Capital Improvement Plan* (doc 315, long)
- *Capital Planning Policy* (docs 343 and 1223, the same document)
- School and regional capital planning subcommittee packets, 2025-2026
- `warrant_articles`: only the Oct 2026 Special Town Meeting so far (8 articles, none for capital). Annual Town Meeting
  capital articles are needed for "funded".
- `assets.yaml`: about 66 rows, with gaps for fire and police vehicles and equipment, and no expected-life field yet

**What we don't have, which becomes the first set of gaps:** request lists for FY24-FY27, the 2020 10-year plan itself
(it needs finding in the catalog or a records request), CIPC rankings by year, an expected life for each asset kind, and
the outcome of each request after Town Meeting.

Rules:
- Every number cites the page that prints it, as on /schools and /assets.
- "Back, and bigger" only matches items that are clearly the same: same department and asset, set by an editor or the
  AI with a quoted reason. Never by fuzzy title alone.
- The page states facts ("requested in FY26 at $X, deferred; requested in FY28 at $Y"). It doesn't predict
  ("this will cost $Z"), unless the town's own document gives that figure.

## Questions the record doesn't answer yet

Each open gap's `ask` is a short, neutral question to one board, for example:

> To the Capital Improvement and Planning Committee: of the FY28 requests not recommended, which were also requested
> in FY26 or FY27, and at what amounts?

- Shown on the board's page and the topic page as "Questions the record doesn't answer yet", with a copy button and the
  board's next meeting and how to comment. Clicking does nothing else: the site never sends anything to anyone.
- When a later packet, minutes or answer is ingested and the refresh finds the answer, it proposes `closed_by` with the
  cite. An editor confirms, and the gap shows as answered with a link.
- Editors can send questions themselves. The site has no "ask the town" form.

## On the home page: "Under the radar"

A band under the Five with 1-3 cards that change each week (Monday, like `school_fives`). Each card has:
- **What**, with a kind icon and word: development, capital, information gap, plan
- **Why it might matter**: one cited sentence, neutral
- **How much attention it's had**: "2 Planning Board hearings; not yet on a Select Board agenda", from the attention reasons
- **What we don't know yet**: the top open gap, if there is one
- link to follow (the topic page, or the capital page)

Choosing the cards:
- At most one per kind, so a capital deferral can sit next to a development
- Nothing that's in the Five. Nothing shown in the last 4 weeks unless something new happened.
- Editors can pin or hide a card (`radar_overrides`; Admin → Topics → Under the radar). Swapping is a hide plus a pin.
- The selection is stored per week (`radar_picks`) so it's stable and can be audited.

The band follows visual-language.md: icon + word, no new status colors. "Under the radar" is identity, not status, so
it gets a pale tint only. Research mode adds the scores and reasons.

Other places it shows:
- `/capital` (Budget menu): the ledger, backlog, back-and-bigger list and end-of-life wall
- `/development` (or a section of `/government` → Planning): every active project with its stage and next hearing, as a
  list and later a map (MassGIS parcels, see assets-design.md)
- Board pages: that board's open questions
- MCP: `under_radar` and `gaps` read tools, so Claude can answer "what am I missing?"

## Guardrails

- Neutral words, as in docs/ai-writing-guide.md: "has not been on a Select Board agenda", never "ignored" or "overlooked".
- Every claim is cited, and attention numbers come straight from counts.
- Low attention isn't proof something matters. A project needs a real stakes reason before it can be a card.
- Projects name properties and applicants, which are public record, but never residents who spoke at a hearing.
- Editors have the last word on every card, and the scoring code is open for anyone to check.

## Build order, smallest useful first

1. **Development pipeline.**
   - Split 0 Southville Road out of `mbta-communities-housing` as its own address-first topic.
   - Merge `comprehensive-permits-40b` into `120-turnpike-road`.
   - Add the permit-filing sweep that proposes projects.
   - Build the `/development` list.
2. **Gaps table**, plus the board and topic "questions" sections. Load the assets.yaml and Algonquin gaps into it.
3. **Capital ledger.**
   - Load FY23 approvals, the Nov-Dec 2026 CIPC packets and the water CIP.
   - Search the catalog for the 2020 10-year plan and the FY24-FY27 request lists; whatever is missing becomes a gap or
     a records request.
   - Add expected life per asset kind to assets.yaml.
   - Build the `/capital` page.
4. **Stakes score and the "Under the radar" home band**, once 1-3 give it real items to rotate.
5. **ROADMAP §11 attention data** feeding the attention score, when it's built.

## Open questions

1. Public label: "Under the radar", "Worth knowing" or "Quietly underway"?
2. Should development projects be topics (children of the policy topic), or a separate `projects` table that topics link to?
   Topics reuse roadmaps, evidence and dossiers, so that is the proposal.
3. Should each project page show an attention line ("2 hearings, 0 Select Board"), or only the home band?
4. Should we file records requests for the missing capital lists, or wait to see what the catalog holds?
