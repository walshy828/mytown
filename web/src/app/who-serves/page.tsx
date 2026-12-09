import Link from "next/link";
import { Suspense } from "react";
import { Badge, Empty, fmtDate, Loading, PageHeader, Section } from "@/components/ui";
import { getRoster, seatName, type BoardRoster, type Seat } from "@/lib/roster";

export const metadata = { title: "Who serves" };

const SOON_DAYS = 183;

function termLabel(s: Seat, today: string) {
  if (s.indefinite) return { text: "Ex officio (no set term)", tone: "stone" as const };
  if (!s.term_end) return { text: "No term listed", tone: "stone" as const };
  const text = `Term ends ${fmtDate(s.term_end, { month: "short", day: "numeric", year: "numeric" })}`;
  if (s.term_end < today) return { text: `${text}: past, still listed`, tone: "amber" as const };
  const days = (new Date(s.term_end).getTime() - new Date(today).getTime()) / 86_400_000;
  return { text, tone: days <= SOON_DAYS ? ("sky" as const) : ("stone" as const) };
}

function BoardCard({ b, today }: { b: BoardRoster; today: string }) {
  const open = b.seats.filter((s) => s.vacant).length;
  const id = b.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return (
    <section id={id} className="scroll-mt-20 rounded-lg border border-stone-200 bg-white">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-100 px-4 py-2">
        <h3 className="font-medium">
          {b.board_slug ? <Link href={`/meetings?board=${b.board_slug}`} className="hover:underline">{b.name}</Link> : b.name}
        </h3>
        {open > 0 && <Badge tone="sky">{open} open</Badge>}
      </div>
      <ul className="divide-y divide-stone-100 text-sm">
        {b.seats.map((s, i) => {
          const t = termLabel(s, today);
          return (
            <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-1.5">
              <span>
                {s.vacant ? <span className="font-medium text-sky-800">Open seat</span> : seatName(s)}
                {s.role && <span className="ml-2 text-xs font-medium text-stone-500">{s.role}</span>}
                {s.title && <span className="ml-2 text-xs text-stone-500">{s.title}</span>}
              </span>
              <span className={t.tone === "amber" ? "text-xs text-amber-700" : t.tone === "sky" ? "text-xs text-sky-700" : "text-xs text-stone-500"}>{t.text}</span>
            </li>
          );
        })}
      </ul>
    </section>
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
  const asOf = r.as_of ? fmtDate(r.as_of, { month: "long", day: "numeric", year: "numeric" }) : null;
  const stale = r.as_of ? (new Date(today).getTime() - new Date(r.as_of).getTime()) / 86_400_000 > 90 : false;
  return (
    <div className="space-y-10">
      <PageHeader title="Who serves"
        intro={<>Elected and appointed members of town boards and committees, with when each term ends. {r.total_seats - r.total_vacant} people on {r.boards.length} boards; <Link href="/involved" className="text-[var(--brand)] hover:underline">{r.total_vacant} seats are open</Link>.</>} />
      <p className="-mt-6 text-sm text-stone-600">
        From the Town Clerk&apos;s &ldquo;Board and Committee Members&rdquo; list{asOf && <>, as of {asOf}</>}.
        {stale && <> That list is more than three months old, so recent appointments may be missing.</>}{" "}
        A past term end means the seat is still listed as held (members often serve until a successor is appointed) or the list hasn&apos;t caught up.
        To confirm a seat or apply, contact the <a className="text-[var(--brand)] hover:underline" href="mailto:townclerk@southboroughma.gov">Town Clerk</a>.
      </p>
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
