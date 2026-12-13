import Link from "next/link";
import { Suspense } from "react";
import { VoteRow } from "@/components/blocks";
import { DecisionRow } from "@/components/decision-row";
import { Empty, fmtDate, Loading, PageHeader, Section } from "@/components/ui";
import { Help } from "@/components/help";
import { BodyIcon, GoalTag, Icon } from "@/components/visual";
import { More } from "@/components/more";
import { AgendaGrid } from "@/components/agenda-grid";
import { bodyKey, itemKey, otherTown, restatesRow } from "@/lib/calendar";
import { tidy } from "@/lib/dates";
import { getMeetings } from "@/lib/data";
import { getDeadlines, getRecentVotes } from "@/lib/dashboard";
import { getRankedDecisions, type RankedDecision } from "@/lib/priority";
import { SearchBox } from "@/components/search-box";
import { ItemHits, Pager, WholeSiteLink } from "@/components/search-results";
import { searchItems, sectionQuery } from "@/lib/search";
import { getView } from "@/lib/view";

export const metadata = { title: "Decisions" };

export default function DecisionsPage({ searchParams }: PageProps<"/decisions">) {
  return (
    <Suspense fallback={<Loading />}>
      <Decisions searchParams={searchParams} />
    </Suspense>
  );
}

const ITEMS_PER_PAGE = 25;

async function Decisions({ searchParams }: { searchParams: PageProps<"/decisions">["searchParams"] }) {
  const [view, sp] = await Promise.all([getView(), searchParams]);
  const deep = view === "research";
  const query = sectionQuery(sp);
  const grid = sp.cal === "grid";
  const header = (
    <>
      <PageHeader title="Decisions"
        intro={<>What&apos;s being decided, who decides, and when, grouped by topic with the most important first.{" "}
          <Help label="How importance is weighed">How high a priority the topic is, whether it&apos;s a Select Board goal, the money at stake, and which body decides.</Help></>} />
      <div className="-mt-4 max-w-xl">
        <SearchBox action="/decisions" defaultValue={query} label="Search decisions and votes"
          placeholder="Search decisions and votes, past and coming up" />
      </div>
    </>
  );
  if (query) {
    const page = Math.max(0, Math.floor(Number(sp.page) || 0));
    const { hits, total } = await searchItems(query, "decisions", { limit: ITEMS_PER_PAGE, offset: page * ITEMS_PER_PAGE });
    const href = (n: number) => `/decisions?${new URLSearchParams({ q: query, ...(n ? { page: String(n) } : {}) })}`;
    return (
      <div className="space-y-6">
        {header}
        <p className="text-sm text-stone-600">
          {total} decision{total === 1 ? "" : "s"} and vote{total === 1 ? "" : "s"} mention <strong>{query}</strong>, newest first ·{" "}
          <Link href="/decisions" className="text-[var(--brand)] hover:underline">clear</Link>
        </p>
        {hits.length ? <ItemHits hits={hits} view={view} /> : <Empty>No decisions or votes in the meeting summaries mention {query}.</Empty>}
        <Pager page={page} pages={Math.ceil(total / ITEMS_PER_PAGE)} href={href} />
        <WholeSiteLink q={query} />
      </div>
    );
  }
  return (
    <div className="space-y-10">
      {header}
      {grid ? (
        <>
          <Section title="Decisions ahead, most important first"><Open research={deep} /></Section>
          <Section title="Calendar by board and week" action={<CalendarToggle grid={grid} />}><Calendar deep={deep} grid={grid} /></Section>
        </>
      ) : (
        <div className="grid gap-10 lg:grid-cols-5">
          <Section title="Decisions ahead, most important first" className="lg:col-span-3">
            <Open research={deep} />
          </Section>
          <Section title="Calendar" className="lg:col-span-2" action={<CalendarToggle grid={grid} />}>
            <Calendar deep={deep} grid={grid} />
          </Section>
        </div>
      )}
      <Section title={deep ? "Votes in the last 90 days" : "Recent votes"}>
        <Votes days={deep ? 90 : 30} />
      </Section>
    </div>
  );
}

/**
 * Upcoming decisions grouped by topic, the topic with the most important decision first. Inside a group: dated
 * decisions soonest first, then the ones with no date yet. A topic with many (the budget) shows two and opens the rest
 * in place, so one busy topic doesn't push every other one off the screen.
 */
