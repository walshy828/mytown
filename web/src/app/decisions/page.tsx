import Link from "next/link";
import { Suspense } from "react";
import { VoteRow } from "@/components/blocks";
import { DecisionRow } from "@/components/decision-row";
import { Empty, fmtDate, Loading, PageHeader, Section } from "@/components/ui";
import { BodyIcon, Icon } from "@/components/visual";
import { getMeetings } from "@/lib/data";
import { getDeadlines, getRecentVotes } from "@/lib/dashboard";
import { getRankedDecisions } from "@/lib/priority";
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
  const header = (
    <>
      <PageHeader title="Decisions"
        intro="What's being decided, who decides, and when, with the most important first. Importance weighs how high a priority the issue is, whether it's a Select Board goal, the money at stake, and which body decides." />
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
      <div className="grid gap-10 lg:grid-cols-5">
        <Section title="Decisions ahead, most important first" className="lg:col-span-3">
          <Open research={deep} />
        </Section>
        <Section title="Calendar" className="lg:col-span-2">
          <Calendar deep={deep} />
        </Section>
      </div>
      <Section title={deep ? "Votes in the last 90 days" : "Recent votes"}>
        <Votes days={deep ? 90 : 30} />
      </Section>
    </div>
  );
}

async function Open({ research }: { research: boolean }) {
  const rows = await getRankedDecisions(90);
  if (!rows.length) return <Empty>No upcoming decisions found in summarized meetings yet.</Empty>;
  return <ol className="space-y-3">{(research ? rows : rows.slice(0, 12)).map((r, i) => <DecisionRow key={i} r={r} research={research} />)}</ol>;
}

type Entry = { date: string; kind: "meeting" | "deadline"; label: string; sub?: string; href?: string; canceled?: boolean; important?: boolean };

function weekOf(date: string) {
  const d = new Date(date + "T12:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return d.toISOString().slice(0, 10);
}

async function Calendar({ deep }: { deep: boolean }) {
  const [meetings, deadlines] = await Promise.all([getMeetings(0, deep ? 60 : 42), getDeadlines()]);
  const entries: Entry[] = [
    ...meetings
      .filter((m) => deep || (m.status !== "canceled" && m.priority <= 2))
      .map((m) => ({ date: m.meeting_date, kind: "meeting" as const, label: m.board, href: `/meetings/${m.id}`,
                     canceled: m.status === "canceled", important: m.priority <= 1 })),
    ...deadlines.map((d) => ({ date: d.date!, kind: "deadline" as const, label: d.what, sub: d.body ?? undefined,
                               href: `/meetings/${d.meeting_id}`, important: true })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  if (!entries.length) return <Empty>Nothing posted yet for the coming weeks.</Empty>;

  const weeks = new Map<string, Entry[]>();
  for (const e of entries) weeks.set(weekOf(e.date), [...(weeks.get(weekOf(e.date)) ?? []), e]);
  return (
    <div className="space-y-5">
      {[...weeks.entries()].map(([wk, list]) => (
        <div key={wk}>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Week of {fmtDate(wk, { month: "short", day: "numeric" })}</h3>
          <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">
            {list.map((e, i) => (
              <li key={i} className="flex items-baseline gap-3 px-3 py-2 text-sm">
                <span className="w-20 shrink-0 text-stone-500">{fmtDate(e.date)}</span>
                <span className="flex min-w-0 items-start gap-2">
                  {/* A meeting shows its board's icon; a deadline the "needs attention" clock. */}
                  {e.kind === "deadline"
                    ? <Icon name="Clock" size={15} className="mt-[3px] text-[var(--status-attention)]" label="Deadline" />
                    : <BodyIcon name={e.label} size={15} className={`mt-[3px] ${e.canceled ? "text-stone-300" : "text-[var(--brand)]"}`} />}
                  <span className="min-w-0">
                    <Link href={e.href ?? "#"} className={`${e.canceled ? "text-stone-400 line-through" : e.important ? "font-medium" : ""} hover:underline`}>{e.label}</Link>
                    {e.sub && <span className="text-stone-500"> · {e.sub}</span>}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!deep && <p className="text-xs text-stone-500">Showing the main boards. Switch to Research (top right) for every board and canceled meetings.</p>}
    </div>
  );
}

async function Votes({ days }: { days: number }) {
  const rows = await getRecentVotes(days);
  if (!rows.length) return <Empty>No recorded votes in summarized meetings yet.</Empty>;
  return <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white px-4">{rows.map((r, i) => <VoteRow key={i} r={r} />)}</ul>;
}
