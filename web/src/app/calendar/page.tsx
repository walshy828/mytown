import Link from "next/link";
import { Suspense } from "react";
import { VoteRow } from "@/components/blocks";
import { DecisionRow } from "@/components/decision-row";
import { Empty, fmtDate, Loading, PageHeader, Section } from "@/components/ui";
import { Help } from "@/components/help";
import { BodyIcon, GoalTag, Icon } from "@/components/visual";
import { More } from "@/components/more";
import { AgendaGrid, type AgendaEntry } from "@/components/agenda-grid";
import { bodyKey, itemKey, otherTown, restatesRow } from "@/lib/calendar";
import { tidy } from "@/lib/dates";
import { getMeetings } from "@/lib/data";
import { getDeadlines, getRecentVotes } from "@/lib/dashboard";
import { getRankedDecisions, type RankedDecision } from "@/lib/priority";
import { getView } from "@/lib/view";

export const metadata = { title: "Calendar" };

/**
 * What's coming up: every board's meetings week by week, with the decisions and deadlines meeting summaries put on
 * each day. Took over the calendar, the decisions ahead and the recent votes of the old Decisions page
 * (docs/headlines-and-navigation-design.md). Dated decisions sit on their day; undated ones get their own list.
 */
export default function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  return (
    <Suspense fallback={<Loading />}>
      <CalendarView searchParams={searchParams} />
    </Suspense>
  );
}

async function CalendarView({ searchParams }: { searchParams: PageProps<"/calendar">["searchParams"] }) {
  const [view, sp] = await Promise.all([getView(), searchParams]);
  const deep = view === "research";
  const grid = sp.cal === "grid";
  const decisions = await getRankedDecisions(90);
  const undated = decisions.filter((r) => !r.item.decision.decide_by);
  return (
    <div className="space-y-8">
      <PageHeader title="Calendar"
        intro={<>Every board&apos;s meetings for the coming weeks, with the decisions and deadlines due on each day.{" "}
          <Help label="Where the dates come from">Meetings come from the town&apos;s posted agendas and calendar. Decisions and deadlines come from what
            was said at earlier meetings, so a date can move: open the meeting to see the source.</Help></>} />
      {grid ? (
        <>
          <Section title="By board and week" action={<CalendarToggle grid={grid} />}>
            <Calendar deep={deep} grid={grid} decisions={decisions} />
          </Section>
          <Section title="Decisions without a date yet" id="undated"><Undated rows={undated} research={deep} /></Section>
        </>
      ) : (
        <div className="grid gap-10 lg:grid-cols-5">
          <Section title="Coming up" className="lg:col-span-3" action={<CalendarToggle grid={grid} />}>
            <Calendar deep={deep} grid={grid} decisions={decisions} />
          </Section>
          <Section title="Decisions without a date yet" id="undated" className="lg:col-span-2">
            <Undated rows={undated} research={deep} />
          </Section>
        </div>
      )}
      <Section title={deep ? "Votes in the last 90 days" : "Recent votes"} id="votes">
        <Votes days={deep ? 90 : 30} />
      </Section>
    </div>
  );
}

/**
 * Decisions with no date yet, grouped by topic, the topic with the most important decision first. A topic with many
 * (the budget) shows two and opens the rest in place, so one busy topic doesn't push every other one off the screen.
 */
