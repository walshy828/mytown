import { Source } from "@/components/source";
import { SimpleFoot } from "@/components/view";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { MoneyRow, RiskList, VoteRow } from "@/components/blocks";
import { DecisionRow } from "@/components/decision-row";
import { Bodies, EditorNote, HeatBadge, NewToFive, ScoreHelp, ScoreMeter, Sparkline, TrendTag } from "@/components/priority";
import { firstSentence, NextStep, nextStep, shortDecider } from "@/components/topic-bits";
import { Empty, fmtDate, Loading, MoreLink, Section, usd } from "@/components/ui";
import { AreaMark, BodyChain, BodyIcon, GoalTag, Icon } from "@/components/visual";
import { DeciderSeats } from "@/components/board-seats";
import { More } from "@/components/more";
import { MiniPath, MoneyBar } from "@/components/topic-visuals";
import { nextOf, topicPath, type Step } from "@/lib/decision-path";
import { getTopic } from "@/lib/dashboard";
import { STAGE_WORD, type Headline } from "@/lib/headline-number";
import { figureHref } from "@/lib/source";
import { bodyKey, itemKey, otherTown, restatesRow } from "@/lib/calendar";
import { tidy } from "@/lib/dates";
import { type Area, getAreas } from "@/lib/areas";
import { getMeetings, getNews, getVacancies } from "@/lib/data";
import { getCounts, getDeadlines, getFiscalMetrics, getMoneyItems, getRecentVotes, getRisksAndOpportunities } from "@/lib/dashboard";
import { moneyFactor, getRankedDecisions, getRankHistory, getTopicScores, TOP_N, type TopicScore } from "@/lib/priority";
import { getView } from "@/lib/view";
import { UnderRadar } from "@/components/under-radar";
import { LatestHeadlines } from "@/components/latest-headlines";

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
      <Section title="Latest headlines" action={<MoreLink href="/headlines">All headlines</MoreLink>}>
        <LatestHeadlines research={research} />
      </Section>
      <UnderRadar research={research} />

      <div className="grid gap-12 lg:grid-cols-3">
        <Section title="Decisions coming up" action={<MoreLink href="/calendar">Calendar</MoreLink>} className="lg:col-span-2">
          <p className="-mt-1 mb-3 text-sm text-stone-500">{research ? "Ranked by importance: priority of the topic, Select Board goals, money at stake and who decides." : "The decisions most worth watching, with who decides and what comes next."}</p>
          <Decisions limit={research ? 8 : 4} research={research} />
        </Section>
        <div className="space-y-10">
          <Section title="Meetings this week" action={<MoreLink href="/calendar">Calendar</MoreLink>}>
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
          <Section title="Local news (headlines link to the source)">
            <News />
          </Section>
        </>
      ) : null}
      <SimpleFoot research={research} />
    </div>
  );
}

// ---------------- The Southborough Five ----------------

async function Five({ research }: { research: boolean }) {
  const [scores, history, areas] = await Promise.all([getTopicScores(), getRankHistory(), getAreas()]);
  const areaOf = new Map(areas.map((a) => [a.area_id, a]));
  const top = scores.filter((t) => t.status !== "closed").slice(0, TOP_N);
  if (!top.length) return <Empty>No topics yet. They appear as meetings get AI summaries.</Empty>;
  // Each card's decision path comes from the topic's own meeting items.
  const paths = new Map<string, Step[]>(await Promise.all(top.map(async (t) => {
    const d = await getTopic(t.topic_id);
    return [t.topic_id, d ? topicPath(d.topic?.data.roadmap, d.items, nextStep(t), research) : []] as [string, Step[]];
  })));
  return (
    <section aria-labelledby="five" className="relative">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <h1 id="five" className="font-display sm:whitespace-nowrap text-2xl font-semibold tracking-tight text-[var(--brand-ink)] md:text-3xl">
            The Southborough Five
            {research && <span className="ml-1 align-middle"><ScoreHelp /></span>}
          </h1>
          <p className="mt-0.5 hidden text-stone-600 sm:block">The topics the town is spending the most time and money on, and that tie to its goals.</p>
        </div>
        <span className="shrink-0 whitespace-nowrap"><MoreLink href="/topics"><span className="max-sm:hidden">See every topic</span><span className="sm:hidden">All topics</span></MoreLink></span>
      </div>
      <ol className="space-y-3">
        {top.map((t) => <FiveCard key={t.topic_id} t={t} research={research} area={t.area_id ? areaOf.get(t.area_id) : undefined} path={paths.get(t.topic_id) ?? []}
          weekAgo={history.known ? history.weekAgo.get(t.topic_id) ?? null : undefined} />)}
      </ol>
    </section>
  );
}

