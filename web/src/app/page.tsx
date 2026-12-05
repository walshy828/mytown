import Link from "next/link";
import { Suspense } from "react";
import { DecisionCard, MeetingList, MoneyRow, RiskList, VoteRow } from "@/components/blocks";
import { ViewToggle } from "@/components/nav";
import { Card, Empty, fmtDate, Loading, MoreLink, Section, Stat } from "@/components/ui";
import { getLatestDigest, getMeetingHeadlines, getMeetings, getNews, getVacancies } from "@/lib/data";
import { getCounts, getFiscalMetrics, getMoneyItems, getOpenDecisions, getRecentVotes, getRisksAndOpportunities } from "@/lib/dashboard";
import { getView } from "@/lib/view";

export default function Home() {
  return (
    <Suspense fallback={<Loading />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const view = await getView();
  const deep = view === "deep";
  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight">What&apos;s happening in Southborough</h1>
          <p className="mt-1 text-stone-600">
            {deep
              ? "Everything we've collected: decisions, money, risks and every meeting, with links to the source."
              : "The short version: what's being decided, what it costs, and where you can help."}
          </p>
        </div>
        <ViewToggle view={view} />
      </div>

      <ThisWeek />
      <Stats />

      <div className="grid gap-10 lg:grid-cols-3">
        <Section title="Decisions ahead" action={<MoreLink href="/decisions">All decisions</MoreLink>} className="lg:col-span-2">
          <OpenDecisions limit={deep ? 10 : 4} />
        </Section>
        <Section title="Next 7 days" action={<MoreLink href="/decisions">Calendar</MoreLink>}>
          <Upcoming />
        </Section>
      </div>

      <div className="grid gap-10 lg:grid-cols-3">
        <Section title="Recently decided" className="lg:col-span-2">
          <Votes limit={deep ? 12 : 5} />
        </Section>
        <Section title="Ways to help" action={<MoreLink href="/involved">Get involved</MoreLink>}>
          <Help />
        </Section>
      </div>

      {deep && (
        <>
          <Section title="Risks and opportunities">
            <RisksOpps />
          </Section>
          <Section title="Money in recent meetings" action={<MoreLink href="/budget">Budget & taxes</MoreLink>}>
            <Money />
          </Section>
          <Section title="Meetings in the last 14 days" action={<MoreLink href="/meetings">All meetings</MoreLink>}>
            <Recent />
          </Section>
          <Section title="Local news (headlines link to the source)">
            <News />
          </Section>
        </>
      )}
    </div>
  );
}

async function ThisWeek() {
  const d = await getLatestDigest();
  if (!d) return null;
  const g = d.digest;
  return (
    <Card className="border-l-4 border-l-[var(--brand)]">
      <p className="text-sm font-medium text-stone-500">This week · {fmtDate(g.range.start)} – {fmtDate(g.range.end)}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-lg font-medium">
        {g.headlines.map((h, i) => <li key={i}>{h}</li>)}
      </ol>
      <p className="mt-3 text-stone-700">{g.basics}</p>
      <p className="mt-3 text-xs text-stone-400">
        AI-written from {g.coverage.read.length} meeting summaries
        {g.coverage.not_read.length ? `; not yet summarized: ${g.coverage.not_read.join(", ")}` : ""}.
      </p>
    </Card>
  );
}

async function Stats() {
  const [c, decisions, fiscal] = await Promise.all([getCounts(), getOpenDecisions(), getFiscalMetrics()]);
  const rate = [...fiscal.entries()].find(([k]) => k.endsWith(":residential") && k.includes("tax-rate"))?.[1];
  const lastRate = rate?.at(-1);
  const prevRate = rate && rate.length > 1 ? rate.at(-2) : undefined;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Stat label="Decisions coming up" value={decisions.length} note="from meeting summaries" href="/decisions" />
      <Stat label="Meetings, last 30 days" value={c.meetings_30d} note={`${c.summaries} summarized so far`} href="/meetings" />
      <Stat label="Open board seats" value={c.open_seats ?? "—"} note={c.boards_with_vacancies ? `on ${c.boards_with_vacancies} boards` : "list not collected"} href="/involved" />
      {lastRate ? (
        <Stat label={`Residential tax rate, FY${lastRate.fiscal_year}`} value={`$${lastRate.value.toFixed(2)}`}
          note={prevRate ? `per $1,000 · ${lastRate.value >= prevRate.value ? "up" : "down"} $${Math.abs(lastRate.value - prevRate.value).toFixed(2)} from FY${prevRate.fiscal_year}` : "per $1,000 of value"}
          href="/budget" />
      ) : (
        <Stat label="Tax rate" value="—" note="budget data not imported yet" href="/budget" />
      )}
    </div>
  );
}

