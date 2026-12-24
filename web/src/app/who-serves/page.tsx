import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { FamilyHead } from "@/components/family-tabs";
import { PeopleFinder } from "@/components/people-finder";
import { SeatGrid, SeatLegend } from "@/components/seats";
import { Stat, StatStrip } from "@/components/stat-strip";
import { Empty, fmtDate, Loading, Section } from "@/components/ui";
import { BodyIcon } from "@/components/visual";
import { boardPageForRoster, getBoardDefsLive } from "@/lib/boards";
import { getRoster, type BoardRoster } from "@/lib/roster";
import { rosterStats } from "@/lib/roster-stats";
import { TERM_SOON_DAYS } from "@/lib/seats";

export const metadata = { title: "People and seats" };

const anchor = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Who holds which seat (docs/menus-and-boards-design.md §6): find a person, then every board's seats. A board's full member list is on its own page. */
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
  const [r, defs] = await Promise.all([getRoster(), getBoardDefsLive()]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  if (!r) return <Empty>The Town Clerk&apos;s member list hasn&apos;t been collected yet.</Empty>;
  const st = rosterStats(r.boards, today, TERM_SOON_DAYS);
  const adHoc = new Set(defs.filter((d) => d.charter?.kind === "ad_hoc").flatMap((d) => d.roster_names));
  const groups: { title: string; note: string; list: BoardRoster[] }[] = [
    { title: "Elected", note: "Chosen by voters at the town election in May.", list: r.boards.filter((b) => b.elected) },
    { title: "Appointed", note: "Named by the Select Board, the Moderator or another board.", list: r.boards.filter((b) => !b.elected && !adHoc.has(b.name)) },
    { title: "Set up for one job", note: "Appointed, until the work is done.", list: r.boards.filter((b) => !b.elected && adHoc.has(b.name)) },
  ].filter((g) => g.list.length);
  const asOf = r.as_of ? fmtDate(r.as_of, { month: "long", day: "numeric", year: "numeric" }) : null;
  const stale = r.as_of ? (Date.parse(today) - Date.parse(r.as_of)) / 86_400_000 > 90 : false;
  const soon = st.endingSoon.elected + st.endingSoon.appointed;
  return (
    <div className="space-y-8">
      <StatStrip>
        <Stat icon="Users" label="People serving" value={String(st.people)} note={`${st.multi.length} on 2 or more boards`} href="#people" />
        <Stat icon="Vote" label="Elected seats" value={String(st.electedSeats)} note="chosen by voters" href="#seats" />
        <Stat icon="Stamp" label="Appointed seats" value={String(st.appointedSeats)} note="named by a board or official" href="#seats" />
        <Stat icon="CircleDashed" label="Open seats" value={String(st.openSeats)} note="see how to apply" href="/involved" />
        <Stat icon="Clock" label="Terms ending soon" value={String(soon)} note={st.pastTerm ? `and ${st.pastTerm} already past` : "in the next six months"} href="#people" />
      </StatStrip>
      <Section id="people" title="Find a person">
        <PeopleFinder today={today} soonDays={TERM_SOON_DAYS}
          people={st.all.map((p) => ({ name: p.name, posts: p.posts.map((x) => ({ board: x.board, slug: x.board_slug, href: boardPageForRoster(x.board), elected: x.elected, role: [x.role, x.title].filter(Boolean).join(", "), term_end: x.indefinite ? null : x.term_end })) }))} />
      </Section>
      <Section id="seats" title="Every board's seats">
        <p className="mb-3 text-sm text-stone-600">One circle per seat, chair first. Tap one for the name, term and email; tap a board for its page.</p>
        <SeatLegend className="mb-4" />
        <div className="space-y-6">
          {groups.map((g) => (
            <div key={g.title}>
              <h3 className="flex flex-wrap items-baseline gap-x-2 border-b border-stone-200 pb-1 text-sm font-semibold text-stone-900">{g.title}<span className="font-normal tabular-nums text-stone-500">{g.list.length}</span><span className="font-normal text-stone-500">{g.note}</span></h3>
              <ul className="grid gap-x-10 md:grid-cols-2 [&>*]:min-w-0">
                {g.list.map((b) => {
                  const href = boardPageForRoster(b.name), name = <><BodyIcon slug={b.board_slug} name={b.name} size={15} /><span className="truncate" title={b.name}>{b.name}</span></>;
                  return (
                    <li key={b.name} id={anchor(b.name)} className="grid scroll-mt-28 items-center gap-x-3 gap-y-1 border-b border-stone-100 py-2 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
                      {href ? <Link href={href} className="flex min-w-0 items-center gap-2 text-sm font-medium text-stone-800 hover:text-[var(--brand)] hover:underline">{name}</Link>
                        : <span className="flex min-w-0 items-center gap-2 text-sm text-stone-800">{name}</span>}
                      <SeatGrid seats={b.seats} today={today} max={10} />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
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