function FiveCard({ t, research, weekAgo, area, path }: { t: TopicScore; research: boolean; weekAgo: number | null | undefined; area?: Area; path: Step[] }) {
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
            <p className={`mt-1.5 hidden leading-snug text-stone-700 sm:block ${research ? "" : "line-clamp-1"}`}>
              <span className="font-semibold text-stone-900">Why it matters: </span>{firstSentence(t.data.why_it_matters, 280)}
            </p>
          )}
          <MiniPath steps={path} topicId={t.topic_id} className="mt-3" />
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
          <NextStep t={t} step={nextOf(path)} compact />
          {decider && (
            <div className="hidden md:block">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Who decides</p>
              <DeciderSeats names={decider.split(" → ")} className="mt-0.5 text-sm text-stone-800" />
            </div>
          )}
          {/* Only a figure about this topic and the town (headline-number.ts); without one the card shows none. */}
          {t.headline && (
            <div className="hidden md:block">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{STAGE_WORD[t.headline.stage]} figure{t.headline.as_of ? `, ${fmtDate(t.headline.as_of, { month: "short", year: "numeric" })}` : ""}</p>
              <MoneyBar usd={t.headline.value} weight={moneyFactor(t.headline.value)} href={figureHref(t.headline.source, t.headline.value, `/topics/${t.topic_id}`)} className="mt-0.5" />
              <p className="text-sm leading-snug text-stone-600">{t.headline.label}</p>
              <HeadSource k={t.headline} from={`/topics/${t.topic_id}`} />
              {t.headline_also && (
                <div className="mt-2 border-t border-stone-200 pt-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{STAGE_WORD[t.headline_also.stage]}{t.headline_also.as_of ? `, ${fmtDate(t.headline_also.as_of, { month: "short", year: "numeric" })}` : ""}</p>
                  <AlsoFigure k={t.headline_also} from={`/topics/${t.topic_id}`} />
                  <p className="text-sm leading-snug text-stone-600">{t.headline_also.label}</p>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </li>
  );
}

/** The source under the headline figure: the packet page that prints it when there is one, else the meeting item or document. */
function HeadSource({ k, from }: { k: Headline; from: string }) {
  const s = k.source;
  if (!s) return null;
  const to = s.kind === "document" && s.document_id ? { doc: s.document_id, page: s.page }
    : s.doc ? { doc: s.doc.document_id, page: s.doc.page }
    : s.meeting_id ? { meeting: s.meeting_id, item: s.item ?? 0 } : null;
  if (!to) return null;
  return <Source variant="chip" to={to} label={s.doc?.title ?? s.label} n={k.value} from={from} className="relative z-10 mt-1" />;
}

function AlsoFigure({ k, from }: { k: Headline; from: string }) {
  const href = figureHref(k.source, k.value, from);
  return href
    ? <Link href={href} title="See where this figure is printed" className="relative z-10 text-sm font-medium text-stone-800 underline decoration-stone-400 decoration-dotted underline-offset-4 hover:text-[var(--brand)]">{usd(k.value)}</Link>
    : <p className="text-sm font-medium text-stone-800">{usd(k.value)}</p>;
}

// ---------------- the rest ----------------

async function Decisions({ limit, research }: { limit: number; research: boolean }) {
  // One decision per topic on the home page; the Decisions page lists them all.
  const seen = new Set<string>();
  const rows = (await getRankedDecisions(60)).filter((r) => !seen.has(r.item.topic_id) && !!seen.add(r.item.topic_id));
  if (!rows.length) return <Empty>No upcoming decisions found yet. They appear as meetings get AI summaries.</Empty>;
  return <ol className="space-y-3">{rows.slice(0, limit).map((r, i) => <DecisionRow key={i} r={r} research={research} />)}</ol>;
}

/**
 * The next seven days: a strip of day tiles (how many meetings, which boards), then each day's main-board meetings with
 * what summaries say is expected there. Other boards fold into "N more" per day; the Decisions calendar has the rest.
 */
async function Upcoming() {
  const [rows, deadlines] = await Promise.all([getMeetings(0, 6), getDeadlines()]);
  const meetings = rows.filter((m) => m.status !== "canceled");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today + "T12:00:00"); d.setDate(d.getDate() + i);
    const iso = d.toISOString().slice(0, 10);
    return { iso, d, list: meetings.filter((m) => m.meeting_date === iso) };
  });
  if (!meetings.length) return <Empty>No meetings posted for the next week.</Empty>;
  const expected = (date: string, board: string) => {
    const seen = new Set<string>();
    return deadlines.filter((x) => x.date === date && bodyKey(x.body) === bodyKey(board) && !restatesRow(x.what, x.body)
      && !seen.has(itemKey(x.what)) && !!seen.add(itemKey(x.what))).slice(0, 2);
  };
  const row = (m: (typeof meetings)[number]) => (
    <li key={m.id} className="py-2">
      <Link href={`/meetings/${m.id}`} className={`flex items-center gap-2 hover:underline ${m.priority <= 1 ? "font-semibold text-stone-900" : "text-stone-700"}`}>
        <BodyIcon name={m.board} size={15} />{m.board}
        {otherTown(m.board) && <span className="rounded bg-stone-100 px-1.5 text-[11px] font-normal text-stone-600">Northborough</span>}
      </Link>
      {expected(m.meeting_date, m.board).map((x, i) => (
        <p key={i} className="mt-0.5 flex gap-1.5 pl-6 text-[13px] leading-snug text-stone-600">
          <Icon name="ArrowRight" size={12} className="mt-[3px] shrink-0 text-stone-400" />{tidy(x.what)}
        </p>
      ))}
    </li>
  );
  return (
    <div className="space-y-4">
      <ol className="grid grid-cols-7 gap-1" aria-label="Meetings in the next seven days">
        {days.map(({ iso, d, list }, i) => {
          const label = i === 0 ? "Today" : d.toLocaleDateString("en-US", { weekday: "short" });
          const body = (
            <>
              <span className={`text-[10px] font-semibold uppercase tracking-wide ${i === 0 ? "text-[var(--accent)]" : "text-stone-500"}`}>{label}</span>
              <span className="font-display text-lg font-semibold leading-none text-stone-900">{d.getDate()}</span>
              <span className="mt-1 flex h-3 items-center gap-0.5" aria-hidden>
                {list.slice(0, 3).map((m) => <BodyIcon key={m.id} name={m.board} size={11} />)}
                {list.length > 3 && <span className="text-[10px] leading-none text-stone-500">+{list.length - 3}</span>}
              </span>
              <span className="sr-only">{list.length} meeting{list.length === 1 ? "" : "s"}</span>
            </>
          );
          const cls = `flex flex-col items-center rounded-lg border px-1 py-1.5 ${list.length ? "border-stone-200 bg-white hover:border-[var(--brand)]" : "border-transparent bg-stone-100/60 opacity-60"}`;
          return <li key={iso}>{list.length ? <a href={`#day-${iso}`} className={cls}>{body}</a> : <span className={cls}>{body}</span>}</li>;
        })}
      </ol>
      <div className="space-y-3">
        {days.filter((d) => d.list.length).map(({ iso, d, list }) => {
          // A day with only smaller boards shows them; otherwise they fold away under the main boards.
          const major = list.filter((m) => m.priority <= 2);
          const main = major.length ? major : list, rest = major.length ? list.filter((m) => m.priority > 2) : [];
          return (
            <section key={iso} id={`day-${iso}`} className="scroll-mt-24 rounded-xl border border-stone-200 bg-white px-4 py-2">
              <h3 className="pt-1 text-xs font-semibold uppercase tracking-wide text-stone-500">
                {d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
              </h3>
              <ul className="divide-y divide-stone-100 text-sm">{main.map(row)}</ul>
              {rest.length > 0 && (
                <More count={rest.length} noun={rest.length === 1 ? "meeting" : "meetings"} className="pb-1 text-xs">
                  <ul className="divide-y divide-stone-100 text-sm">{rest.map(row)}</ul>
                </More>
              )}
            </section>
          );
        })}
      </div>
    </div>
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
