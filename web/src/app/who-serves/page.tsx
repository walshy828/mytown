import { connection } from "next/server";
import { Suspense } from "react";
import { FamilyHead } from "@/components/family-tabs";
import { MultiSeats } from "@/components/multi-seats";
import { SeatFinder, type FinderGroup } from "@/components/seat-finder";
import { SeatLegend, seatView } from "@/components/seats";
import { Stat, StatStrip } from "@/components/stat-strip";
import { Empty, fmtDate, Loading, Section } from "@/components/ui";
import { BOARD_NAMES } from "@/lib/board-names";
import { boardPageForRoster, getBoardDates, getBoardDefsLive } from "@/lib/boards";
import { getRoster } from "@/lib/roster";
import { rosterStats } from "@/lib/roster-stats";
import { orderSeats, TERM_SOON_DAYS } from "@/lib/seats";

export const metadata = { title: "People and seats" };

const anchor = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Who holds which seat (docs/menus-and-boards-design.md §6): every board's seats with a search that narrows them,
 * then who sits on more than one board. A board's full member list is on its own page. */
export default function WhoServesPage() {
  return (
    <div>
      <FamilyHead family="boards" at="/who-serves" name="People and seats" line="Who serves on each board, and when their terms end." />
      <Suspense fallback={<Loading />}><WhoServes /></Suspense>
    </div>
  );
}

async function WhoServes() {
  await connection();
  const [r, defs, dates] = await Promise.all([getRoster(), getBoardDefsLive(), getBoardDates()]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  if (!r) return <Empty>The Town Clerk&apos;s member list hasn&apos;t been collected yet.</Empty>;
  const st = rosterStats(r.boards, today, TERM_SOON_DAYS);
  // The key boards in their set order (`key:` in the board files), then boards that met in the last 90 days, then the quiet ones; each A to Z.
  const lately = new Date(Date.parse(today) - 90 * 86_400_000).toISOString().slice(0, 10);
  const boards = r.boards.map((b) => {
    const def = defs.find((d) => d.roster_names.includes(b.name)), at = def && dates.get(def.slug);
    const rank = def?.key ?? (at?.next || (at?.last && at.last >= lately) ? 100 : 101);
    return {
      rank, elected: b.elected, adHoc: def?.charter?.kind === "ad_hoc", name: b.name, anchor: anchor(b.name), href: boardPageForRoster(b.name), slug: b.board_slug, key: !!def?.key,
      names: def ? [def.name, def.slug, ...(BOARD_NAMES[def.slug] ?? [])] : [], people: orderSeats(b.seats).map((s) => seatView(s, today)),
    };
  }).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  const pick = (f: (b: (typeof boards)[number]) => boolean) => boards.filter(f).map(({ rank: _r, elected: _e, adHoc: _a, ...b }) => b);
  const groups: FinderGroup[] = [
    { title: "Elected", note: "Chosen by voters at the town election in May.", boards: pick((b) => b.elected) },
    { title: "Appointed", note: "Named by the Select Board, the Moderator or another board.", boards: pick((b) => !b.elected && !b.adHoc) },
    { title: "Set up for one job", note: "Appointed, until the work is done.", boards: pick((b) => !b.elected && b.adHoc) },
  ].filter((g) => g.boards.length);
  const asOf = r.as_of ? fmtDate(r.as_of, { month: "long", day: "numeric", year: "numeric" }) : null;
  const stale = r.as_of ? (Date.parse(today) - Date.parse(r.as_of)) / 86_400_000 > 90 : false;
  const soon = st.endingSoon.elected + st.endingSoon.appointed;
  return (
    <div className="space-y-8">
      <StatStrip>
        <Stat icon="Users" label="People serving" value={String(st.people)} note={`${st.multi.length} on 2 or more boards`} href="#multi" />
        <Stat icon="Vote" label="Elected seats" value={String(st.electedSeats)} note="chosen by voters" href="#seats" />
        <Stat icon="Stamp" label="Appointed seats" value={String(st.appointedSeats)} note="named by a board or official" href="#seats" />
        <Stat icon="CircleDashed" label="Open seats" value={String(st.openSeats)} note="see how to apply" href="/involved" />
        <Stat icon="Clock" label="Terms ending soon" value={String(soon)} note={st.pastTerm ? `and ${st.pastTerm} already past` : "in the next six months"} href="/who-serves?show=ending#seats" />
      </StatStrip>
      <Section id="seats" title="Who is on each board">
        <SeatFinder groups={groups}><SeatLegend /></SeatFinder>
      </Section>
      <Section id="multi" title="On more than one board">
        <MultiSeats people={st.multi} today={today} />
      </Section>
      <p className="text-sm text-stone-600">
        From the Town Clerk&apos;s &ldquo;Board and Committee Members&rdquo; list{asOf && <>, as of {asOf}</>}.
        {stale && <> That list is more than three months old, so recent appointments may be missing.</>}{" "}
        A past term end means the seat is still listed as held (members often serve until a successor is appointed) or the list hasn&apos;t caught up.
        People are matched by name, so two who share a name count as one.
        To confirm a seat or apply, contact the <a className="text-[var(--brand)] hover:underline" href="mailto:townclerk@southboroughma.gov">Town Clerk</a>.
      </p>
    </div>
  );
}
