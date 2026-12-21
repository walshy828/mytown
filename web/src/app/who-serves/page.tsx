import Link from "next/link";
import { Suspense } from "react";
import { SeatGrid, SeatLegend, seatState } from "@/components/seats";
import { Empty, fmtDate, Loading, PageHeader, Section } from "@/components/ui";
import { BodyIcon, Icon, StatusPill } from "@/components/visual";
import { boardPageForRoster } from "@/lib/boards";
import { getRoster, seatName, type BoardRoster, type Seat } from "@/lib/roster";
import { rosterStats, type Person, type RosterStats } from "@/lib/roster-stats";
import type { IconName } from "@/lib/visual";

export const metadata = { title: "Who serves" };

const longDate = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });

/** The term column: words always, amber (needs attention) only for a term ending soon or already past. */
function termLabel(s: Seat, today: string) {
  const st = seatState(s, today);
  if (st === "ex_officio") return { text: "Ex officio (no set term)", soon: false };
  if (!s.term_end) return { text: "No term listed", soon: false };
  if (st === "past") return { text: `Term ended ${longDate(s.term_end)}, still listed`, soon: true };
  return { text: `Term ends ${longDate(s.term_end)}`, soon: st === "soon" };
}

const boardAnchor = (b: BoardRoster) => b.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function BoardCard({ b, today }: { b: BoardRoster; today: string }) {
  const open = b.seats.filter((s) => s.vacant).length;
  const id = boardAnchor(b);
  return (
    <section id={id} className="scroll-mt-20 rounded-lg border border-stone-200 bg-white">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-100 px-4 py-2">
        <h3 className="flex items-center gap-2 font-medium">
          <BodyIcon slug={b.board_slug} name={b.name} />
          {(() => { const href = boardPageForRoster(b.name) ?? (b.board_slug ? `/meetings?board=${b.board_slug}` : null); return href ? <Link href={href} className="hover:underline">{b.name}</Link> : b.name; })()}
        </h3>
        {open > 0 && <StatusPill kind="open">{open} open</StatusPill>}
      </div>
      <ul className="divide-y divide-stone-100 text-sm">
        {b.seats.map((s, i) => {
          const t = termLabel(s, today);
          return (
            <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-1.5">
              <span>
                {s.vacant ? <StatusPill kind="open">Open seat</StatusPill> : seatName(s)}
                {s.role && <span className="ml-2 text-xs font-medium text-stone-500">{s.role}</span>}
                {s.title && <span className="ml-2 text-xs text-stone-500">{s.title}</span>}
              </span>
              {t.soon ? <StatusPill kind="attention">{t.text}</StatusPill> : <span className="text-xs text-stone-500">{t.text}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Stat({ icon, value, label, note }: { icon: IconName; value: React.ReactNode; label: string; note?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500"><Icon name={icon} size={14} className="text-[var(--brand)]" />{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-stone-900">{value}</div>
      {note && <div className="mt-0.5 text-xs text-stone-500">{note}</div>}
    </div>
  );
}

function SummaryStats({ st, boards }: { st: RosterStats; boards: number }) {
  const soon = st.endingSoon.elected + st.endingSoon.appointed;
  const top = st.mostPosts;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Stat icon="Users" value={st.people} label="People serving" note={`${st.filledSeats} seats filled on ${boards} boards`} />
      <Stat icon="Vote" value={st.electedSeats} label="Elected seats" note="chosen by voters" />
      <Stat icon="Stamp" value={st.appointedSeats} label="Appointed seats" note="named by the Select Board or others" />
      <Stat icon="CircleDashed" value={st.openSeats} label="Open seats"
        note={<Link href="/involved" className="text-[var(--brand)] hover:underline">See how to apply</Link>} />
      <Stat icon="Clock" value={soon} label="Terms ending in 6 months"
        note={`${st.endingSoon.elected} elected, ${st.endingSoon.appointed} appointed`} />
      <Stat icon="CircleAlert" value={st.pastTerm} label="Term ended, still listed"
        note="often serving until a successor is named" />
      <Stat icon="Medal" value={top.n} label="Most seats held by one person"
        note={top.n > 1 ? `${top.names.slice(0, 3).join(", ")}${top.names.length > 3 ? ` and ${top.names.length - 3} more` : ""}` : "no one holds more than one"} />
      <Stat icon="Users" value={st.multi.length} label="People on 2+ boards"
        note={st.people ? `${Math.round((st.multi.length / st.people) * 100)}% of everyone serving` : undefined} />
    </div>
  );
}

const anchorOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function MultiBoard({ st }: { st: RosterStats }) {
  if (!st.multi.length) return <Empty>No one is listed on more than one board.</Empty>;
  const max = st.multi[0].posts.length;
  return (
    <div>
      <p className="mb-3 text-sm text-stone-600">
        {st.multi.length} of {st.people} people hold more than one seat.{" "}
        {st.spread.map((x) => `${x.people} ${x.people === 1 ? "person has" : "people have"} ${x.seats}`).join("; ")}.
        {" "}People are matched by name, so two people who share a name would be counted as one.
      </p>
      <ul className="grid gap-2 lg:grid-cols-2">
        {st.multi.map((p: Person) => (
          <li key={p.name} className="rounded-lg border border-stone-200 bg-white px-4 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium text-stone-900">{p.name}</span>
              <span className="flex items-center gap-2 text-xs text-stone-600">
                <span className="inline-flex gap-0.5" aria-hidden>
                  {Array.from({ length: max }, (_, i) => (
                    <span key={i} className={`h-2 w-3 rounded-sm ${i < p.posts.length ? "bg-[var(--brand)]/80" : "bg-stone-200"}`} />
                  ))}
                </span>
                {p.posts.length} seats
              </span>
            </div>
            <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-700">
              {p.posts.map((x, i) => (
                <li key={i} className="inline-flex items-center gap-1.5">
                  <BodyIcon slug={x.board_slug} name={x.board} size={13} />
                  <a href={`#${anchorOf(x.board)}`} className="hover:text-[var(--brand)] hover:underline">{x.board}</a>
                  {(x.role || x.title) && <span className="text-stone-500">{[x.role, x.title].filter(Boolean).join(", ")}</span>}
                  {x.elected && <span className="text-stone-500">(elected)</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function WhoServesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <WhoServes />
    </Suspense>
  );
}

async function WhoServes() {
  const r = await getRoster();
  const today = new Date().toISOString().slice(0, 10);
  if (!r) {
    return (
      <div>
        <PageHeader title="Who serves" intro="Elected and appointed members of town boards and committees, with when each term ends." />
        <Empty>The Town Clerk&apos;s member list hasn&apos;t been collected yet.</Empty>
      </div>
    );
  }
  const elected = r.boards.filter((b) => b.elected);
  const appointed = r.boards.filter((b) => !b.elected);
  const stats = rosterStats(r.boards, today);
  const asOf = r.as_of ? fmtDate(r.as_of, { month: "long", day: "numeric", year: "numeric" }) : null;
  const stale = r.as_of ? (new Date(today).getTime() - new Date(r.as_of).getTime()) / 86_400_000 > 90 : false;
  return (
    <div className="space-y-10">
      <PageHeader title="Who serves"
        intro={<>Elected and appointed members of town boards and committees, with when each term ends. {stats.people} people hold {stats.filledSeats} seats on {r.boards.length} boards; <Link href="/involved" className="text-[var(--brand)] hover:underline">{r.total_vacant} seats are open</Link>.</>} />
      <p className="-mt-6 text-sm text-stone-600">
        From the Town Clerk&apos;s &ldquo;Board and Committee Members&rdquo; list{asOf && <>, as of {asOf}</>}.
        {stale && <> That list is more than three months old, so recent appointments may be missing.</>}{" "}
        A past term end means the seat is still listed as held (members often serve until a successor is appointed) or the list hasn&apos;t caught up.
        To confirm a seat or apply, contact the <a className="text-[var(--brand)] hover:underline" href="mailto:townclerk@southboroughma.gov">Town Clerk</a>.
      </p>
      <SummaryStats st={stats} boards={r.boards.length} />
      <Section title="Every board at a glance">
        <p className="mb-3 text-sm text-stone-600">One square per seat. Tap a square for who holds it and when the term ends; tap a board for its full list.</p>
        <SeatLegend className="mb-4" />
        <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          {[["Elected", elected], ["Appointed", appointed]].map(([label, list]) => (
            <div key={label as string}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">{label as string}</h3>
              <ul className="space-y-2">
                {(list as BoardRoster[]).map((b) => (
                  <li key={b.name} className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,16rem)_1fr]">
                    <a href={`#${boardAnchor(b)}`} className="flex min-w-0 items-center gap-2 text-sm text-stone-800 hover:text-[var(--brand)] hover:underline">
                      <BodyIcon slug={b.board_slug} name={b.name} size={15} /><span className="truncate">{b.name}</span>
                    </a>
                    <SeatGrid seats={b.seats} today={today} size={18} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Who serves on more than one board">
        <MultiBoard st={stats} />
      </Section>
      <Section title="Elected officials">
        <p className="mb-3 text-sm text-stone-600">Chosen by voters at the annual town election in May.</p>
        <div className="grid gap-4 lg:grid-cols-2">{elected.map((b) => <BoardCard key={b.name} b={b} today={today} />)}</div>
      </Section>
      <Section title="Appointed boards and committees">
        <p className="mb-3 text-sm text-stone-600">Appointed by the Select Board, the Moderator or another authority, mostly for terms ending June 30.</p>
        <div className="grid gap-4 lg:grid-cols-2">{appointed.map((b) => <BoardCard key={b.name} b={b} today={today} />)}</div>
      </Section>
    </div>
  );
}
