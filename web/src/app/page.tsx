import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { MeetingList, MoneyRow, RiskList, VoteRow } from "@/components/blocks";
import { DecisionRow } from "@/components/decision-row";
import { Bodies, EditorNote, HeatBadge, NewToFive, ScoreHelp, ScoreMeter, Sparkline, TrendTag } from "@/components/priority";
import { firstSentence, NextStep, shortDecider } from "@/components/topic-bits";
import { Empty, fmtDate, Loading, MoreLink, Section, usd } from "@/components/ui";
import { AreaMark, BodyChain, GoalTag, Icon } from "@/components/visual";
import { type Area, getAreas } from "@/lib/areas";
import { getMeetingHeadlines, getMeetings, getNews, getVacancies } from "@/lib/data";
import { getCounts, getFiscalMetrics, getMoneyItems, getRecentVotes, getRisksAndOpportunities } from "@/lib/dashboard";
import { getRankedDecisions, getRankHistory, getTopicScores, TOP_N, type TopicScore } from "@/lib/priority";
import { getView } from "@/lib/view";

export default function Home() {
  return (
    <Suspense fallback={<Loading />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  await connection();
  const view = await getView();
  const research = view === "research";
  return (
    <div className="space-y-8 md:space-y-10">
      <Five research={research} />

      <div className="grid gap-12 lg:grid-cols-3">
        <Section title="Decisions coming up" action={<MoreLink href="/decisions">All decisions</MoreLink>} className="lg:col-span-2">
          <p className="-mt-1 mb-3 text-sm text-stone-500">Ranked by importance: priority of the topic, Select Board goals, money at stake and who decides.</p>
          <Decisions limit={research ? 8 : 4} research={research} />
        </Section>
        <div className="space-y-10">
          <Section title="Meetings this week" action={<MoreLink href="/decisions">Calendar</MoreLink>}>
            <Upcoming />
          </Section>
          <Section title="Ways to help" action={<MoreLink href="/involved">Get involved</MoreLink>}>
            <Help />
          </Section>
        </div>
      </div>

      <StartHere />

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
          <Section title="Meetings in the last 14 days" action={<MoreLink href="/meetings">All meetings</MoreLink>}>
            <Recent />
          </Section>
          <Section title="Local news (headlines link to the source)">
            <News />
          </Section>
        </>
      ) : (
        <Section title="Recently decided" action={<MoreLink href="/decisions">More</MoreLink>}>
          <Votes limit={5} />
        </Section>
      )}
    </div>
  );
}

// ---------------- The Southborough Five ----------------

async function Five({ research }: { research: boolean }) {
  const [scores, history, areas] = await Promise.all([getTopicScores(), getRankHistory(), getAreas()]);
  const areaOf = new Map(areas.map((a) => [a.area_id, a]));
  const top = scores.filter((t) => t.status !== "closed").slice(0, TOP_N);
  if (!top.length) return <Empty>No topics yet. They appear as meetings get AI summaries.</Empty>;
  return (
    <section aria-labelledby="five" className="relative">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div>
          <h1 id="five" className="whitespace-nowrap font-display text-2xl font-semibold tracking-tight text-[var(--brand-ink)] md:text-3xl">
            The Southborough Five
            <span className="ml-1 align-middle"><ScoreHelp /></span>
          </h1>
          <p className="mt-0.5 hidden text-stone-600 sm:block">The topics the town is spending the most time and money on, and that tie to its goals.</p>
        </div>
        <span className="whitespace-nowrap"><MoreLink href="/topics"><span className="max-sm:hidden">See every topic</span><span className="sm:hidden">All topics</span></MoreLink></span>
      </div>
      <ol className="space-y-3">
        {top.map((t) => <FiveCard key={t.topic_id} t={t} research={research} area={t.area_id ? areaOf.get(t.area_id) : undefined}
          weekAgo={history.known ? history.weekAgo.get(t.topic_id) ?? null : undefined} />)}
      </ol>
    </section>
  );
}