async function Open({ research }: { research: boolean }) {
  const rows = await getRankedDecisions(90);
  if (!rows.length) return <Empty>No upcoming decisions found in summarized meetings yet.</Empty>;
  const groups = new Map<string, RankedDecision[]>();
  for (const r of rows) groups.set(r.item.topic_id || `item:${r.meeting_id}:${r.idx}`, [...(groups.get(r.item.topic_id || `item:${r.meeting_id}:${r.idx}`) ?? []), r]);
  const byDate = (a: RankedDecision, b: RankedDecision) =>
    (a.item.decision.decide_by ?? "9999").localeCompare(b.item.decision.decide_by ?? "9999") || b.importance - a.importance;
  const list = [...groups.values()].map((g) => g.sort(byDate));
  const shown = research ? list : list.slice(0, 8);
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
        <More count={list.length - shown.length} noun="topics with decisions ahead">
          <ol className="space-y-3">{list.slice(shown.length).map(card)}</ol>
        </More>
      )}
    </>
  );
}

/** One row per body per day: its meeting (if any) and everything summaries say happens there that day. */
type Day = { date: string; body: string | null; meeting?: { href: string; canceled: boolean; important: boolean; minor: boolean };
  items: { what: string; href: string }[] };

function weekOf(date: string) {
  const d = new Date(date + "T12:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return d.toISOString().slice(0, 10);
}

function CalendarToggle({ grid }: { grid: boolean }) {
  const cls = (on: boolean) => `inline-flex items-center gap-1 rounded-md px-2 py-0.5 ${on ? "bg-[var(--brand)] text-white" : "text-[var(--brand)] hover:underline"}`;
  return (
    <span className="inline-flex items-center gap-1 text-xs" role="group" aria-label="Calendar layout">
      <Link href="/decisions" className={cls(!grid)} aria-pressed={!grid}><Icon name="ListChecks" size={13} />List</Link>
      <Link href="/decisions?cal=grid" className={cls(grid)} aria-pressed={grid}><Icon name="CalendarDays" size={13} />By board</Link>
    </span>
  );
}

async function Calendar({ deep, grid }: { deep: boolean; grid: boolean }) {
  const [meetings, deadlines] = await Promise.all([getMeetings(0, deep ? 60 : 42), getDeadlines()]);
  const days = new Map<string, Day>();
  const day = (date: string, body: string | null) => {
    const k = `${date}|${bodyKey(body) || "?"}`;
    if (!days.has(k)) days.set(k, { date, body, items: [] });
    return days.get(k)!;
  };
  // Every board's meetings; the smaller boards and canceled meetings fold into "Show N more" per week (Simple view).
  for (const m of meetings)
    day(m.meeting_date, m.board).meeting = { href: `/meetings/${m.id}`, canceled: m.status === "canceled", important: m.priority <= 1,
                                             minor: m.status === "canceled" || m.priority > 2 };
  for (const d of deadlines) {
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
  const weeks = new Map<string, Day[]>();
  for (const e of entries) weeks.set(weekOf(e.date), [...(weeks.get(weekOf(e.date)) ?? []), e]);
  const item = (x: Day["items"][number], i: number) => (
    <li key={i} className="flex gap-1.5"><Icon name="Clock" size={13} className="mt-[3px] text-[var(--status-attention)]" />
      <Link href={x.href} className="hover:underline">{tidy(x.what)}</Link></li>
  );
  // A row folds away only when it is just a minor meeting: anything with items stays in view.
  const isMinor = (e: Day) => !!e.meeting?.minor && !e.items.length;
  const entry = (e: Day, i: number) => (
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
            {e.items.length > 0 && (
              <>
                <ul className="mt-1 space-y-0.5 pl-6 text-[13px] text-stone-600">{e.items.slice(0, 2).map(item)}</ul>
                {e.items.length > 2 && (
                  <More count={e.items.length - 2} noun={e.items.length - 2 === 1 ? "item" : "items"} className="pl-6 !mt-0.5 text-xs">
                    <ul className="space-y-0.5 text-[13px] text-stone-600">{e.items.slice(2).map(item)}</ul>
                  </More>
                )}
              </>
            )}
          </span>
        </li>
  );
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
