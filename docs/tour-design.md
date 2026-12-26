# The walkthrough for new readers

Built 2026-12-26. Code: `web/src/lib/tour.ts` (the stops and their words), `web/src/components/tour.tsx` (the tour and Home's offer),
`web/src/app/api/tour/route.ts`, styles at the end of `globals.css`.

## What it does

Eleven stops on the site's own pages, about two minutes: the Southborough Five, a topic page (whichever ranks first today), Headlines, Calendar,
Boards, Schools, Money, Town Meeting, Town assets, search with Simple / Research, and the menu. Then four places to start.

It runs on the real pages, not on pictures of them: a reader sees today's news and learns where things are, and nothing goes out of date.

## How a reader gets to it

- **First visit:** a small card in the corner of Home. It blocks nothing. Taking the tour or "No thanks" sets the cookie `toured` for a year.
- **Any time:** "Take the tour" in the More menu, the phone menu, the footer, Home's date line and site search. All are links to `/?tour=1`
  (the list of stops, start anywhere). `/?tour=go` starts at the first stop. Either can be shared.

## Rules

- **Two or three sentences a stop**, and no counts or dates: the page behind has today's.
- **The reader sets the pace.** Nothing moves on by itself. Next, Back, arrow keys, Esc; "Stop 3 of 11" opens the list.
- **Ending it leaves the reader on that page.** The whole tour is one step in the browser's history, and Back during it ends it.
- **It isn't reading.** The topic page it opens is not counted as a reader (`view-beacon.tsx` checks `data-touring`), so it can't move the ranking.

## The motion

From "reticle-lock-on" (`fui-hud-moves`, github.com/Vincentwei1021/video-shotcraft), written here from its description: four corner brackets fly in, close
9 px too far, spring back and lock on; at that moment the element lights up and its name tag pops. The recipe warns that repeating the full
move looks military, so only the first stop flies in from off screen; later ones start 150 px out. Gold brackets, navy dimming. With "reduce
motion" on, the brackets are simply there.

## Adding or changing a stop

Add an entry in `lib/tour.ts` and put `data-tour="<target>"` on the element. The first visible one is used, so a phone and a desktop can mark
different buttons. `worker/tests/test_tour.py` fails when a page or a mark goes missing. If the element isn't there (no data yet), the card
shows without brackets. Check 1440x900, 1280x720, 1024x768 and 375x812.