function FiveCard({ t, research, weekAgo, area }: { t: TopicScore; research: boolean; weekAgo: number | null | undefined; area?: Area }) {
  const decider = shortDecider(t.data.who_decides);
  return (
    <li className="group relative overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm transition hover:border-stone-300 hover:shadow-md">
      <div className="grid grid-cols-[2.25rem_1fr] md:grid-cols-[3.5rem_1fr_16rem]">
        <div className="flex flex-col items-center gap-3 bg-[var(--brand)] pt-4">
          <span aria-hidden className="font-display text-xl font-semibold text-[var(--accent)] md:text-3xl">{t.rank}</span>
          {/* The topic's area, so a schools topic looks different from a water one at a glance. */}
          {area && <span className="hidden md:inline-flex"><AreaMark area={area} size={30} /></span>}
        </div>
        <div className="p-4 md:p-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <HeatBadge heat={t.heat} score={research ? t.score : undefined} />
            <TrendTag trend={t.trend} />
            {t.strategic && <GoalTag />}
            {weekAgo !== undefined && <NewToFive t={t} weekAgo={weekAgo} />}
            <EditorNote t={t} research={research} />
          </div>
          <h3 className="mt-1.5 font-display text-xl font-semibold leading-snug md:text-[1.4rem] tracking-tight text-stone-900">
            <Link href={`/topics/${t.topic_id}`} className="after:absolute after:inset-0 hover:underline">{t.title}</Link>
          </h3>
          <p className="mt-1.5 leading-snug text-stone-700"><span className="line-clamp-3 sm:line-clamp-none">{firstSentence(t.data.what_it_is ?? t.brief ?? undefined, 260)}</span></p>
          {t.data.why_it_matters && (
            <p className="mt-1.5 hidden leading-snug text-stone-700 sm:block">
              <span className="font-semibold text-stone-900">Why it matters: </span>{firstSentence(t.data.why_it_matters, 280)}
            </p>
          )}
          {research && (
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-stone-500">
              <span className="inline-flex items-center gap-2"><Sparkline weekly={t.weekly} heat={t.heat} /> 16 weeks</span>
              <span>{t.mentions} mentions · {t.meetings} meetings</span>
              {t.first_date && <span>First raised {fmtDate(t.first_date, { month: "short", day: "numeric", year: "numeric" })}</span>}
              <Bodies t={t} />
            </div>
          )}
        </div>
        <aside className="col-span-2 space-y-3 border-t border-stone-100 bg-stone-50/70 px-4 py-3 md:col-span-1 md:space-y-4 md:border-l md:border-t-0 md:p-5">
          <NextStep t={t} compact />
          {decider && (
            <div className="hidden md:block">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Who decides</p>
              <BodyChain names={decider.split(" → ")} className="mt-0.5 text-sm text-stone-800" />
            </div>
          )}
          {t.biggest_usd && (
            <div className="hidden md:block">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Biggest dollar figure</p>
              {t.biggest_src ? (
                <Link href={t.biggest_src.href} {...(t.biggest_src.external ? { target: "_blank", rel: "noreferrer" } : {})} title={`Where this comes from: ${t.biggest_src.label}`}
                  className="relative z-10 block hover:underline">
                  <span className="inline-flex items-center gap-1.5 font-display text-lg font-semibold text-stone-900"><Icon name="Banknote" size={18} className="text-stone-500" />{usd(t.biggest_usd)}</span>
                  <span className="block text-xs text-stone-500 underline decoration-dotted">Source: {t.biggest_src.label}</span>
                </Link>
              ) : <p className="inline-flex items-center gap-1.5 font-display text-lg font-semibold text-stone-900"><Icon name="Banknote" size={18} className="text-stone-500" />{usd(t.biggest_usd)}</p>}
            </div>
          )}
        </aside>
      </div>
    </li>
  );
}

// ---------------- the rest ----------------

async function Decisions({ limit, research }: { limit: number; research: boolean }) {
  // One decision per topic on the home page; the Decisions page lists them all.
  const seen = new Set<string>();
  const rows = (await getRankedDecisions(60)).filter((r) => !seen.has(r.item.topic_id) && !!seen.add(r.item.topic_id));
  if (!rows.length) return <Empty>No upcoming decisions found yet. They appear as meetings get AI summaries.</Empty>;
  return <ol className="space-y-3">{rows.slice(0, limit).map((r, i) => <DecisionRow key={i} r={r} research={research} />)}</ol>;
}

async function Upcoming() {
  const rows = (await getMeetings(0, 7)).filter((m) => m.status !== "canceled");
  if (!rows.length) return <Empty>No meetings posted for the next week.</Empty>;
  return (
    <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
      {rows.map((m) => (
        <li key={m.id} className="flex gap-3 px-4 py-2.5 text-sm">
          <span className="w-20 shrink-0 text-stone-500">{fmtDate(m.meeting_date)}</span>
          <Link href={`/meetings/${m.id}`} className={m.priority <= 1 ? "font-semibold text-stone-900 hover:underline" : "text-stone-700 hover:underline"}>{m.board}</Link>
        </li>
      ))}
    </ul>
  );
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

async function StartHere() {
  const [fiscal, c] = await Promise.all([getFiscalMetrics(), getCounts()]);
  const rate = [...fiscal.entries()].find(([k]) => k.endsWith(":residential") && k.includes("tax-rate"))?.[1]?.at(-1);
  const cards = [
    { href: "/government", kicker: "New to town government?", title: "How decisions get made",
      body: "Town Meeting, the Select Board and 38 boards and committees: who does what, and where you fit in." },
    { href: "/budget", kicker: "Your tax bill", title: rate ? `$${rate.value.toFixed(2)} per $1,000 (FY${rate.fiscal_year})` : "Where the money goes",
      body: "What the town spends, how close it is to the levy limit, and what's pushing costs up." },
    { href: "/involved", kicker: "Make a difference", title: c.open_seats ? `${c.open_seats} open seats` : "Get involved",
      body: "Volunteer for a board, speak at a meeting, or vote at Town Meeting." },
  ];
  return (
    <section aria-label="Start here" className="grid gap-4 md:grid-cols-3">
      {cards.map((x) => (
        <Link key={x.href} href={x.href}
          className="group rounded-2xl border border-[var(--brand)]/15 bg-gradient-to-br from-white to-sky-50/60 p-5 transition hover:border-[var(--brand)]/40 hover:shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">{x.kicker}</p>
          <p className="mt-1 font-display text-xl font-semibold text-[var(--brand-ink)]">{x.title}</p>
          <p className="mt-1 text-sm leading-relaxed text-stone-600">{x.body}</p>
          <p className="mt-3 text-sm font-medium text-[var(--brand)] group-hover:underline">Learn more →</p>
        </Link>
      ))}
    </section>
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
