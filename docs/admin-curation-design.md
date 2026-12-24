# Admin curation: remove, hide, add (and sign-in)

Status: build steps 1–4 done 2026-12-11 (§10, §11); step 5 done (slides and placement §12, charts §13, image uploads §14); step 6 done (source corrections §15); step 7 done (assistant tools §16). All seven steps are built.

The site is written by AI passes that re-run: meeting summaries, document cards, topic matching, and topic pages
(dossiers). An editor needs to fix what those passes get wrong and add what they can't make, and have both survive the
next run.

## 1. What happens today (and why edits would not stick)

| Area | Today | What that means for an editor |
|---|---|---|
| Sign-in | None. `/admin` and the worker API are open to anyone who can reach the LAN/VPN. | Fine while private; has to change before public, and before edits carry a name. |
| Topic page text | `import_dossiers` (`worker/towndigest/ai/topic_passes.py`) **replaces** `topics.data` whole (what it is, why it matters, key numbers, risks, questions). | A hand edit to `topics.data` is lost on the next dossier. The writer sees the current page, so a removed number can also come straight back from the evidence. |
| Timeline | `topic_events`, insert-only. The writer is told to skip events already in CURRENT TIMELINE. | Delete a wrong event and the next dossier adds it again, because it is no longer in the current timeline. |
| Evidence | `topic_mentions.status` = accepted/proposed/rejected; `found_by='human'` is never overwritten. | Already the right lever for "this meeting item / passage is not about this topic". No UI to reject one accepted row. |
| Precedents to reuse | `usd_ignore` (figures set aside per topic), `hidden` topics, `brief` + `exclude_terms` (steer matching), `triage_by` / `grouping_by = 'human'`, `schools.yaml` (hand-kept, cited plan layer with a validator). | The pattern works: a human decision lives in its own column/row, and every pass reads it. This design generalises it. |

**The rule this design follows:** AI output is rebuildable; editor decisions are separate, durable records. They are
applied at three points, every run:

1. **Prompt**: the writer is told what an editor removed and what an editor added.
2. **Validator**: output that restates a removed fact fails, the same way a number not in the evidence fails today.
3. **Import / render**: a backstop filter strips removed and hidden items and puts added ones in place.

Editing the AI's text in place is never the mechanism, because the next run rewrites it.

## 2. The three verbs (plus one)

| Verb | Shown on the site | AI still uses it | Typical case |
|---|---|---|---|
| **Remove** | No | No: not given as evidence, and the writer is told not to restate it | A wrong figure, a timeline event that didn't happen, a passage matched to the wrong topic |
| **Hide** | No (here) | Yes | A true number that isn't a *key* number for this topic; a minor risk that clutters the page |
| **Add** | Yes, marked "Editor" | Yes, as top-priority evidence | Your budget summary, a chart, a correct figure, a missing timeline event |
| **Correct** (= remove + add) | The corrected version | The corrected version | "$4.2M" should be "$4.5M": keep the item, replace the value, cite where the right one is printed |

### Scope: one topic or everywhere

Each remove/correct asks **where**:

- **This topic** (default): stored against the topic. Only this page and its future dossiers are affected.
- **Everywhere this source is used**: stored against the source itself (a meeting summary item `meeting:<id>:<item>`, a
  document page `document:<id>:<page>`). Every prompt that includes that source gets the correction beside it, and the
  meeting page / document card shows it. Use it when the meeting summary itself is wrong, not just the topic page.

## 3. Data model

One table for decisions, one for added content. Both are small and never written by AI.

### `curations` (remove / hide / correct)

| Column | |
|---|---|
| `id`, `town_slug` | |
| `topic_id` | null when the scope is a source ("everywhere") |
| `target_kind` | `key_number` · `timeline` · `risk` · `question` · `opportunity` · `deadline` · `who_decides` · `mention` · `meeting_item` · `document_page` |
| `target_key` | how to find it again after the AI rewrites the page (below) |
| `action` | `remove` · `hide` · `correct` |
| `payload` | for `correct`: the new value/text and its `source` (`{doc, page}` or `{meeting, item}`) |
| `reason` | one line, shown in the curation log (and optionally on the page: "Corrected by editor: …") |
| `author`, `created_at`, `revoked_at` | undo = set `revoked_at`; nothing is deleted |

**Matching after regeneration** is the hard part, because the writer rephrases. Keys are chosen to survive that:

