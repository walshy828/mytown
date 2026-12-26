# Topic pictures

Built 2026-12-26, first used on the Costco topic. A picture shows what a topic is about: what is proposed, what is there now, how it is laid out.

## Which pictures

- Renderings, photos, site plans and maps from the town's own documents, or an editor's own file. Never stock or made by AI.
- Each has a kind (shown on the picture: a rendering says "Drawing, not a photo"), a caption, a description for people who can't see it, and a credit.
- The caption says only what the picture shows. A number of three or more digits in it must be printed in the document it came from.
- One picture per topic can be the main one. With none chosen, the page has no picture at the top.

## Review

1. **Find.** `python -m towndigest.topic_pictures --town X --find --topic ID [--doc N ...] [--fetch] --export DIR` draws the pages that look like pictures
   (rules, no AI) and writes `pictures-in.json`. `--fetch` downloads PDFs we don't keep, at the town site's pace.
2. **Describe.** Keep the 3-6 that say something different; fill in crop, kind, caption, alt and credit. `--validate FILE`, then `--import FILE`.
3. **Decide.** They wait at Admin → Topic pictures (counted on Overview). An editor changes any words, then approves or declines.
   Until then the image address answers only signed-in editors. A declined one is never proposed again.
4. **Add your own** on the same page (or "Add a picture" on a topic with `?edit=1`): a file, or a link to a document page with its edges trimmed.
   It is on the site at once. "Take down" is there for anything already shown.

**Rights.** A drawing the town posts is a public record, but it still belongs to its maker. The review page says so when the document prints "all rights
reserved" (Costco's do). Credit is always shown. Whether to use one is the editor's call.

## Where they show

| Place | What |
|---|---|
| Topic page, beside the title (above the steps on a phone) | the main picture, caption, credit, link to the page it came from |
| Topic page, "Pictures and plans" (`#pictures`) | the rest |
| `/topics` cards, `/development` rows (wide screens) | a small main picture |

Not a page background: text over a photo is hard to read, and a full-width applicant's rendering would read as an endorsement.

## Pieces

`topic_pictures` (migration 0073; the bytes are in `uploads`), `worker/towndigest/topic_pictures.py`, worker actions `picture_add` / `picture_decide`,
`web/src/lib/pictures.ts`, `components/topic-picture.tsx`, `app/admin/topics/pictures`. A topic merge moves its pictures.

## Next, if wanted

Run the finder on the other development projects; a before / after pair; reorder pictures; the main picture as the page's share image.
