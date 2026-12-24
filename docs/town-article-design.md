# Town Meeting articles: a card and a page for each one

Built 2026-12-23. Builds on [town-meeting-design.md](town-meeting-design.md) (the record) and
[town-record-design.md](town-record-design.md) (the list, votes, elections).

## What a reader gets

1. **The bottom line** of every article in one sentence, on every list.
2. **Who backed it and how it came out**, side by side: Select Board, Advisory, the result, the count.
3. **The case for and against**, each point with its source. No objection on record = no "against" card. When people
   voted no or a board opposed it and the record gives no reason, the page says that.
4. **What happened at the meeting**, only when there is more than the bare result.
5. **Its history**: earlier and later tries, the ballot question, other articles on the topic.

## Pages

| Page | What it is |
|---|---|
| `/town-meeting` | One square per article by meeting, filters, then each meeting's articles: turned down / disputed first, then approved, routine folded |
| `/town-meeting/<meeting>/<num>` | One article, start to finish |
| `/town-meeting/votes` | The votes beside the boards' advice, by subject, what came back, money by source |
| `/elections` | Ballot questions, turnout, who ran |
| `/meetings/<id>` of a Town Meeting | The same article rows under "Article by article" |

The first, third and fourth share a row of tabs (`FamilyHead family="votes"`). Rows and marks are in
`web/src/components/article-story.tsx`; one article's data is `web/src/lib/town-article.ts`.

## The card (Pass U)

`worker/towndigest/tm_cards.py`, table `tm_article_cards` (migration 0067): `title`, `bottom_line`, `what`, `vote_story`,
`area_id`, `points` (side, point, quote, source), `check_note` (what the writer found odd in the record; not shown).

Evidence is the record only: the printed article, recommendations, the Advisory report, the Clerk's text of the vote,
arguments picked from the recording (`tm_debate`) and board meetings that took the article up. The check rejects a figure
the evidence doesn't print, a quote not found in its source, a debate point on the wrong side, a person's name, a house
number, and a claim about why voters decided.

Sonnet (`town-writer`) wrote the 462 articles with something to tell and Haiku (`town-reader`) the 144 light ones. A card is
due again only when its evidence changes (`input_hash`), so this runs once after each Town Meeting.
Steps: [manual-processes.md](manual-processes.md), section E.

## Rules

- Report what was argued, never why voters decided.
- Simple names no resident. Research shows names of debate speakers, never a house number.
- Counts are for the article. A count on a motion to postpone is labelled as that.

## Known gaps in the record

- 2026-03-02 art. 4: the warrant prints $6,850,000 and the motion $4.5 million.
- 2026-04-11: the Advisory report's text for art. 6 is filed under art. 7.
- "Two thirds needed" is worked out by rule on some articles and can differ from what the Moderator declared.
- Arguments from the floor exist only for meetings with an enhanced transcript.
- `SELECT tm_key, num, check_note FROM tm_article_cards WHERE check_note IS NOT NULL` lists the rest.