- Key number: the **figure** (value + unit, matched with the same whole-figure rule as `number_sources._token_is`),
  not its label. "Remove $4.2M from this topic" catches it whatever the writer calls it.
- Timeline: `(date, meeting_id)`; for document events `(date, document_id)`. Text fingerprint as a fallback.
- Risks / questions / opportunities: normalised text plus a similarity threshold; on import, near-misses go to the
  review queue ("the writer restated a removed risk in new words: keep removed?") rather than slipping through.
- Mention: its `ref` (already stable). Removing it sets `topic_mentions.status='rejected', found_by='human'`, so the
  sweep never re-proposes it. This replaces a `curations` row for evidence.

### `editor_content` (add)

| Column | |
|---|---|
| `id`, `town_slug`, `topic_id` (nullable), `also_on` | where it shows: a topic, the schools page, the money page (`page:schools`, `page:money`) |
| `section` | which part of the page: `overview`, `key_numbers`, `timeline`, `visuals`, or after a named section |
| `kind` | `note` · `key_number` · `timeline_event` · `summary` · `image` · `slides` · `chart` |
| `body` | markdown for notes/summaries (glossary `{{term}}` like schools.yaml) |
| `data` | the structured part: number + unit + as_of; event date + body; chart rows; slide page list |
| `citations` | `[{doc, page}]` / `[{meeting, item}]`; required for numbers and events, optional for analysis |
| `file_path` | for images: under `data/<town>/editor/` (served by a small route, never from the AI pipeline) |
| `feeds_ai` | bool, default true: whether the text goes into future prompts as evidence |
| `label` | `Editor summary`, `Editor's analysis` (the writing guide already requires analysis be labelled) |
| `position`, `author`, `created_at`, `updated_at`, `archived_at` | |

## 4. How the AI passes use these records

| Pass | Change |
|---|---|
| Dossier export | Two new blocks in `dossier-in-*.md`, above the evidence: **EDITOR ADDITIONS** ("treat as established; do not contradict; you may refer to them") and **EDITOR REMOVED** ("do not restate these; they are wrong or off-topic for this topic"). Hidden items are not mentioned (the AI may still use them). |
| Dossier validator | Fails a key number whose figure is a removed one; fails a timeline entry on a removed `(date, meeting)`; flags near-matches of removed risks/questions. |
| Dossier import | Writes `topics.data` as today (AI layer), then the page reads AI layer + curations + editor content at render time. Keeping them apart means a re-run can never overwrite an editor's work, and undoing a curation is instant. |
| Evidence / sweep | Removed mentions are `rejected` by `human`. Editor summaries with `feeds_ai` become evidence rows (`source='editor'`, highest weight, newest-first ordering ignores them so they always fit under the cap). |
| Meeting summaries / cards | Source-scoped corrections are attached to the item in any prompt that includes it, and shown on the meeting page. Re-summarising a meeting keeps them because they are keyed to the meeting + item, not stored in the summary JSON. Item indexes can shift on a re-summary: when one does, the correction is flagged for review rather than silently moved. |
| MCP (`get_topic`, `search`) | Returns the curated view (what readers see), with editor content marked as such. New admin tools: `curate` (remove/hide/correct), `add_editor_content`, `list_curations`. That lets you work offline in Claude Desktop ("draft a summary of the superintendent's FY28 deck and add it to the schools budget topic"), review the draft, then save. |
| Ranking | Removed figures feed `usd_ignore` automatically (one place for "this figure doesn't count"). Editor content doesn't change the score unless you want it to (it could count as one high-weight mention; recommend not, so editing a page doesn't push it into the Five). |

## 5. Adding visuals and your own summaries

The superintendent's 20+ slide deck is the model case. It is probably already a stored document with page text and a
card. Four ways to put it on a topic, cheapest first. They combine.

| Option | What you do | What readers get | Cost to build | Fits the visual language? |
|---|---|---|---|---|
| **A. Editor summary** | Write (or have Claude draft from the document via MCP, then edit) a markdown summary with `{doc, page}` citations and glossary terms. | A labelled "Editor summary" block with source links that open the in-site reader at the right page. Also becomes AI evidence. | Small: reuse `Rich`, the citation links and the schools.yaml validator rule (dollar figures must be printed on the cited page). | Yes |
| **B. Pick slides** | Choose pages of the stored PDF ("slides 4, 9, 12"), add a caption each. | The actual slide images (rendered once with `pdftoppm`, cached), each linking to that page in the reader. | Small: a page-image route + a picker in admin. | Yes: it's a source document, not a stock photo. |
| **C. Data chart** | Paste a few rows (CSV or a small table) and pick a chart form: bars, stacked bar, before/after. | A chart drawn by the site's own components, in the site's colours, with numbers beside the shapes, readable on phones and in dark mode. | Medium: a chart-block renderer over existing chart pieces + a row editor. | Best: matches "amounts as small shapes with the number beside them". |
| **D. Upload an image** | Upload a PNG/SVG/PDF you made offline (Keynote, Canva, Excel). | Your graphic with a caption and source line. | Small. | Partly: you own its consistency. Require a caption + source, and alt text. |