function Undated({ rows, research }: { rows: RankedDecision[]; research: boolean }) {
  if (!rows.length) return <Empty>Every decision ahead has a date; see the calendar.</Empty>;
  const groups = new Map<string, RankedDecision[]>();
  for (const r of rows) {
    const k = r.item.topic_id || `item:${r.meeting_id}:${r.idx}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const list = [...groups.values()].map((g) => g.sort((a, b) => b.importance - a.importance))
    .sort((a, b) => b[0].importance - a[0].importance);
  const shown = research ? list : list.slice(0, 6);
  const card = (g: RankedDecision[], i: number) => {
    if (g.length === 1) return <DecisionRow key={i} r={g[0]} research={research} />;
    const head = g[0], first = research ? g : g.slice(0, 2);
    const strategic = g.some((r) => r.why.strategic);
    return (
      <li key={i} className="rounded-xl border border-stone-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-stone-100 pb-2">
          <Link href={`/topics/${head.item.topic_id}`} className="font-display text-lg font-semibold text-[var(--brand-ink)] hover:underline">
            {head.topic_title ?? head.item.title}
          </Link>
          <span className="text-sm text-stone-500">{g.length} decisions ahead</span>
          {strategic && <GoalTag />}
        </div>
        <ol className="divide-y divide-stone-100">{first.map((r, j) => <DecisionRow key={j} r={r} research={research} inTopic />)}</ol>
        {!research && (
          <More count={g.length - first.length} noun={g.length - first.length === 1 ? "decision" : "decisions"}>
            <ol className="divide-y divide-stone-100">{g.slice(2).map((r, j) => <DecisionRow key={j} r={r} research={research} inTopic />)}</ol>
          </More>
        )}
      </li>
    );
  };
  return (
    <>
      <ol className="space-y-3">{shown.map(card)}</ol>
      {!research && (
        <More count={list.length - shown.length} noun="more topics with decisions ahead">
          <ol className="space-y-3">{list.slice(shown.length).map(card)}</ol>
        </More>
      )}
    </>
  );
}

function weekOf(date: string) {
  const d = new Date(date + "T12:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return d.toISOString().slice(0, 10);
}

function CalendarToggle({ grid }: { grid: boolean }) {
  const cls = (on: boolean) => `inline-flex items-center gap-1 rounded-md px-2 py-0.5 ${on ? "bg-[var(--brand)] text-white" : "text-[var(--brand)] hover:underline"}`;
  return (
    <span className="inline-flex items-center gap-1 text-xs" role="group" aria-label="Calendar layout">
      <Link href="/calendar" className={cls(!grid)} aria-pressed={!grid}><Icon name="ListChecks" size={13} />List</Link>
      <Link href="/calendar?cal=grid" className={cls(grid)} aria-pressed={grid}><Icon name="CalendarDays" size={13} />By board</Link>
    </span>
  );
}

/** One row per body per day: its meeting (if any) and everything summaries say is decided or due there that day. */
async function Calendar({ deep, grid, decisions }: { deep: boolean; grid: boolean; decisions: RankedDecision[] }) {
  const [meetings, deadlines] = await Promise.all([getMeetings(0, deep ? 60 : 42), getDeadlines()]);
  const days = new Map<string, AgendaEntry>();
  const day = (date: string, body: string | null) => {
    const k = `${date}|${bodyKey(body) || "?"}`;
    if (!days.has(k)) days.set(k, { date, body, items: [] });
    return days.get(k)!;
  };
  // Every board's meetings; the smaller boards and canceled meetings fold into "Show N more" per week (Simple view).
  for (const m of meetings)
    day(m.meeting_date, m.board).meeting = { href: `/meetings/${m.id}`, canceled: m.status === "canceled", important: m.priority <= 1,
                                             minor: m.status === "canceled" || m.priority > 2 };
  // Dated decisions first, so a deadline that restates one becomes its decision rather than a second line.
  // Meetings are posted a week or two ahead; decisions and deadlines reach further, so the window is fixed.
  const until = new Date(Date.now() + (deep ? 60 : 42) * 864e5).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  for (const r of [...decisions].sort((a, b) => b.importance - a.importance)) {
    const date = r.item.decision.decide_by;
    if (!date || date > until) continue;
    // "Select Board (budget vote), then Advisory Committee and Town Meeting": the day's row is the first body named.
    const decider = (r.item.decision.decided_by_body ?? "").split(/,|;| then | \(/)[0].trim() || r.board;
    const row = day(date, decider);
    const what = r.item.title;
    if (!row.items.some((x) => itemKey(x.what) === itemKey(what)))
      row.items.push({ what, href: `/meetings/${r.meeting_id}${r.idx != null ? `?item=${r.idx}#item-${r.idx}` : ""}`, decision: true });
  }
  for (const d of deadlines) {
    if (d.date! > until) continue;
    const row = day(d.date!, d.body ?? null);
    // The same plan is often written down by several meetings in slightly different words: keep the first.
    const k = itemKey(d.what);
    if (restatesRow(d.what, d.body ?? null)) continue;
    if (!row.items.some((x) => itemKey(x.what) === k))
      row.items.push({ what: d.what, href: `/meetings/${d.meeting_id}` });
  }
  const entries = [...days.values()].sort((a, b) => a.date.localeCompare(b.date) || Number(!a.meeting) - Number(!b.meeting));
  if (!entries.length) return <Empty>Nothing posted yet for the coming weeks.</Empty>;

  if (grid) return <AgendaGrid entries={entries} showMinor={deep} />;
  const weeks = new Map<string, AgendaEntry[]>();
  for (const e of entries) weeks.set(weekOf(e.date), [...(weeks.get(weekOf(e.date)) ?? []), e]);
  const item = (x: AgendaEntry["items"][number], i: number) => (
    <li key={i} className="flex gap-1.5">
      {x.decision
        ? <Icon name="Gavel" size={13} className="mt-[3px] text-[var(--brand)]" label="Decision" />
        : <Icon name="Clock" size={13} className="mt-[3px] text-[var(--status-attention)]" label="Deadline" />}
      <Link href={x.href} className="hover:underline">
        {x.decision && <span className="mr-1 font-medium text-stone-800">Decision:</span>}{tidy(x.what)}
      </Link>
    </li>
  );
  // A row folds away only when it is just a minor meeting: anything with items stays in view.
  const isMinor = (e: AgendaEntry) => !!e.meeting?.minor && !e.items.length;
  const entry = (e: AgendaEntry, i: number) => {
    const items = [...e.items].sort((a, b) => Number(!!b.decision) - Number(!!a.decision));
    return (
        <li key={i} className="flex items-baseline gap-3 px-3 py-2 text-sm">
          <span className="w-20 shrink-0 text-stone-500">{fmtDate(e.date)}</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-start gap-2">
              {e.body || e.meeting
                ? <BodyIcon name={e.body} size={15} className={`mt-[3px] ${e.meeting?.canceled ? "text-stone-300" : "text-[var(--brand)]"}`} />
                : <Icon name="Clock" size={15} className="mt-[3px] text-[var(--status-attention)]" label="Deadline" />}
              <span className="min-w-0">
                {e.meeting
                  ? <Link href={e.meeting.href} className={`${e.meeting.canceled ? "text-stone-400 line-through" : e.meeting.important ? "font-medium" : ""} hover:underline`}>{e.body}</Link>
                  : <span className="text-stone-700">{e.body ?? "Deadline"}</span>}
                {otherTown(e.body) && <span className="ml-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-600">Northborough</span>}
                {e.meeting?.canceled && <span className="ml-1.5 text-xs text-stone-400">canceled</span>}
              </span>
            </span>
            {items.length > 0 && (
              <>
                <ul className="mt-1 space-y-0.5 pl-6 text-[13px] text-stone-600">{items.slice(0, 2).map(item)}</ul>
                {items.length > 2 && (
                  <More count={items.length - 2} noun={items.length - 2 === 1 ? "item" : "items"} className="pl-6 !mt-0.5 text-xs">
                    <ul className="space-y-0.5 text-[13px] text-stone-600">{items.slice(2).map(item)}</ul>
                  </More>
                )}
              </>
            )}
          </span>
        </li>
    );
  };
  return (
    <div className="space-y-5">
      {[...weeks.entries()].map(([wk, list]) => (
        <div key={wk}>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Week of {fmtDate(wk, { month: "short", day: "numeric" })}</h3>
          <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">
            {(deep ? list : list.filter((e) => !isMinor(e))).map(entry)}
          </ul>
          {!deep && (
            <More count={list.filter(isMinor).length} noun="" label={`Show ${list.filter(isMinor).length} more: smaller boards, canceled meetings`} className="text-xs">
              <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">{list.filter(isMinor).map(entry)}</ul>
            </More>
          )}
        </div>
      ))}
    </div>
  );
}

async function Votes({ days }: { days: number }) {
  const rows = await getRecentVotes(days);
  if (!rows.length) return <Empty>No recorded votes in summarized meetings yet.</Empty>;
  return <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white px-4">{rows.map((r, i) => <VoteRow key={i} r={r} />)}</ul>;
}
