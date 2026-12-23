import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { AgendaGrid } from "@/components/agenda-grid";
import { CalendarList } from "@/components/calendar-list";
import { CalendarMonth } from "@/components/calendar-month";
import { Help } from "@/components/help";
import { OpenOnHash } from "@/components/open-on-hash";
import { Stat, StatStrip } from "@/components/stat-strip";
import { Empty, fmtDate, Loading } from "@/components/ui";
import { UndatedDecisions } from "@/components/undated-decisions";
import { Icon } from "@/components/visual";
import { getAgenda, tally } from "@/lib/agenda";
import { shortBoardName } from "@/lib/board-order";
import { getRankedDecisions } from "@/lib/priority";
import { getView } from "@/lib/view";

export const metadata = { title: "Calendar" };

/**
 * What's coming up: every board's meetings, with the decisions and deadlines meeting summaries put on each day
 * (docs/headlines-and-navigation-design.md; look: docs/visual-language.md §14). Dated decisions sit on their day;
 * undated ones get their own card.
 */
export default function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  return (
    <Suspense fallback={<Loading />}>
      <CalendarView searchParams={searchParams} />
    </Suspense>
  );
}

const short = (d: string) => fmtDate(d, { month: "short", day: "numeric" });

async function CalendarView({ searchParams }: { searchParams: PageProps<"/calendar">["searchParams"] }) {
  await connection();   // "today" is read per request
  const [view, sp] = await Promise.all([getView(), searchParams]);
  const research = view === "research", grid = sp.cal === "grid";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const decisions = await getRankedDecisions(90);
  const undated = decisions.filter((r) => !r.item.decision.decide_by);
  const { entries, until } = await getAgenda(today, research ? 60 : 42, decisions);

  const total = tally(entries);
  const next = entries.find((e) => e.meeting && !e.meeting.canceled);
  const nextDecision = entries.find((e) => e.items.some((x) => x.decision)), nextDeadline = entries.find((e) => e.items.some((x) => !x.decision));
  // The days are only in the list, so from the board grid these links go back to it.
  const at = (date?: string) => (date ? `${grid ? "/calendar" : ""}#d-${date}` : "#undated");
  const name = (b: string | null) => (b ? shortBoardName(b) : "");
  const topics = new Set(undated.map((r) => r.item.topic_id || `${r.meeting_id}:${r.idx}`)).size;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Calendar</h1>
        <LayoutToggle grid={grid} />
        <p className="text-sm text-stone-600 max-sm:w-full">Through {short(until)}.{" "}
          <Help label="Where the dates come from">Meetings come from the town&apos;s posted agendas and calendar. Decisions and deadlines come from what
            was said at earlier meetings, so a date can move: open the meeting to see the source.</Help></p>
      </div>

      <StatStrip>
        <Stat icon="CalendarDays" label="Next meeting" href={at(next?.date)} value={!next ? "None yet" : next.date === today ? "Today" : fmtDate(next.date)}
          note={next ? `${name(next.body)}${next.meeting!.time ? `, ${next.meeting!.time}` : ""}` : "None posted"} />
        <Stat icon="Gavel" label="Dated decisions" href={at(nextDecision?.date)} value={total.decisions}
          note={nextDecision ? `Next: ${short(nextDecision.date)}, ${name(nextDecision.body)}` : "None set yet"} />
        <Stat icon="Clock" label="Deadlines" href={at(nextDeadline?.date)} value={total.deadlines}
          note={nextDeadline ? `Next: ${short(nextDeadline.date)}${nextDeadline.body ? `, ${name(nextDeadline.body)}` : ""}` : "None set yet"} />
        <Stat icon="Hourglass" label="No date yet" href="#undated" value={undated.length} note={`Decisions on ${topics} topic${topics === 1 ? "" : "s"}`} />
      </StatStrip>

      {grid ? (
        <>
          {entries.length ? <AgendaGrid entries={entries} showMinor={research} /> : <Empty>Nothing posted yet for the coming weeks.</Empty>}
          <UndatedDecisions rows={undated} research={research} wide />
        </>
      ) : (
        // On a phone: the month, the list, then the undated decisions. On a desktop the list runs down the left.
        <div className="grid gap-x-6 gap-y-5 lg:grid-cols-12 lg:grid-rows-[auto_1fr] [&>*]:min-w-0">
          <CalendarMonth entries={entries} today={today} until={until} className="lg:col-span-5 lg:col-start-8 lg:row-start-1" />
          <div className="lg:col-span-7 lg:col-start-1 lg:row-span-2 lg:row-start-1"><CalendarList entries={entries} today={today} research={research} /></div>
          <div className="lg:col-span-5 lg:col-start-8 lg:row-start-2"><UndatedDecisions rows={undated} research={research} /></div>
        </div>
      )}
      <p className="text-sm text-stone-600">
        <Icon name="Gavel" size={14} className="mr-1 inline text-stone-500" />Votes already taken are on{" "}
        <Link href="/headlines?votes=1" className="text-[var(--brand)] hover:underline">Headlines, votes only</Link>.
      </p>
      <OpenOnHash />
    </div>
  );
}

/** The same segmented control as the Headlines page's dates. */
function LayoutToggle({ grid }: { grid: boolean }) {
  const cls = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full px-3 py-1 max-sm:min-h-9 ${on ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`;
  return (
    <div className="inline-flex rounded-full border border-stone-300 bg-white p-0.5 text-sm" role="group" aria-label="Calendar layout">
      <Link href="/calendar" className={cls(!grid)} aria-current={!grid ? "true" : undefined}><Icon name="ListChecks" size={14} />By day</Link>
      <Link href="/calendar?cal=grid" className={cls(grid)} aria-current={grid ? "true" : undefined}><Icon name="Users" size={14} />By board</Link>
    </div>
  );
}