**Recommendation:** A + B first (they cover the deck case end to end and both keep everything cited), C next (makes
the site less text-heavy in a way that stays consistent), D for anything else.

Where visuals appear: each topic page gets an optional **Visuals** section (after "What it is"), and any editor block can
also be placed on `/schools` or the money page via `also_on`, so one FY28 summary shows on the schools budget topic and the
schools page without being written twice.

## 6. Sign-in options

| Option | How | Good for | Gaps |
|---|---|---|---|
| **1. Network only + shared password** | Keep LAN/VPN; add one password (env var, hashed) checked by a request guard on `/admin` and on admin server actions; signed session cookie. | Now: one editor, private site. Hours of work. | One identity; `author` is just "admin". |
| **2. Named editors, local accounts** | `editors` table (email, name, role `editor`/`admin`, password hash or magic link by ntfy/email). Same guard, session cookie carries the editor id. | A few trusted editors before going public; real `author` on every curation. | You run password resets. |
| **3. Sign in with Google (or another OAuth provider), allowlist** | OAuth login; only emails on the `editors` list get in; roles as in 2. | Public site with several editors; no passwords to keep. | Needs a public callback URL and provider setup. |

In every option:

- The worker API (`towndigest.api`) stops being reachable from outside the compose network, or requires a shared token
  the web app sends. Today anything that can reach it can start runs.
- The guard covers **server actions**, not just pages, because actions can be called directly.
- Admin browsers keep the existing "don't count my views" mark.
- MCP HTTP already has bearer tokens with `read`/`admin` scopes; editor curations through MCP record the token's name as
  `author`.

**Recommendation:** build 1 now with an `editors` table already in place (one row, you), so moving to 2 or 3 later
changes only how you prove who you are, not the curation data.

## 7. What editing looks like

- **Edit mode on the public page.** When signed in, a pencil toggle on a topic page. Each key number, timeline event,
  risk, question and evidence row gets a small menu: Remove · Hide · Correct (icon + word, per the visual language).
  Each section ends with "+ Add". The reason field is one line and required for Remove/Correct.
- **Readers see** an "Editor" tag on added items and a quiet "Corrected" mark (with the reason in a `Help` popover) on
  corrected ones. Removed and hidden items simply aren't there.
- **Admin → Topics → Curation log.** Every decision, newest first, filterable by topic / action / author, with Undo.
  Plus a "needs a look" list: corrections whose target moved after a re-summary, and near-matches of removed items the
  writer restated.
- **Admin → Topics → [topic] → Editor content.** List, reorder, edit, archive blocks; slide picker; chart row editor;
  upload.

## 8. Build order

1. **Sign-in (option 1) + `editors` table + worker API lock-down.** Prerequisite for everything else.
2. **Remove / hide for evidence and key numbers.** Evidence removal = reject the mention as `human` (UI only); key
   numbers via `curations`, rendered filtered; removed figures also go to `usd_ignore`.
3. **Prompt + validator + timeline.** EDITOR REMOVED block in dossier export, validator checks, timeline keys.
   After this, removals hold across re-runs.
4. **Add: notes, key numbers, timeline events, editor summary** (option A), with EDITOR ADDITIONS in the prompt and
   editor summaries as evidence.
5. **Visuals: slide picker (B), then chart blocks (C), then uploads (D).** `also_on` for schools/money pages.
6. **Source-scoped corrections** for meeting summaries and document cards.
7. **MCP tools** `curate`, `add_editor_content`, `list_curations`; town-refresh skill reports curations it honoured.

Steps 2–3 make "remove" trustworthy; 4–5 deliver the superintendent-deck case.

## 9. Decisions for you

