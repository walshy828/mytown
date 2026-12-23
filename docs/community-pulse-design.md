# What residents are saying: community pulse on topics

Proposal, 2026-12-23. ROADMAP §22. **Decided by Dan 2026-12-23: don't collect comments, the volume is too low.** An editor can bring
one in by hand if it's ever needed. Only the labeling fix in §3 was built. The rest is kept for reference, in case that changes.

**The idea.** Topic pages say what boards did and where they stand. They don't say how residents feel about it. Add that,
from three places kept apart: what residents said at public meetings, comments on MySouthborough articles, and (later, by
hand only) the town Facebook group.

**The recommendation.** Yes, do it, in this order:

1. **Start with the meetings.** Residents' comments are already summarized for 195 agenda items (the story writer reads them), but no topic page shows them together.
2. **Then MySouthborough comments**, read 7 days after the post and again at 21, shown as themes and labeled unconfirmed.
3. **Facebook: no collection.** The group is private and Meta forbids it. Leave a place for hand-entered notes.

And one fix first, whatever else happens: blog posts already reach the topic writers, and nothing tells them it is a blog (§3).

---

## 1. What the data looks like

Measured 2026-12-23 from the blog's public comment data, posts and comments since 2026-06-23.

| | |
|---|---|
| Posts | 499 |
| Posts with any comment | 60 (12%) |
| Comments | 171: 148 from 40 readers, 23 from the blog's editor |
| Posts where 3 or more people commented | 15 |
| Arrived within 3 / 7 / 14 / 30 days | 60% / 81% / 92% / 94% |
| Written by the five most active readers | 81 of 148 (55%); the most active alone wrote 32 |

What follows from that:

- **Seven days is a good first read.** It catches four of five comments. A second read at 21 days picks up most of the rest,
  plus edits and removals.
- **It is a small group of voices, not a poll.** Forty people in six months, in a town of about 10,000, and five of them wrote
  more than half. Any score, percentage or "residents oppose" line would be false. This drives most of the rules in §2.
- **It is cheap.** About 25 reader comments a month. The AI cost is close to nothing.
- **Comments gather on the topics that matter here:** tax bills, the override, the governance study, zoning, Costco.

At meetings, the discussion notes (`item_notes.notes.public`) hold public comment themes for 195 items, each with a stance,
a checked quote and a video time. 32 topics have public comment at two or more meetings.

---

## 2. Rules

1. **Never a fact.** Nothing a commenter says becomes a key number, timeline entry, risk, stance or source. The pulse is a
   separate block that the topic writers don't get as evidence.
2. **Count people, not comments.** One person writing six times is one person. Leave out the blog's editor.
3. **No scores.** No gauge, percentage, "mostly against" or trend line. Say how many people, and that it isn't a poll.
4. **A theme needs two different people.** Under that, show only "2 people commented on MySouthborough" with the link.
5. **Show both sides when both are there**, in the same size, whatever the count.
6. **No names, no verbatim comments.** Commenters are "a commenter": the blog checks identity, but we can't confirm that someone
   lives in town. We paraphrase and link. This matches how residents are treated in meeting notes.
7. **Views on the issue, not on people.** Drop anything about a named person's character, pay, job performance or conduct, even
   when a comment is mostly that. "Opposes giving the Town Administrator more authority" stays; the rest doesn't. Repeating an
   accusation with "unconfirmed" beside it still repeats it.
8. **Keep the channels apart.** Never add meeting speakers to commenters: they may be the same people.
9. **It never moves the ranking.** Not the Five, not the radar. Otherwise a few people posting often could steer the site.

### Claims: check them, don't repeat them

Comments often state things as fact. That is the most useful part, if it's handled as a question for the record:

| A commenter says | The record says |
|---|---|
| The DPW head is planning on eliminating scenic road designations | On Nov 17 the DPW superintendent asked the Select Board to support *reducing the number* of scenic roads. No vote was taken; the board agreed to review it. ([meeting 4](http://localhost:3000/meetings/4), minutes p. 6) |

So each checkable claim goes to an editor queue, never straight to the page, with what our search finds. The editor picks one:

- **The record answers it** → show the record's answer, cited, as "People asked about ...". The claim itself is not quoted.
- **The record doesn't answer it** → make it a gap ("Questions the record doesn't answer yet"), which already exists.
- **Drop it.**

That turns a rumor into either a cited answer or a question for a board.

---

## 3. Fix first: label the blog as a blog

The blog's articles are stored as documents of kind `news` and matched to topics like any town document. In
`ai/topic_passes.evidence()` each one arrives with a title and a quote but no kind or publisher, so a writer can't tell the
editor's opinion ("I think the stats make the vacancy situation sound worse than it is") from a town record. The two governance
posts are accepted evidence on `governance-study` today.

- **Built 2026-12-23.** Blog evidence carries `publisher: "mysouthborough.com (local news site, not a town record)"`
  (`textutil.news_publisher`), for the topic page writer and the MCP server's topic evidence. The writer leaves out the blogger's views. The
  validator rejects a key number, dollar figure or percent printed only in an article, and a sentence resting on articles alone unless it
  names the publication. Votes and board positions are covered by the instructions only. The story and key-number source passes never
  read blog posts (they take documents with page numbers).

Not built, both optional:

- A `news` mention alone shouldn't make a topic page due for a rewrite (`topic_mentions.material`).
- Skip the weekly calendars ("The week in government", "Events this week"). They only add thin mentions: one gave
  `cable-tv-license` evidence just for naming the cable channel.

The article's *reporting* stays valuable: context, history, links to past votes. This only makes the source plain.

---

## 4. On the topic page

A fold, **"What residents are saying"**, after "Where everyone stands": boards first, then residents.

Drafted by hand for the governance study to show the shape. The comments part comes from the start of each comment, so the real
pass will need to check it.

> **What residents are saying** · *A sample of people who spoke up, not a poll*
>
> **At public meetings** (Nov 12 and Nov 30)
> - Keep the Senior Center independent, with its own seat at the table ▸ *video*
> - Departments have different missions, and staff know them better than the study does ▸ *video*
> - Which committees were interviewed, and did the survey reach everyone? ▸ *video*
>
> **In comments on MySouthborough** · `Unconfirmed` · 5 people on 6 articles since August
> - The study cost money that would be better spent on an audit or on controlling spending
> - Reorganizing won't slow the growth in taxes
> - Residents should have been allowed to comment when the study was presented
> - *Views differ* on a stronger Town Administrator: one for, one against
>
> [Read the articles and comments on MySouthborough ↗]

- **Simple:** up to three themes per channel. **Research:** all of them, with stance, people per theme, dates and links.
- `Unconfirmed` is a new neutral status (gray, dashed, icon and word) in `STATUS`, with a `Help` note: "Opinions posted online. We
  haven't checked them and they aren't used as facts on this site."
- Only the current round counts: since the topic's current roadmap began, or 12 months. The 2025 committee debate isn't today's mood.
- No comments: no online section. Never "residents have no concerns".
- **Did the board respond?** (later) Match resident themes to what boards later discussed: "Raised Nov 12 · in the final report
  Dec 21: keeps a Council on Aging subcommittee". This may be the most useful line on the page, and it needs only the record.

Not on Home, the Five or Headlines at first.

---

## 5. How it works

**Collect** (`news-comments` source, no AI). For each `news` post linked to a topic (relevance `about`), once at 7 days and once at 21:
one request to the blog's public comment endpoint (`/wp-json/wp/v2/comments?post=<id>&per_page=100`), through `PoliteClient`. That's a
few requests a week. The post's RSS comment feed is the fallback. No login, and it stops if the blog turns the endpoint off.
`robots.txt` allows all paths today. The 21-day read replaces the first, so removed comments disappear here too.

**Store.** Comments go in their own table, **not in `documents`**, so search, the MCP server, topic matching and the AI passes can't
reach them. That is the police log rule.

| Table | Holds |
|---|---|
| `news_comments` (private) | post, comment id, a salted hash of the commenter id (to count people), editor flag, date, text. No name. Text is deleted 90 days after the last read. |
| `pulse_themes` | topic, channel (`meeting` / `news_comment` / `community_note`), theme, stance, people, first and last date, links (`mi:` refs with video time, or article URLs), `by` (agent / human) |
| `pulse_claims` | topic, neutral wording, what the record says with cites, status (open / answered / gap / dropped) |

**Read** (Haiku, `town-reader`, the usual export → validate → import). Input: one topic's public comment themes from meetings, its
comments with people as P1, P2..., names masked. Output: themes per channel and claims. The validator checks that:

- every theme lists the comments or items behind it, and the people count matches them;
- an online theme has two or more people, and none is the editor;
- no commenter or official is named, and no run of 8 or more words is copied from a comment;
- there are no dollar figures or percents in online themes, and no "residents want", "most" or "the town feels".

**Review.** Online themes wait for an editor's OK until about 20 topics have gone through cleanly. Editors can edit, hide or remove one, and
a `human` row is never overwritten. If a commenter or the blog asks us to take something down, we do.

---

## 6. Facebook: a placeholder, on purpose

[Southborough Community Share & Care](https://www.facebook.com/groups/soboparents), checked 2026-12-23: **private**, about 3,900
members, about 360 posts a month. Its page says only members can see what is posted.

| Way in | Verdict |
|---|---|
| API | Gone. Meta removed the Groups API in [April 2024](https://help.zapier.com/hc/en-us/articles/23970212345357-App-update-Facebook-Groups-app-removal) |
| Scraping, or a script in a member's signed-in browser | No. [Meta's terms](https://www.facebook.com/legal/automated_data_collection_terms) require written permission, and it risks the member's account |
| Meta Content Library | Only for [academic and nonprofit research institutions](https://developers.facebook.com/docs/content-library-and-api/get-access) |
| Pasting posts or screenshots | No. People wrote for a members-only group |

What can work, once the rest is running:

- **A note by hand** (`community_note`): a member writes a neutral line, "People are asking when the Senior Center decision will be made",
  with a topic and a month. No quotes, names, counts or screenshots. Ask the group's admins first. It is best used as a question to answer.
- **Share outward instead.** A "copy a short update" button on a topic page gives members something cited to post when a topic comes up. That may help
  the discussion more than reading it would.
- **Ask here.** A "What do you want to know about this?" box on topic pages, moderated (ROADMAP §15).

The town's own surveys, letters printed in board packets, and Town Meeting debate are better evidence of opinion than any comment
thread. They are public record and can join the meetings channel.

---

## 7. Steps

| Step | What | Size |
|---|---|---|
| 0 | Label blog evidence, validator rules, skip the weekly calendars (§3) | Small |
| 1 | "What residents are saying" from meetings: list the stored themes on the topic page, newest first, no AI | Small |
| 2 | Merge repeated meeting themes across meetings (Haiku), `pulse_themes` | Medium |
| 3 | Collect comments; read the governance study, FY28 budget and Costco; review by hand before showing anything | Medium |
| 4 | Show online themes; claims queue feeding gaps | Medium |
| 5 | "Did the board respond?"; the share button; hand notes from Facebook | Later |

**Stop after step 3 if** fewer than about five topics have a theme two people share, or if the themes only repeat what residents
already said at meetings. The meetings block stands on its own.

## 8. Questions for Dan

1. **Tell the blog's editor first?** Recommended before step 4. It is a one-person local site, the comments were written for it, and this
   site would summarize them. It also gives them a way to object. Nothing on the site forbids it, but the comment policy reserves
   all rights to the blog.
2. **Is two people per theme the right bar?** Three is safer, but would leave most topics with only a count and a link.
3. **Who approves online themes at first?** The plan assumes you.
