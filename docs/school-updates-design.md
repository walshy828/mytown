# School updates: keeping a parent informed (assessment and plan)

_Written 2026-12-12. Status: step one built 2026-12-12 (collector, summaries, the Five on the school pages); step two built 2026-12-12 ("My schools" picker, merged Your Five on `/schools`, RSS per school at `/schools/feed/<school>`). Changed 2026-12-23: `/schools` shows one school's Five at a time (`SchoolWeek`, "Yours" first) instead of all side by side. Not built yet: `/schools/updates`, the monthly focus page, Vision 2032 goals._

## 1. The question

The schools pages show money, buildings and plans from School Committee packets. Parents also want to know what is
happening in their school week to week: what the principal is focused on, what went well, what is being worked on,
what is coming up, and whether any of it connects to the budget and the Regional School Committee's plans. The
Algonquin principal sends this as a weekly ParentSquare post. Can we collect it, summarize it with sources, and show
it on the dashboard without turning a government site into a school newsletter?

## 2. What's out there and what we can reach (checked 2026-12-12)

| Source | Public? | What it has | How often |
|---|---|---|---|
| **ParentSquare feed** (`parentsquare.com/schools/15973/feeds`) | **No.** Needs a parent sign-in | Every post, including class and group posts | Daily |
| **School websites (ParentSquare "Smart Sites")**: each school's home page lists posts the school marked public, at `/index.php?pageID=smartSiteFeed&psqFeed=true&articleID=N` | **Yes**, full text, no sign-in | The weekly principal's newsletter and school-wide notices. Each article links to the original ParentSquare post (`parentsquare.com/feeds/N`, same id) | Weekly |
| District site `nsboro.k12.ma.us`, same mechanism | Yes | **NSboro News**, the Superintendent's weekly letter: highlights from all ten schools, surveys, programs, the School Committee calendar | Weekly (Tuesdays) |
| District strategic plan "Vision 2032" (`nsboro.k12.ma.us/strategic-plan`) | Yes | The district's goals: the frame for "where is the focus" | Yearly |
| The Harbinger (ARHS student newspaper, linked from the ARHS site) | Yes | Student reporting | Irregular |
| School Committee packets, DESE, budget books | Yes, **already collected** | Budgets, enrollment, MCAS, plans | Per meeting |
| Your own ParentSquare emails (Gmail) | Private to you | All posts sent to you, including class posts | Daily |

**The key finding:** we don't need ParentSquare access. The district runs its websites on ParentSquare Smart Sites,
and the weekly newsletters are published there in full. All five schools that serve Southborough families post them:

| School | Site | Weekly post | Latest on the home page |
|---|---|---|---|
| Algonquin Regional High School | arhs.nsboro.k12.ma.us | "Weekly update" (Principal Sean Bevan) | Dec 11, 2026 |
| Trottier Middle School | trottier.nsboro.k12.ma.us | "TMS The Week Ahead" | Nov 18, 2026 |
| Neary Elementary | neary.nsboro.k12.ma.us | "The Weekly Wizard" | Dec 11, 2026 |
| Woodward Memorial | woodward.nsboro.k12.ma.us | "This Week at Woodward" | Nov 13, 2026 |
| Finn Elementary | finn.nsboro.k12.ma.us | "Family Newsletter" | Oct 16, 2026 (may have stopped posting publicly) |
| District (all schools) | nsboro.k12.ma.us | "NSboro News" (Superintendent) | Dec 8, 2026 |

The five Northborough schools (Proctor, Lincoln Street, Peaslee, Zeh, Melican) use the same setup, so covering them later
is a config change.

**Limits found:**
- Each home page lists only the **latest ~4 posts**. I did not find an archive page. History builds up from the day we
  start collecting, unless an archive turns up or you backfill from your own ParentSquare emails (below).
- Only posts the school marks public appear. Class, team and group posts stay inside ParentSquare. That is the right
  line for a public site anyway.
- Some sections are images (flyers). The ARHS Dec 11 post's "From the Boy's Basketball Team" section is a picture
  with no text. OCR (`towndigest extract`) covers these.
- The Gmail connector is disconnected right now, so I could not check your ParentSquare emails. They would be a
  private backfill only, never shown on the public site.

## 3. Does it belong in this app or a separate one?

**Same app, same pipeline, its own front door.** Reasons:

- What makes this better than reading the newsletter is the **connection** to what you already collect: the athletics
  fee in the Dec 11 ARHS post ($200 per season, $900 family cap) is a budget revenue line; the cell phone policy is
  already a topic; facilities, staffing and programs come up in both the newsletters and the RSC packets. A separate
  app would have to rebuild collection, citations, topics, the highlight reader and the MCP server.
- Keep the government focus by keeping school news **out of the town-wide ranking**: newsletter items don't count
  toward the Southborough Five or the home page. They feed the school pages and the school topics only. An item
  reaches a topic page only when it matches an existing school topic (budget, policy, facilities).
- If you later want a parent-only product (per-child digest, class posts from your own inbox), split it off then.
  The data model below doesn't block that.

## 4. Two parents, and a Five for each school

### The two parents
- **The busy parent** (`Simple`): "What do I need to know or do this week, for my kid's school?" Half a minute, on a
  phone, probably from a link. Wants: what's next, what needs action, one thing that happened, and anything being
  decided that will change their school.
- **The detail parent** (`Research`): "Show me everything and how it connects." Wants the full history of posts,
  every item, the budget and committee tie-ins, how the school compares, and whether the weekly talk matches the plan.

These map onto the existing `view` cookie (Simple / Research). Same pages, same data, different amount shown, as
everywhere else on the site. No new mode.

### Where I'd change the design (challenge)