1. Sign-in now: option 1 (shared password) or straight to 2/3?
2. Should corrected items say so publicly ("Corrected by editor"), or show the corrected value silently?
3. Should editor content count toward a topic's score (and so the Five)? Recommendation: no.
4. Visuals: start with slide picking + editor summary (recommended), or charts first?
5. Removing a meeting-summary fact "everywhere": allowed for any editor, or admin role only?

## 10. As built (steps 1–3, 2026-12-11)

- **Sign-in.** `db/migrations/0027_editors_curations.sql` adds `editors` and `curations`. Add people with
  `towndigest editors add --email X --name "Y"` (asks for a 12+ character password; also `passwd`, `list`, `disable`,
  `enable`). The web app verifies the scrypt hash (`web/src/lib/auth.ts`) and sets a signed `td_admin` cookie for 14 days
  (`web/src/lib/session.ts`, secret `ADMIN_SESSION_SECRET`, 32+ characters; without it nobody can sign in). Changing a
  password signs that person out everywhere. `/login` is the sign-in page (5 failed tries per email or address per 15
  minutes, then wait). `src/proxy.ts` sends `/admin/*` to `/login` without a valid cookie; the admin layout and every
  admin server action also confirm the editor in the database. The worker API already needed `WORKER_API_TOKEN` and is
  only reachable inside the compose network (`expose`, not `ports`), so it needed no change.
- **Remove / hide.** Signed-in editors see "Edit this page" on a topic (`?edit=1`). Each key number, timeline entry,
  document passage and (Research view) meeting mention gets Edit → Hide / Remove (a reason is required to remove).
  "Taken off this page" at the bottom lists every decision with who, why and Undo. Rules: `worker/towndigest/curation.py`
  (web twin: `web/src/lib/curation.ts`). Changes go through the worker API (`POST /topics` action `curate` / `uncurate`)
  with the editor's email as `author`.
- **Keys.** Key numbers by figure (`usd:1400000`), timeline by date + meeting with a word-overlap check (≥ 0.4) on the
  wording, evidence by `topic_mentions.ref`. Removing evidence sets the mention `rejected` by `human`, so re-summaries,
  card syncs and sweeps leave it alone; Undo restores its previous status. Removed or hidden dollar figures go into
  `usd_ignore` as `figure:<n>`, which `rank.py` and `priority.ts` honour.
- **AI passes.** Dossier export strips removed figures from CURRENT PAGE, leaves removed events out of CURRENT TIMELINE,
  and lists both under EDITOR REMOVED; the manifest carries them so `topics validate` fails a page that restates one.
  Import drops anything removed after the export. MCP `get_topic` leaves removed items out (hidden ones stay: they are
  true). Tests: `worker/tests/test_curation.py`.

## 11. As built (step 4, 2026-12-11): adding content

- **Table** `editor_content` (`db/migrations/0028_editor_content.sql`): kinds `summary`, `note`, `key_number`,
  `timeline_event`; `citations` `[{doc, page}]` / `[{meeting}]`; `feeds_ai`; `archived_at` (Take down, nothing deleted).
  `also_on` and images wait for step 5.
- **Checks** (`worker/towndigest/editor_content.py`, through the worker API actions `content_save` / `content_archive`):
  every cite must exist (document page, or meeting); a summary needs a cite and every `$` figure in it printed on a cited
  page; a key number's figure must be printed on a cited page or meeting summary (`cards.number_in_quote`); a timeline
  event needs a date, text and a cite. A note is the editor's own analysis: sources optional, no figure check.
  Sources are typed one per line: this site's link to a document page or meeting, or `doc 12 p 4` / `meeting 45`.
- **Page.** Edit mode adds "Add a summary or note" (new **From the editor** section after Catch me up), "Add a key
  number" and "Add a timeline event"; each editor item has Edit and Take down. Readers see an "Editor summary",
  "Editor's note" or "Added by the editor" mark and links to the cited pages. Editor key numbers come first; editor
  events sit in date order in the timeline. Additions never change the score.
- **AI.** Dossier tasks get an **EDITOR ADDITIONS** block (established; build on them; don't repeat their key numbers
  or events). Import drops writer key numbers and events that duplicate an editor's. A topic is due for a rewrite when an
  AI-fed addition is added, changed or taken down after its last page. MCP `get_topic` returns `editor_additions`.
  `feeds_ai` off keeps an item on the page only. Tests: `worker/tests/test_editor_content.py`.

## 12. As built (step 5, part 1, 2026-12-11): slides and placement

