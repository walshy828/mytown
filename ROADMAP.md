# Roadmap

A place to get ideas out and work out how they fit. Not a commitment list.

**How to use it**
- New idea → drop one line in [Inbox](#inbox). No need to justify it yet.
- When an idea is worth thinking through, give it its own section: **Idea · Why · Challenges · Proposal · Open questions · Next steps**.
- Status tags: `idea` → `shaping` → `ready` → `building` → `shipped` / `parked`.

| # | Item | Status |
|---|---|---|
| 1 | [Audiences: one site, several ways in](#1-audiences-one-site-several-ways-in) | `shaping` |

---

## 1. Audiences: one site, several ways in

`shaping` · opened 2026-12-05

### Idea

Let the same content be read by different kinds of residents, each getting what they need without the site
going overboard for any one of them. Three starting personas:

| Persona | What they say | What they need |
|---|---|---|
| **Newcomer**: new to government | "I don't get this. Tell me why I should care." | Plain language, the *so what*, what a term means, one thing to do next |
| **Follower**: knows a little | "Show me what's going on, what's trending, what matters, who's driving it, and whether the town is making progress on its plan." | A feed of what's new and coming up, trends, priorities, influence, strategy vs progress |
| **Deep diver**: wants it all | "Give me the details on everything." | Full minutes and transcripts, votes, numbers, documents, history, sources |

The thread running through all three: **help people see what's in front of the town, how they can improve
things, and how local decisions affect their taxes and life here, now and over the long run.**

### Challenges (pushing back)

**1. "Persona" mixes up two separate things: how much you know, and what you care about.**
The three personas are really levels of *knowledge*. But people come to a town site because of a *stake*:
a development next to their house, their kid's school, a tax bill that jumped. A newcomer who lives next to
a proposed 40B project will read the zoning board minutes line by line. An expert may only care about the
schools. If the site is organised around knowledge level alone, it misses why people actually show up.
→ Treat it as **two dials**: *depth* (how much detail) × *interests* (what I follow). See Proposal.

**2. Don't make people choose a persona up front.**
People switch modes. The same person skims the home page as a Follower, then dives into one budget line.
A "which persona are you?" gate makes people label themselves, and it splits the site into three versions to
maintain. → **One page, three depths, never three sites.** Every page reads top to bottom from plain to
detailed, and the depth setting only decides how much is open by default.

**3. "Who's influencing it" is the riskiest feature here.**
It's valuable and it's where credibility gets lost. Done badly it reads as gossip or as taking sides,
especially once the site is public. → Show only what's on the public record: who made and seconded motions,
how people voted, who presented, who spoke in public comment and how often, campaign finance (OCPF),
appointments. Describe actions, never motives. Keep `name_confidence` visible, since captions misspell names.
Decide the neutrality rules before building this.

**4. "Strategy and progress" needs a strategy to measure against.**
That only works if the town has written goals: Master Plan, Select Board annual goals, Capital Improvement
Plan, Housing Production Plan, school district strategic plan. We collect none of these yet. → This is a
data-sourcing job first and a UI job second. Start with one document (probably Select Board goals or the
Capital Plan) and track items as `not started / in progress / done / stalled`, with evidence links to meetings.

**5. "How it affects me" is the actual product, for every persona.**
Turning a decision into "about $X a year on a typical single-family tax bill, for N years" is what makes
the Newcomer care, gives the Follower context, and is what the Deep diver will check. Short term vs long term
matters a lot here: a debt exclusion ends, an operating override is permanent, and a capital plan item now
can mean a borrowing vote in three years. This should be shared plumbing, not a persona feature.

### Other personas to consider

| Persona | Why they're different | Verdict |
|---|---|---|
| **Triggered resident** ("something is happening near me / to my kid / to my bill") | Probably the most common real way in. Arrives mid-story on one issue, from a link or a search, and needs the backstory fast | **Add.** Topic pages are their home; they need "catch me up in 60 seconds" at the top |
| **Would-be participant** (volunteer, committee seat, running for office) | Wants to know what a board actually does, time commitment, open seats, how to apply or run | **Fold into interests** ("Getting involved"). We already have vacancies and `/involved` |
| **Household budgeter** (fixed income, senior, young family) | Cares about one number: what does this cost me? | **Fold into interests** ("Taxes & household cost") + a tax-bill calculator |
| **Parent** | Schools: budget, buildings, policy, regionalisation | **Fold into interests** ("Schools") |
| **New arrival to town** (just moved here) | Not new to government, new to *this town*: who runs what, when Town Meeting is, how to register | **Partly**: a "New to Southborough" explainer in `/learn`; don't drift into trash-day/services territory |
| **Officials, staff, local press** | Deep divers who need citations, exports and accuracy, and are likely to criticise | **Treat as Deep diver**, plus a "cite this" link and source links on every number |
| **Business owner** | Permits, zoning, commercial tax rate | **Park** for now |

### Proposal

**Depth: three levels.** Extend the existing `basics | deep` cookie in [web/src/lib/view.ts](web/src/lib/view.ts) to
`start | follow | deep`. The default comes from how someone arrives (home page → `follow`, `/learn` →
`start`), and it can be changed on any page.

**Interests: three or four lenses** someone can follow, which reorder and filter the feed:
*Taxes & household cost* · *Schools* · *Land, housing & development* · *Getting involved*.
These already line up with the summary categories (`money`, topics, `volunteer_opportunities`).

**What each depth shows by default** (same page, more open as you go down):

| Page | Start | Follow | Deep |
|---|---|---|---|
| Home | "3 things that affect you this month", each with *why it matters* and one action | This week's digest, coming up, trends, topic status | Plus every meeting, run history, data gaps |
| Meeting | Headline + "why should I care" | Summary, decisions, votes, deadlines | Detailed summary, transcript with timestamps, documents, people, caveats |
| Topic | What it is, why it matters, what happens next | Timeline, key numbers, who decides, open questions | Every source meeting, full numbers history, risks/opportunities |
| Budget | Your estimated bill and what drives it | Trends, levy vs limit, overrides and exclusions | Raw Databank series, line items, source files |
| Decisions | What was decided, in one line each | Vote, body, next step | Full motion text, vote by member, links to minutes |

**Shared building blocks** (help every persona, build these first):
1. **Plain-language layer**: hover/tap definitions for terms (levy, free cash, debt exclusion, 40B) from the existing `/learn` content.
2. **Household impact**: one function that turns an amount + type (override / exclusion / capital / grant) into $/year on the average single-family bill, and for how many years. Show it wherever `tax_impact` appears today.
3. **"Catch me up"** block at the top of every topic page (for the Triggered resident).
4. **"What can I do?"** on anything still open: comment by date X, attend meeting Y, contact body Z, apply for seat W.

**Data/AI changes**
- Meeting summaries already come in layers (`headline` → `summary` → `detailed_summary`). Add a
  `why_it_matters_to_residents` field and a `start`-level one-liner per item, so Start doesn't just get a shortened Follow.
- Topics already have `what_it_is` / `why_it_matters`. Add `what_you_can_do` and a household-impact estimate.
- Influence: derive from structured fields (motions, votes, presenters, public comment), not from free-text model output.
- Strategy: new source type for plan documents, plus a `goals` table with status and evidence links.

### Open questions for you

1. Is the long-term audience Southborough residents generally, or people already curious about government? It changes how much effort goes into Start.
2. How far should "who's influencing" go? Public-record actions only, or also patterns (e.g. "most frequent public commenters on housing")?
3. Which town plan should "strategy vs progress" start from?
4. Should someone be able to *follow* things (topics, boards, interests) and get them in the weekly digest / ntfy, or is the site read-only for now?
5. Once it's public, is neutrality a written rule (published methodology page)? I'd recommend yes.

### Next steps (smallest useful first)

1. Agree on depth × interests. Rename `basics/deep` → `start/follow/deep` and add the depth switch to every page.
2. Household impact helper + show it next to every `tax_impact`.
3. Glossary tooltips from `/learn`.
4. "Catch me up" + "What can I do?" on topic pages.
5. Interest lenses on the home page.
6. Summary schema additions (bump `PROMPT_VERSION`; summaries get regenerated as inputs change).
7. Scope influence (after Q2) and strategy tracking (after Q3) as their own roadmap items.

---

## Inbox

- _(drop ideas here, one line each)_