**1. A school's Five should be five *things this week*, not five topics.** The Southborough Five ranks ongoing
*issues* by meeting activity over a 30-day half-life. Copy that to one school and it falls apart: a single school has
maybe one to three real ongoing issues at any time (Neary: the building project; Trottier: the phone policy). Forcing
five would mean filler. A parent's week is also shaped differently: dates and deadlines, wins, and only now and then
a decision. So **"The Trottier Five" is a weekly digest of items in fixed slots**, picked by rules, frozen for the
week (snapshot like `topic_score_history`, so "last week's Five" exists and the list doesn't jump around):

| Slot | How many | From | Picked by |
|---|---|---|---|
| **Do this** | 1-2 | Newsletter deadlines, surveys, sign-ups, fees | Nearest due date that applies to the whole school (or a whole grade) |
| **Coming up** | 1 | Newsletter events + School Committee meetings that discuss this school | Soonest, whole-school first |
| **Being decided** | 0-1, **always shown when there is one** | School Committee / RSC items and topics tied to this school (budget vote, Neary SOI, policy change) | The school topic with the highest existing priority score |
| **Went well** | 1 | Achievements and recognitions | Most recent, whole-school or team over individual |
| **Being worked on** | 0-1 | Initiatives, changes in how things run | Most recent |

The "Being decided" slot is the reason this belongs on a government dashboard: it's the one thing the newsletter
won't tell a parent. It always gets a place when something is open, even if a reminder would otherwise outrank it.

The ongoing issues stay as they are, as **topics** in area `schools`, with a `school_ids` tag so a school page can
list "Issues in front of <school>" (zero to three, not forced to five). That's the Research view of the same thing.

**2. Parents care about their own schools, not one school at a time.** A family with a Neary second grader and an
Algonquin freshman wants one list. Add the second dial the roadmap already describes (depth × interests):
**"My schools"**, a pick of one or more schools kept in a cookie (no account). `/schools` then opens with **"Your
Five"**, merged across the picked schools, each line marked with a `BodyIcon`-style school badge, no more than 7
lines in all. Without a pick, `/schools` shows the district view and a one-line "Pick your schools" prompt.

**3. The busy parent may not come to a website at all.** They already get the ParentSquare email. What brings them
back is the short version plus what the newsletter leaves out (the decisions). A **weekly digest** of Your Five
(email, or an RSS feed per school as a no-account first step) is probably the real channel for this parent. Park
email as a later phase: it means storing addresses and sending mail, which this project doesn't do today. A per-school
RSS feed of the Five costs almost nothing and could ship with the first step.

**4. Quiet weeks and quiet schools are shown honestly.** No newsletter this week (Finn's last public one is Oct 16):
the Five fills from committee items and the calendar, and says "No newsletter from Finn since Oct 16". It never
pads with old items; an item older than 14 days doesn't appear in a Five.

### What each parent sees

| Page | Simple (busy parent) | Research (detail parent) |
|---|---|---|
| `/schools` | **Your Five** (merged across your schools), then each school's name with one line. | Your Five, then every school's Five side by side, the district letter, school topics ranked, the money and plan pages already built. |
| `/schools/<id>` | **The <School> Five**, then "Coming up" (next 3 dates). Each line: kind icon, one sentence, date, "Read it" (our reader, scrolled to the quote). Budget and staff sections collapsed. | The Five, then: **all items this month by kind**, issues in front of the school (topics), **where the focus is** (monthly), every post (newest first, with original links), plus today's money, classes, staff and capital sections. |
| `/schools/updates` | Not in Simple nav (reached from "See all"). | Every item across schools, filtered by school, kind and month; counts by kind per school ("what each school talks about"). |
| A post (`/documents/<id>`) | Our summary lines with the quoted passage marked; "Original post" link. | Same, plus all items, links found in the post, and matched topics. |

**Monthly "Where the focus is" per school** (Research; Simple gets its first sentence), written from that month's
items plus the matching packet evidence:
- **Going well**: recognitions and achievements (concerts, competitions, programs launched).
- **Being worked on**: initiatives and changes (new attendance rules for athletes, surveys, schedule changes).
- **Issues in front of the school**: concerns the school itself names, plus open items from School Committee packets
  for that school (budget gaps, enrollment, facilities).
- **Ties to the plan**: each line tagged with a Vision 2032 goal, the same way town items carry Select Board goal
  tags (`goals.yaml`). This answers "is what the school talks about each week what the district said it would focus on?"
- **Ties to the budget**: when a newsletter line names something that has a budget line or a packet discussion,
  link to it ("Athletic fees: see the FY28 regional budget, page N").

### Item kinds and the fields the Five needs
Kinds (one icon each, from `visual.ts`; status colors are not used for kinds):
`achievement` · `initiative` · `issue` · `policy` · `event` · `deadline` · `survey / input wanted` · `reminder`.
Reminders (bring a coat) are collected but never shown in a Five and hidden by default in Research.

The summary must capture, per item: `action_needed` (bool), `due_date` / `event_date`, `scope` (`school`, `grade`,
`team or club`, `individual`) and `school_ids`. These drive the slot rules; without them the Five can't be picked by
rule and would need an AI ranking, which is harder to explain on the page. Every Five shows "Why these five" in
Research, the same way the Southborough Five shows its working.

## 5. Sourcing: same rules as the rest of the site

- Every item carries a **verbatim quote** from the post. The validator checks the quote is in the stored text, the same
  as `cards --validate`. Every figure in an item must appear in that quote.
- Each post is stored as a document (kind `school_post`, one page), so the existing in-site reader and
  `web/src/lib/highlight.tsx` work: `/documents/<id>?q=<quote>` scrolls to and marks the passage. Outbound links go to
  the school site article, with the ParentSquare post id shown as "Original post".
- Links inside the post (survey forms, ticket pages, flyers, the athletics site) are kept in `meta.links` and shown
  next to the item that mentions them. We don't follow them in v1, except PDFs that `page_watch` can already fetch.

**Student privacy (must have):**
- **No student names** in summaries or on any page, even for awards ("a senior's bridge design", not the name).
  The posts name minors (the Dec 11 ARHS post names two students). The prompt says so, and the validator rejects items
  with a capitalized name next to "student / senior / freshman / grade". Staff names (principal, teacher) are fine.
- **No photos.** The site shows the summary and links out. We store text only.
- These are public posts on a public school website, but republishing whole newsletters doesn't help anyone. Same rule as
  MySouthborough: `republish: false`, summarize and link.

## 6. How it is built (fits the existing pipeline)

1. **Collector: `smartsite_feed` adapter** (new, small). For each school site in the town yaml: read the home page,
   find links matching `pageID=smartSiteFeed&psqFeed=true&articleID=N`, fetch each article we don't have, take the
   `<main>` text, the posted date, the title, the `parentsquare.com/feeds/N` link and the outbound links. Store as
   kind `school_post` with `meta.school` (the `schools.yaml` id, or `district`). Same polite pace as the town site
   (`PoliteClient`); 6 home pages + ~6 new articles a week. Runs in the daily collection. A post edited after
   publication gets a new content hash and is re-summarized.
2. **Summaries: a `school_post` card** (Pass A style), by `town-reader` (Haiku) through the export / validate / import
   flow, and later in the nightly API summaries. Schema: `items[] {kind, text, quote, school, date?, links[],
   topic_ids[], plan_goal_ids[], figures[]}`. One small post = one agent call.
3. **Matching:** items go through the existing topic matching, limited to topics in area `schools` (plus school budget
   topics). Matches add evidence to those topics; they do not add priority points to the town ranking.
4. **Vision 2032 goals:** collect the strategic plan once (it's a district page and likely a PDF), and write
   `towns/southborough-ma/school_goals.yaml` the way `goals.yaml` was built, one citation per goal. Needs your review.
5. **The Five:** `towndigest schools five` (in the nightly run, frozen each Monday into `school_five_history`): applies
   the slot rules to the week's items and the school-tagged topics. Topics get `school_ids` (proposed by matching, kept
   by hand like `area_id`).
6. **Web:** the school Five on each school page, Your Five and the "My schools" picker on `/schools`, Simple/Research
   splits as in section 4, `/schools/updates`, an RSS feed per school's Five; later the monthly focus page per school
   (`town-writer` Sonnet, from the month's items plus packet evidence, every line cited).
7. **MCP:** `search` already covers documents; add `school_post` to its kinds and a `school_updates(school, since)` tool.

**Size:** steps 1-2 plus the school Five on the school pages are about one session of work. Your Five, the
picker and the RSS feeds are a short second session. The monthly focus pages and Vision
2032 goals are a second step. Running costs are small: about 6 posts a week, each a Haiku call.

## 7. Worked example (from the real Dec 11, 2026 ARHS post)

| Kind | Item | Quote it rests on |
|---|---|---|
| achievement | Hands-on Engineering students built and load-tested balsa bridges and calculated each bridge's efficiency. | "Students design and build balsa wood bridges, gradually adding weight until each bridge fails." |
| event | Holiday Concert, Thu Dec 17, 7 PM, auditorium (snow date Dec 22). | "The annual ARHS Holiday Concert is on Thursday, December 17th at 7pm in the auditorium." |
| policy | To play that day, athletes must be in school 8-11 AM or arrive before 11 and stay until 2:30; leaving early for practice isn't allowed. | "Students may NOT arrive late or leave school early to accommodate athletic practices" |
| deadline | Winter athletic fee due: $200 per season, $900 family cap. → links to athletic fee revenue in the regional budget | "The athletic fee is $200 per season, per student-athlete" |
| survey | (District, Dec 8) Encompass parent and caregiver survey is open. | "Encompass Parent and Caregiver Survey" |
| deadline | Story Bridge storyteller applications due Jan 15, 2027; showcase Apr 2. | "apply by January 15, 2027" |

Note the first row names no student, though the post does.

**The Algonquin Five for the week of Dec 14, built from those items by the slot rules:**

1. **Do this:** Winter athletic fee is due if your student made a team: $200 per season, $900 family cap.
2. **Do this:** Story Bridge storyteller applications close Jan 15 (parents can apply).
3. **Coming up:** Holiday Concert, Thu Dec 17, 7 PM (tickets online only).
4. **Being decided:** The Regional School Committee meets Wed Dec 16 on the FY28 regional budget → `regional-school-budget` topic.
5. **Went well:** Engineering students load-tested the bridges they designed.

Left out: the Winter Ball (an event, but the concert is sooner and open to all families), the athletics attendance
rule (a policy; the Research view shows it under "Being worked on"), the week's A-G day schedule (a reminder).

## 8. Decisions for you

1. **Same app with its own section** (recommended), or a separate parent app?
2. **Which schools:** Southborough's five plus the district letter (recommended), or all ten NSboro schools from the start?
3. **Backfill:** start collecting now and let history build up, or also backfill this school year privately from your
   ParentSquare emails (needs the Gmail connector reconnected; used only for the summaries' history, never shown)?
4. **Vision 2032 as the frame** for "where the focus is"? It means a reviewed `school_goals.yaml`, like the Select Board goals.
5. **The Five as weekly slots** (recommended) rather than five ranked topics per school?
6. **"My schools" picker** with a merged Your Five on `/schools`?
7. **Busy-parent channel:** per-school RSS now; a weekly email digest later, or not at all?
8. **Northborough items** in the district letter (e.g. Melican, Peaslee): show them, or filter to schools Southborough
   kids attend (Southborough K-8 + Algonquin)?