- **Slides** (`editor_content.kind = 'slides'`, migration 0029): in a topic's edit mode, "Slides and pages" → "Pick slides
  from a PDF". The editor pastes the document's link from this site (or its number) and lists pages, one per line with a
  caption (`4 Budget drivers`), at most 12. `data = {doc, pages: [{page, caption}]}`; the pages become the citations, so
  the usual check refuses a page the document doesn't have.
- **Page pictures** (`worker/towndigest/page_images.py`, table `page_images`): on save the worker finds the PDF (a copy
  kept by extraction, else `raw/pages/<hash16>/original.pdf`, else it downloads it once at the 3-second pace and keeps
  it there; Google Drive viewer links are turned into Drive's download link), refuses a file whose hash no longer matches
  the stored text (the town replaced it), and draws each picked page with `pdftoppm` at 1400 px wide (JPEG, about
  100–450 KB). The pictures live in Postgres because the web container has no data volume. Only picked pages are drawn.
  `/api/page-image/<doc>/<page>` serves stored pictures and never renders on request.
- **Display**: `web/src/components/editor-blocks.tsx` (`EditorCard`, `Slides`, `EditorMark`, `EditorText`, `CiteLinks`)
  is shared by the topic page, Schools and Money. Each slide opens that page in the site's reader.
- **Placement** (`also_on`): summaries, notes and slides have "Also show on: Schools page / Money page". Those pages show
  a "From the editor" section (`EditorPlaced`, `getEditorContentOn`) with a link back to the topic, where the item is
  edited. Items of hidden topics don't show.
- **AI**: slides appear in the EDITOR ADDITIONS block as `slides shown on the page: <title>: document N, page P
  (caption); ...`, so the writer knows the pages are on the page already.
- Tests: `worker/tests/test_slides.py`.

## 13. As built (step 5, part 2, 2026-12-11): chart blocks

- **Kind `chart`** (migration 0030). In a topic's edit mode, "Charts and slides" → "Make a chart": a title, a form, a unit
  (dollars, percents, counts) and rows pasted from a spreadsheet (tabs) or typed with commas or pipes. A first line whose
  value cells aren't numbers names the columns. `data = {form, unit, series, rows: [{label, values}]}`, 2–24 rows.
- **Forms**: `bars` (one number per row, kept in the editor's order), `compare` (two numbers per row, before in grey and
  after in the chart blue, with the percent change the site works out when both have the same sign; needs the header
  row), `line` (one number per label, in order; unlike LineChart it ignores the page's year-range toggle).
- **Check**: a chart needs a title and at least one cite, and every value must be printed on a cited page
  (`number_in_quote`, so `$1,104,200` and `1104200` both match). Totals or changes worked out by hand are refused with the
  rows named. The chart itself may show a derived percent change, labelled as worked out by the site.
- **Drawing**: `web/src/components/editor-chart.tsx`, server-rendered SVG on the chart-parts rules (chart blue, hairline
  grid, the number beside every shape, a hover title on each mark, "Show as table"). Charts take `also_on` like the rest.
- **AI**: EDITOR ADDITIONS gets `chart shown on the page: <title> (<columns>, <unit>): <label> <values>; ... [source]`.
- Tests: `worker/tests/test_charts.py`.

## 14. As built (step 5, part 3, 2026-12-11): image uploads

- **Kind `image`** (migration 0031). In a topic's edit mode, "Upload a graphic": a picture, an optional title, a caption,
  alt text (at least a sentence), and a credit line saying where it comes from; sources optional. Takes `also_on` like the
  rest. `data = {upload_id, alt, caption, credit}`.
- **Files** (`worker/towndigest/uploads.py`, table `uploads`): PNG, JPEG or WebP only, recognised by their first bytes
  (never the name or the browser's type), at most 5 MB, width and height read from the header. SVG is refused because it
  can carry scripts. Stored once per file (`UNIQUE (town_slug, sha256)`); an edit without a new file keeps the picture.
  The file travels from the server action to the worker as base64 in the JSON body (the worker's `/topics` limit is now
  8 MB). `/api/upload/<id>` serves it with its stored type, `nosniff` and `Content-Security-Policy: default-src 'none';
  sandbox`.
- **Shown as the editor's graphic**: "Graphic made by the editor" mark, caption and credit under the picture. The site
  can't check figures inside a picture, so the form steers checked numbers to a chart, and the AI is told not to quote
  figures from it (EDITOR ADDITIONS: `picture shown on the page (the editor's own graphic; ...)`).
- Uploads are not deleted when a block is taken down (a later block may reuse the same file). Tests:
  `worker/tests/test_uploads.py`.

## 15. As built (step 6, 2026-12-11): corrections to the AI's reading of a source

- **Where**: a meeting page (`/meetings/<id>?edit=1`, "Correct this summary" for editors) puts a Correct control on every
  summary item; a document page (`/documents/<id>?page=N&edit=1`) shows what the AI's card says about that page with
  "Correct the card for this page". The town's page text is the record and is never changed.
- **Correct**: the wrong words or figure exactly as shown, what it should say, the one page (or another meeting) that
  prints the right version, and why. A figure in the new text must be printed on that page; a meeting item can't cite its
  own meeting. For a meeting item the replacement applies to that item (text and, for a figure like `$2.61M`, the
  matching `amount_usd`) and to the meeting's headline and summaries; for a card, to the part's headline and summary and
  the sections whose pages include the page.
- **Deadlines** (2026-12-24, migration 0072): an entry under "What's next" can be corrected the same way (target
  `meeting_deadline`, `deadline_idx`; correct only). It feeds the calendar and Headlines too. After a re-summary the
  entry is found by its text, not its position. An item and a deadline that say the same thing are two corrections.
  "2027-01-05" → "no date" clears a date the AI guessed (an item's `decide_by`, a deadline's date), so it leaves the calendar.
- **Remove** (meeting items only): the item is wrong or not real. It stays as a stub on the meeting page ("Removed by the
  editor: why", so item numbers and links hold), leaves every list (`it->'editor_removed' IS NULL` in the web queries and
  MCP), its topic matches are rejected by `human` (restored on Undo), and the topic writer's evidence skips it.
- **How it reaches everything** (`worker/towndigest/corrections.py`, migration 0032): corrections live in
  `source_corrections`; the AI's own version is kept in `meeting_summaries.summary_ai` / `document_cards.card_ai` and
  the corrected version is written to `summary` / `card`, so every reader (pages, money, decisions, goals, search, the
  dossier evidence, number sources, MCP) sees it unchanged. `store_summary` / `store_card` clear the AI copy and call
  `reapply_*` after every AI rewrite, then the mentions are rebuilt. Key numbers sourced to the meeting get their
  sources found again (their labels quote the item title). Undo puts back the AI's version exactly.
- **After a re-summary**: a correction applies only while item N still has the same subject (title similarity, the
  fingerprint) and the wrong words are still there. Otherwise it becomes `needs_review` with a note, is not applied, and
  shows on Admin → Overview and Admin → Corrections and on the meeting or document page in edit mode, with Undo.
- Readers see "Corrected by the editor: the AI wrote X; it should say Y. Why. Printed on page N →" under the item or
  page. Tests: `worker/tests/test_corrections.py`.

## 16. As built (step 7, 2026-12-11): the assistant tools and the refresh report

- **Tools** (`worker/towndigest/mcp_server.py`, admin only: stdio, or an HTTP token with `town:admin`; `--read-only`
  drops them):
  - `list_curations(topic_id?, include_undone?)`: hides/removes, editor blocks and corrections, with links, and how
    many corrections need review.
  - `curate(topic_id, target_kind, action, ...)`: hide or remove a key number (value + unit), timeline entry (date +
    meeting_id + entry) or piece of evidence (`ref`, now returned by `get_topic`'s evidence).
  - `add_editor_content(topic_id, kind, ...)`: summary, note, key number, timeline event, chart or slides, with the
    same checks as the site (every figure printed on a cited page); `id` edits one. Pictures upload only on the site.
  - `correct_source(reason, action, meeting_id + item_index | meeting_id + deadline_index | document_id + page, wrong, right, cite)`.
  - `undo_editor_change(kind, id)`.
  Each write goes through the same functions as the admin pages, so the checks and the log are the same; the author
  is `assistant (<token name>)` or `assistant (local)`. The server instructions tell the model to ask the user and show
  what it will save first.
- **Refresh report**: `enrich status` / `enrichment_status` count live editor curations, additions, corrections and
  corrections needing review; `topics import` of dossiers returns `honoured` per topic (removals kept out, additions
  built on, restated removals and duplicate editor numbers dropped, timeline events skipped). The town-refresh skill
  puts both in its report and names every correction needing review; it never changes editor decisions itself.
- Tests: `worker/tests/test_mcp_curation.py`, and the `honoured` check in `test_curation.py`.