async function OpenDecisions({ limit }: { limit: number }) {
  const rows = await getOpenDecisions();
  if (!rows.length)
    return <Empty>No upcoming decisions found yet. They appear as meetings get AI summaries.</Empty>;
  return <ul className="space-y-3">{rows.slice(0, limit).map((r, i) => <DecisionCard key={i} r={r} />)}</ul>;
}

async function Upcoming() {
  const rows = (await getMeetings(0, 7)).filter((m) => m.status !== "canceled");
  if (!rows.length) return <Empty>No meetings posted for the next week.</Empty>;
  return (
    <ul className="space-y-2">
      {rows.map((m) => (
        <li key={m.id} className="flex gap-3 text-sm">
          <span className="w-20 shrink-0 text-stone-500">{fmtDate(m.meeting_date)}</span>
          <Link href={`/meetings/${m.id}`} className={m.priority <= 1 ? "font-medium hover:underline" : "hover:underline"}>{m.board}</Link>
        </li>
      ))}
    </ul>
  );
}

async function Votes({ limit }: { limit: number }) {
  const rows = await getRecentVotes();
  if (!rows.length) return <Empty>No recorded votes in summarized meetings yet.</Empty>;
  return <ul className="divide-y divide-stone-200">{rows.slice(0, limit).map((r, i) => <VoteRow key={i} r={r} />)}</ul>;
}

async function Help() {
  const v = await getVacancies();
  if (!v) return <Empty>The town&apos;s vacancy list hasn&apos;t been collected yet.</Empty>;
  return (
    <div className="text-sm">
      <p><strong className="text-2xl font-semibold">{v.total_open}</strong> open seats on {v.rows.length} boards and committees.</p>
      <ul className="mt-3 space-y-1">
        {v.rows.slice(0, 5).map((r) => (
          <li key={r.board_name} className="flex justify-between gap-2"><span>{r.board_name}</span><span className="text-stone-500">{r.open_seats}</span></li>
        ))}
      </ul>
      {v.as_of && <p className="mt-2 text-xs text-stone-500">Town Clerk list as of {fmtDate(v.as_of, { month: "short", day: "numeric", year: "numeric" })}.</p>}
    </div>
  );
}

async function RisksOpps() {
  const { risks, opportunities } = await getRisksAndOpportunities();
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <div><h3 className="mb-2 font-semibold">Risks</h3><RiskList rows={risks} empty="No risks noted in recent summaries." /></div>
      <div><h3 className="mb-2 font-semibold">Opportunities</h3><RiskList rows={opportunities} empty="No opportunities noted in recent summaries." /></div>
    </div>
  );
}

async function Money() {
  const rows = await getMoneyItems(60);
  if (!rows.length) return <Empty>No money items in summarized meetings yet.</Empty>;
  return <ul className="grid gap-3 md:grid-cols-2">{rows.slice(0, 8).map((r, i) => <MoneyRow key={i} r={r} />)}</ul>;
}

async function Recent() {
  const rows = await getMeetings(-14, -1);
  const headlines = await getMeetingHeadlines(rows.map((r) => r.id));
  return <MeetingList rows={[...rows].reverse()} headlines={headlines} empty="No meetings collected in the last two weeks." />;
}

async function News() {
  const rows = await getNews();
  if (!rows.length) return <Empty>No news collected in the last two weeks.</Empty>;
  return (
    <ul className="space-y-2">
      {rows.map((n) => (
        <li key={n.id} className="flex flex-wrap items-baseline gap-x-3">
          <span className="w-24 shrink-0 text-sm text-stone-500">{n.published_at ? fmtDate(n.published_at) : ""}</span>
          <a href={n.url} className="font-medium text-[var(--brand)] hover:underline">{n.title}</a>
          <span className="text-xs text-stone-500">{n.tags.slice(0, 3).join(" · ")}</span>
        </li>
      ))}
    </ul>
  );
}
