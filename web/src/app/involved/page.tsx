import Link from "next/link";
import { Suspense } from "react";
import { SeatGrid, SeatLegend } from "@/components/seats";
import { Card, Empty, fmtDate, Loading, PageHeader, Section } from "@/components/ui";
import { BodyIcon, BodyName, Icon, StatusPill } from "@/components/visual";
import { getVacancies } from "@/lib/data";
import { getRoster } from "@/lib/roster";
import type { IconName } from "@/lib/visual";
import { getBoards, getVolunteerMentions } from "@/lib/dashboard";

export const metadata = { title: "Get involved" };

export default function InvolvedPage() {
  return (
    <div className="space-y-10">
      <PageHeader title="Get involved"
        intro="Open seats on town boards, ways to speak up, and which boards meet when." />
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <p className="flex items-center gap-2 font-medium"><WayIcon name="MessagesSquare" />Speak at a meeting</p>
          <p className="mt-1 text-sm text-stone-600">Most boards hold public comment at the start of each meeting, in person or online.</p>
          <Link href="/learn/get-involved" className="mt-2 inline-block text-sm text-[var(--brand)] hover:underline">How it works →</Link>
        </Card>
        <Card>
          <p className="flex items-center gap-2 font-medium"><WayIcon name="Vote" />Vote at Town Meeting</p>
          <p className="mt-1 text-sm text-stone-600">Every registered voter can speak and vote on the budget and bylaws.</p>
          <Link href="/learn/town-meeting" className="mt-2 inline-block text-sm text-[var(--brand)] hover:underline">Town Meeting guide →</Link>
        </Card>
        <Card>
          <p className="flex items-center gap-2 font-medium"><WayIcon name="Users" />Join a board</p>
          <p className="mt-1 text-sm text-stone-600">Volunteer seats open up all year. Ask the Town Clerk&apos;s office how to apply.</p>
          <a href="mailto:townclerk@southboroughma.gov" className="mt-2 inline-block text-sm text-[var(--brand)] hover:underline">townclerk@southboroughma.gov</a>
        </Card>
      </div>
      <Suspense fallback={<Loading />}>
        <Vacancies />
      </Suspense>
      <Suspense fallback={<Loading />}>
        <Mentions />
      </Suspense>
      <Suspense fallback={<Loading />}>
        <Directory />
      </Suspense>
    </div>
  );
}

function WayIcon({ name }: { name: IconName }) {
  return <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--brand)]/10"><Icon name={name} size={17} className="text-[var(--brand)]" /></span>;
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();

async function Vacancies() {
  const [v, roster] = await Promise.all([getVacancies(), getRoster()]);
  const today = new Date().toISOString().slice(0, 10);
  // The Clerk's member list has every seat on the board; the vacancy list only counts the open ones.
  const seatsOf = new Map((roster?.boards ?? []).map((b) => [norm(b.name), b.seats]));
  return (
    <Section title="Open seats">
      {!v ? <Empty>The Town Clerk&apos;s vacancy list hasn&apos;t been collected yet.</Empty> : (
        <>
          <p className="mb-3 text-sm text-stone-600">
            <strong className="text-stone-900">{v.total_open} open seats</strong> on {v.rows.length} boards and committees
            {v.as_of && <> — Town Clerk list as of {fmtDate(v.as_of, { month: "long", day: "numeric", year: "numeric" })}</>}.
            Some listed seats may belong to committees that rarely meet; check with the Town Clerk.
            See <Link href="/who-serves" className="text-[var(--brand)] hover:underline">who serves now and when each term ends</Link>.
          </p>
          <SeatLegend className="mb-3" />
          <ul className="grid gap-2 sm:grid-cols-2">
            {v.rows.map((r) => {
              const seats = seatsOf.get(norm(r.board_name));
              return (
                <li key={r.board_name} className="rounded-lg border border-stone-200 bg-white px-3 py-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium"><BodyIcon name={r.board_name} />{r.board_name}</span>
                    <StatusPill kind="open">{r.open_seats} open</StatusPill>
                  </div>
                  <div className="mt-1.5">
                    {seats ? <SeatGrid seats={seats} today={today} size={18} /> : (
                      <span className="inline-flex gap-1" aria-hidden>
                        {Array.from({ length: Math.min(r.open_seats, 12) }, (_, i) =>
                          <span key={i} className="h-[18px] w-[18px] rounded-[4px] border border-dashed border-[var(--status-open)] bg-white" />)}
                      </span>
                    )}
                  </div>
                  {r.detail && <p className="mt-1 text-xs text-stone-500">{r.detail}</p>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Section>
  );
}

async function Mentions() {
  const rows = await getVolunteerMentions();
  if (!rows.length) return null;
  return (
    <Section title="Help wanted, mentioned at meetings">
      <ul className="space-y-2 text-sm">
        {rows.map((r, i) => (
          <li key={i}>{r.text} <Link href={`/meetings/${r.meeting_id}`} className="text-xs text-stone-500 hover:underline">{r.board}, {fmtDate(r.meeting_date)}</Link></li>
        ))}
      </ul>
    </Section>
  );
}

async function Directory() {
  const boards = await getBoards();
  return (
    <Section title="Boards and committees">
      <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 text-stone-500">
            <tr><th className="px-4 py-2 font-normal">Board</th><th className="px-4 py-2 font-normal">Last met</th><th className="px-4 py-2 font-normal">Next meeting</th><th className="px-4 py-2 text-right font-normal">Open seats</th></tr>
          </thead>
          <tbody>
            {boards.map((b) => (
              <tr key={b.id} className="border-b border-stone-100 last:border-0">
                <td className="px-4 py-2">
                  <BodyName slug={b.slug} name={b.name} href={`/meetings?board=${b.slug}`} className={b.priority <= 1 ? "font-medium" : ""} />
                </td>
                <td className="px-4 py-2 text-stone-600">{b.last_meeting ? fmtDate(b.last_meeting, { month: "short", day: "numeric" }) : "—"}</td>
                <td className="px-4 py-2 text-stone-600">{b.next_meeting ? fmtDate(b.next_meeting, { month: "short", day: "numeric" }) : "—"}</td>
                <td className="px-4 py-2 text-right tabular-nums">{b.open_seats ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
