import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { MoneyRow, RiskList, VoteRow } from "@/components/blocks";
import { DecisionRow } from "@/components/decision-row";
import { HomeFive } from "@/components/home-five";
import { HomeWeek, townToday } from "@/components/home-week";
import { LatestHeadlines } from "@/components/latest-headlines";
import { LearnDeck } from "@/components/learn-deck";
import { Bodies, ScoreHelp, ScoreMeter, Sparkline } from "@/components/priority";
import { Empty, fmtDate, Loading, MoreLink, Section } from "@/components/ui";
import { SiteNotice } from "@/components/site-notice";
import { UnderRadar } from "@/components/under-radar";
import { TourOffer } from "@/components/tour";
import { SimpleFoot } from "@/components/view";
import { Icon } from "@/components/visual";
import { getMoneyItems, getRecentVotes, getRisksAndOpportunities } from "@/lib/dashboard";
import { getNews, getVacancies } from "@/lib/data";
import { getRankedDecisions, getTopicScores } from "@/lib/priority";
import { MENU_PAGES } from "@/lib/site-pages";
import { TOUR_HREF } from "@/lib/tour";
import { getView, noticeClosed, tourSeen } from "@/lib/view";
import type { IconName } from "@/lib/visual";

export default function Home() {
  return (
    <Suspense fallback={<Loading />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  await connection();
  const research = (await getView()) === "research", today = townToday(), notice = !(await noticeClosed()), offer = !(await tourSeen());
  return (
    <div className="space-y-8 md:space-y-10">
      {/* First screen: the big issues, this week and what just happened. On phones they stack in that order. */}
      <div>
        <Welcome today={today} notice={notice} />
        <div className="grid items-stretch gap-4 lg:grid-cols-12">
          <HomeFive research={research} className="lg:col-span-7" />
          <div className="flex flex-col gap-4 lg:col-span-5">
            <HomeWeek today={today} />
            <LatestHeadlines research={research} today={today} className="flex-1" />
          </div>
        </div>
      </div>
      <LearnDeck today={today} />
      <UnderRadar research={research} />
      <div className="grid gap-10 lg:grid-cols-3">
        <Section title="Decisions coming up" action={<MoreLink href="/calendar">Calendar</MoreLink>} className="lg:col-span-2">
          <p className="-mt-1 mb-3 text-sm text-stone-500">{research ? "Ranked by importance: priority of the topic, money at stake and who decides." : "The decisions most worth watching, with who decides and what comes next."}</p>
          <Decisions limit={research ? 8 : 3} research={research} />
        </Section>
        <Section title="Ways to help" action={<MoreLink href="/involved">Get involved</MoreLink>}>
          <Help />
        </Section>
      </div>
      <Explore />

      {research ? (
        <>
          <Section title="Priority board" action={<MoreLink href="/topics">All topics</MoreLink>}>
            <PriorityBoard />
          </Section>
          <Section title="Recently decided">
            <Votes limit={12} />
          </Section>
          <Section title="Risks and opportunities raised in the last 60 days">
            <RisksOpps />
          </Section>
          <Section title="Money in recent meetings" action={<MoreLink href="/budget">Money</MoreLink>}>
            <Money />
          </Section>
          <Section title="Local news (headlines link to the source)">
            <News />
          </Section>
        </>
      ) : null}
      <SimpleFoot research={research} />
      {offer && <TourOffer />}
    </div>
  );
}

/** One line on what this is, the date, the disclaimer until it is closed, and (phones, where the rest is below the fold) a jump to each part. */
function Welcome({ today, notice }: { today: string; notice: boolean }) {
  return (
    <div className="mb-3 md:mb-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <h1 className="font-display text-[1.25rem] font-semibold leading-tight tracking-tight text-[var(--brand-ink)] sm:text-2xl md:text-[1.75rem]">What&apos;s going on in Southborough</h1>
        <p className="text-sm text-stone-600">
          {fmtDate(today, { weekday: "long", month: "long", day: "numeric" })}
          <span className="hidden lg:inline"> · New here? <Link href={TOUR_HREF} scroll={false} className="text-[var(--brand)] hover:underline">Take the tour</Link> · <a href="#learn" className="text-[var(--brand)] hover:underline">Get to know your town ↓</a></span>
        </p>
      </div>
      {notice && <SiteNotice />}
      <nav aria-label="On this page" className="mt-2 flex gap-2 text-sm lg:hidden">
        {[["#week", "This week", "CalendarDays"], ["#headlines", "Headlines", "Newspaper"], ["#learn", "Learn", "BookOpen"]].map(([href, label, icon]) => (
          <a key={href} href={href} className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-stone-300 bg-white px-2 text-stone-800">
            <Icon name={icon as IconName} size={15} className="text-[var(--brand)]" />{label}
          </a>
        ))}
      </nav>
    </div>
  );
}

async function Decisions({ limit, research }: { limit: number; research: boolean }) {
  // One decision per topic on the home page; the Decisions page lists them all.
  const seen = new Set<string>();
  const rows = (await getRankedDecisions(60)).filter((r) => !seen.has(r.item.topic_id) && !!seen.add(r.item.topic_id));
  if (!rows.length) return <Empty>No upcoming decisions found yet. They appear as meetings get AI summaries.</Empty>;
  return <ol className="space-y-3">{rows.slice(0, limit).map((r, i) => <DecisionRow key={i} r={r} research={research} />)}</ol>;
}

async function Help() {
  const v = await getVacancies();
  if (!v) return <Empty>The town&apos;s vacancy list hasn&apos;t been collected yet.</Empty>;
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-4 text-sm">
      <p><strong className="font-display text-3xl font-semibold text-[var(--brand)]">{v.total_open}</strong> open seats on {v.rows.length} boards and committees.</p>
      <ul className="mt-3 space-y-1">
        {v.rows.slice(0, 4).map((r) => (
          <li key={r.board_name} className="flex justify-between gap-2"><span>{r.board_name}</span><span className="text-stone-500">{r.open_seats}</span></li>
        ))}
      </ul>
    </div>
  );
}

/** The reference pages people ask for most, from the same list the menus read (lib/site-pages.ts). */
const DOORS = ["/budget", "/boards", "/who-serves", "/capital", "/meetings", "/documents", "/assets", "/town-meeting"];

function Explore() {
  return (
    <Section title="Look something up" action={<MoreLink href="/search">Search everything</MoreLink>}>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {DOORS.map((h) => MENU_PAGES.find((p) => p.href === h)).filter((p) => !!p).map((p) => (
          <li key={p.href}>
            <Link href={p.href} className="flex h-full flex-col rounded-xl border border-stone-200 bg-white p-3.5 transition-colors hover:border-[var(--brand)]">
              <Icon name={p.icon} size={22} className="text-[var(--brand)]" />
              <span className="mt-2 font-semibold leading-snug text-stone-900">{p.label}</span>
              <span className="mt-0.5 text-[13px] leading-snug text-stone-600">{p.note}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

async function PriorityBoard() {
  const rows = (await getTopicScores()).filter((t) => t.status !== "closed").slice(0, 15);
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
          <tr>
            <th className="px-3 py-2">#</th><th className="px-3 py-2">Topic</th><th className="px-3 py-2">Priority <ScoreHelp align="right" /></th>
            <th className="px-3 py-2">16 weeks</th><th className="px-3 py-2 text-right">Last 30 days</th><th className="px-3 py-2">Last discussed</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((t) => (
            <tr key={t.topic_id} className="hover:bg-stone-50">
              <td className="px-3 py-2 tabular-nums text-stone-500">{t.rank}</td>
              <td className="px-3 py-2">
                <Link href={`/topics/${t.topic_id}`} className="font-medium hover:underline">{t.title}</Link>
                <div><Bodies t={t} max={2} /></div>
              </td>
              <td className="px-3 py-2"><ScoreMeter score={t.score} heat={t.heat} /></td>
              <td className="px-3 py-2"><Sparkline weekly={t.weekly} heat={t.heat} /></td>
              <td className="px-3 py-2 text-right tabular-nums">{t.mentions_30d}</td>
              <td className="px-3 py-2 whitespace-nowrap text-stone-600">{t.last_date ? fmtDate(t.last_date, { month: "short", day: "numeric" }) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Votes({ limit }: { limit: number }) {
  const rows = await getRecentVotes();
  if (!rows.length) return <Empty>No recorded votes in summarized meetings yet.</Empty>;
  return <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white px-4">{rows.slice(0, limit).map((r, i) => <VoteRow key={i} r={r} />)}</ul>;
}

async function RisksOpps() {
  const { risks, opportunities } = await getRisksAndOpportunities();
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <div><h3 className="mb-2 font-semibold text-red-900">Risks</h3><RiskList rows={risks.slice(0, 12)} empty="No risks noted in recent summaries." /></div>
      <div><h3 className="mb-2 font-semibold text-emerald-900">Opportunities</h3><RiskList rows={opportunities.slice(0, 12)} empty="No opportunities noted in recent summaries." /></div>
    </div>
  );
}

async function Money() {
  const rows = await getMoneyItems(60);
  if (!rows.length) return <Empty>No money items in summarized meetings yet.</Empty>;
  return <ul className="grid gap-3 md:grid-cols-2">{rows.slice(0, 8).map((r, i) => <MoneyRow key={i} r={r} />)}</ul>;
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
