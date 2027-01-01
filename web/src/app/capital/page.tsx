import Link from "next/link";
import { Suspense } from "react";
import { BondPlan, citeTo, DebtOutlook, DebtTable, Fy28Pending, PriorityBadge, RequestList, SpendTrend } from "@/components/capital-outlook";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { PictureCard } from "@/components/money-pictures";
import { More } from "@/components/more";
import { OpenGaps } from "@/components/open-gaps";
import { OpenOnHash } from "@/components/open-on-hash";
import { SectionNav } from "@/components/section-nav";
import { Source } from "@/components/source";
import { Stat, StatStrip } from "@/components/stat-strip";
import { TopicSteps } from "@/components/topic-steps";
import { Empty, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { Icon, StatusPill } from "@/components/visual";
import { type CapRow, type Comeback, type Entry, STAGE_LABEL, citeHref, getCapital, type Year } from "@/lib/capital";
import { usd } from "@/lib/fmt";
import { getGaps } from "@/lib/gaps";
import { getMoneyPlan } from "@/lib/money-plan";
import { getTopicScores } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import { getView } from "@/lib/view";
import { Chapter, Panel } from "../schools/parts";
import { soonest, todayHere } from "../schools/shared";

export const metadata = { title: "Capital plan" };

const fyLabel = (fy: number) => `FY${String(fy).slice(2)}`;
const full = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** Topics about what the town buys and builds, by name. */
const CAPITAL_TOPIC = /capital|roof|hvac|vehicle|apparatus|fire-(engine|truck)|equipment|road-(bond|program|paving)|water-(tank|main)/;

/**
 * The capital ledger: what the town is asked to buy next, what it plans to borrow, and what it bought and put off year by
 * year, from warrants, Advisory reports, Town Meeting minutes and annual reports. In Research every line links to the
 * page that prints it. Design: docs/blind-spots-design.md (C); layout: docs/visual-language.md §13 and §19.
 */
export default function CapitalPage({ searchParams }: PageProps<"/capital">) {
  return (
    <div>
      <FamilyHead family="money" at="/capital" className="pb-2" name="Capital plan" line="Vehicles, equipment, buildings, roads and water work: what was asked for, bought, borrowed for and put off." />
      <Suspense fallback={<Loading />}><Ledger searchParams={searchParams} /></Suspense>
    </div>
  );
}

async function Ledger({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ years, byYear, putOff, comebacks }, sp, gaps, view, scores] = await Promise.all([getCapital(), searchParams, getGaps({ page: "capital" }), getView(), getTopicScores()]);
  if (!years.length) return <Empty>No capital items have been read from the records yet.</Empty>;
  const research = view === "research", plan = getMoneyPlan(), f = plan?.capital.fy28, d = plan?.capital.debt_outlook, b = plan?.capital.bond_plan;
  // The year whose list the capital committee has marked (P / PD): the one heading to the next Town Meeting.
  const nextFy = Math.max(0, ...[...byYear.entries()].filter(([, es]) => es.some((e) => e.priority)).map(([y]) => y));
  const next = nextFy ? byYear.get(nextFy) ?? [] : [];
  const tier = (p: "priority" | "discussion") => { const es = next.filter((e) => e.priority === p); return { n: es.length, sum: es.reduce((s, e) => s + (e.amount ?? 0), 0) }; };
  const backed = tier("priority"), talk = tier("discussion"), listPage = next.flatMap((e) => e.rows).find((r) => r.priority);
  const topics = scores.filter((t) => t.status !== "closed" && CAPITAL_TOPIC.test(t.topic_id));
  const cards = await getTopicCards(topics), deciding = soonest(topics.map((topic) => ({ topic })), cards, 3, todayHere());
  const asked = Number(Array.isArray(sp.fy) ? sp.fy[0] : sp.fy);
  const fy = years.some((y) => y.fy === asked) ? asked : (years.find((y) => y.votedItems > 0) ?? years[0]).fy;
  const peak = d ? d.total.indexOf(Math.max(...d.total)) : 0;
  const back = putOff.filter((p) => p.cameBack).length;
  const nav = [
    { id: "now", label: nextFy ? `${fyLabel(nextFy)} requests` : "At a glance" }, ...(plan ? [{ id: "borrowing", label: "Borrowing" }] : []), { id: "year", label: "Year by year" },
    ...(putOff.length ? [{ id: "put-off", label: "Put off" }] : []), ...(gaps.length ? [{ id: "questions", label: "Open questions" }] : []),
  ];

  return (
    <>
      <OpenOnHash />
      <SectionNav items={nav} />
      <div className="space-y-12 pt-4">
        <div id="now" className="scroll-mt-28 space-y-4">
          <StatStrip>
            {f && nextFy > 0 && <Stat icon="Banknote" label={`Asked for, ${fyLabel(nextFy)}`} value={usd(f.total)} note="From the general fund (taxes)" href="#next" />}
            {backed.n > 0 && <Stat icon="Check" label="Committee backs" value={usd(backed.sum)} note={many(backed.n, "priority item")} href="#next" />}
            {talk.n > 0 && <Stat icon="MessagesSquare" label="To talk through first" value={usd(talk.sum)} note={many(talk.n, "item")} href="#next" />}
            {b && <Stat icon="Landmark" label="Borrowing proposed" value={usd(b.total)} note={`${fyLabel(b.years[0].fy)} to ${fyLabel(b.years.at(-1)!.fy)}, if all approved`} href="#borrowing" />}
            {d && <Stat icon="CalendarClock" label={`Debt payments, ${fyLabel(d.years[0])}`} value={usd(d.total[0])} note={`Peak at ${usd(d.total[peak])} in ${fyLabel(d.years[peak])}`} href="#debt-due" />}
          </StatStrip>
          <div className="grid items-stretch gap-4 lg:grid-cols-12 [&>*]:min-w-0">
            {nextFy > 0 && (
              <div id="next" className="flex scroll-mt-28 lg:col-span-7">
                <PictureCard id="next-title" icon="ListChecks" title={`${fyLabel(nextFy)}: the list heading to Town Meeting`} className="w-full"
                  side={<a href={`/capital?fy=${nextFy}#year`} className="text-sm text-[var(--brand)] hover:underline">Every item →</a>}>
                  <RequestList entries={next} first={6} />
                  {research && (
                    <div className="mt-3 text-xs text-stone-500">
                      <p>The capital committee marked each request but says the list isn&apos;t ranked. That the second group would be cut first is our reading.</p>
                      <p className="mt-1.5 flex flex-wrap gap-2">{listPage && <Source to={{ doc: listPage.document_id, page: listPage.page ?? undefined }} variant="chip" label="Capital committee priorities, Select Board packet Dec 15" />}
                        {plan?.capital.caveat && <span className="pt-0.5">{plan.capital.caveat.text}</span>}</p>
                    </div>
                  )}
                </PictureCard>
              </div>
            )}
            <div className="flex flex-col gap-4 lg:col-span-5">
              <TopicSteps title="What's being decided" topics={deciding} cards={cards} stacked empty="No capital topics are open." className="flex-1" />
              {f && f.later.length > 0 && (
                <div className="rounded-2xl border border-stone-200 bg-white p-4 text-sm leading-relaxed text-stone-700 shadow-sm">
                  <h2 className="mb-1.5 flex items-center gap-2 font-semibold text-stone-900"><Icon name="History" size={16} className="text-[var(--brand)]" />Said since, at the December 15 Select Board meeting</h2>
                  <ul className="space-y-2">{f.later.map((x, i) => <li key={i}>{x.text} {research && <Source to={citeTo(x.cite)} variant="chip" label="Meeting summary" />}</li>)}</ul>
                </div>
              )}
            </div>
          </div>
          {next.some((e) => !e.priority) && (
            <Fold sub id="pending" title="Asked for, but not reviewed yet" gist="Items to be borrowed for, and water items on hold" open={research}><Fy28Pending entries={next} research={research} /></Fold>
          )}
        </div>

        {plan && b && d && (
          <Chapter id="borrowing" title="How much could the town borrow?"
            answer={<>Big projects are paid for by borrowing and repaid over 5 to 30 years. Departments have listed <strong>{usd(b.total)}</strong> of projects for {fyLabel(b.years[0].fy)} to {fyLabel(b.years.at(-1)!.fy)}.
              That is the most it could be, not a decision: it assumes every request is approved.</>}>
            <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
              <Panel icon="Construction" title="New borrowing proposed" note="By the year each bond would be issued. Pick a year to see its projects."><BondPlan plan={plan} research={research} /></Panel>
              <Panel id="debt-due" icon="Landmark" title="Payments already due" note="On debt and leases already approved, by the account that pays. New borrowing comes on top."><DebtOutlook plan={plan} research={research} /></Panel>
            </div>
            <div className="mt-3">
              <Fold sub id="spend-trend" title="Capital and debt as a share of each budget" gist={`${fyLabel(Math.min(...plan.capital.spend_trend.years))} to ${fyLabel(Math.max(...plan.capital.spend_trend.years))}`} open={research}>
                <Panel icon="TrendingUp" title="Share of the budget spent on capital and debt"><SpendTrend plan={plan} research={research} /></Panel>
              </Fold>
              <Fold sub id="debt-table" title="Payments due, to the dollar" gist={`${d.funds.length} accounts, ${d.years.length} years`}><DebtTable plan={plan} /></Fold>
            </div>
            <p className="mt-3 text-sm"><Link href="/borrowing" className="font-medium text-[var(--brand)] hover:underline">See what these would add to yearly payments and to your tax bill →</Link></p>
          </Chapter>
        )}

        <Chapter id="year" title="What did it buy each year?"
          answer={<>Pick a year to see its items. A year with few items usually means its warrant or minutes aren&apos;t in the records, not that little was bought.</>}>
          <div className="grid items-start gap-4 lg:grid-cols-12 [&>*]:min-w-0">
            <div className="lg:col-span-4"><YearPicker years={years} fy={fy} /></div>
            <div className="lg:col-span-8"><YearItems key={fy} y={years.find((y) => y.fy === fy)!} entries={byYear.get(fy) ?? []} research={research} /></div>
          </div>
          <p className="mt-4 text-sm text-stone-600">
            What voters decided, article by article: <Link href="/town-meeting?kind=capital" className="text-[var(--brand)] hover:underline">capital</Link>,{" "}
            <Link href="/town-meeting?kind=borrowing" className="text-[var(--brand)] hover:underline">borrowing</Link> and{" "}
            <Link href="/town-meeting/votes" className="text-[var(--brand)] hover:underline">how the town votes</Link>.
          </p>
        </Chapter>

        {putOff.length > 0 && (
          <Chapter id="put-off" title="What was put off?"
            answer={<>{many(putOff.length, "item")} a department asked for {putOff.length === 1 ? "was" : "were"} deferred, reduced or taken out. The records show <strong>{back} of them again</strong> in a later year
              {comebacks.length > 0 && <>, {comebacks.length} at a higher cost</>}.</>}>
            <div className="space-y-4">
              {comebacks.length > 0 && <Panel icon="TrendingUp" title="Came back at a higher cost" note="First asked for (pale), and when it came back (solid)"><Comebacks list={comebacks} research={research} /></Panel>}
              <PutOff list={putOff} first={research ? 12 : 6} research={research} />
              <p className="text-sm"><Link href="/borrowing/waiting" className="font-medium text-[var(--brand)] hover:underline">What does waiting do to a building project&apos;s price? Try it →</Link></p>
            </div>
          </Chapter>
        )}

        {gaps.length > 0 && (
          <Chapter id="questions" title="What doesn't the record say?" answer={`${gaps.length === 1 ? "One question" : `${gaps.length} questions`} about capital spending that the town's documents leave open.`}><OpenGaps gaps={gaps} research={research} /></Chapter>
        )}

        {research && (
          <p className="max-w-3xl text-xs text-stone-500">
            Read from Town Meeting warrants and minutes, Advisory Committee reports, capital approval lists, the capital committee&apos;s presentations and the town&apos;s annual
            reports. An item can appear on several pages (the warrant, then the vote); each line lists them all. The same need is followed across years only where a person or
            the site&apos;s editor has matched them, using unit numbers or wording the records print.
          </p>
        )}
        <SimpleFoot research={research} />
      </div>
    </>
  );
}

/** Every year with its voted total as a bar: a list on wide screens, tiles that scroll sideways on a phone. */
function YearPicker({ years, fy }: { years: Year[]; fy: number }) {
  const max = Math.max(...years.map((y) => y.voted), 1);
  return (
    <nav aria-label="Pick a year" className="rounded-2xl border border-stone-200 bg-white p-2">
      <p className="px-2 pb-1.5 pt-1 text-xs text-stone-500">Voted at Town Meeting</p>
      <ul className="flex gap-1 overflow-x-auto [scrollbar-width:thin] lg:block lg:space-y-0.5 lg:overflow-visible">
        {years.map((y) => {
          const on = y.fy === fy;
          return (
            <li key={y.fy} className="shrink-0">
              <Link href={`/capital?fy=${y.fy}#year`} scroll={false} aria-current={on ? "true" : undefined}
                className={`block rounded-lg px-2.5 py-1.5 text-sm lg:grid lg:grid-cols-[2.75rem_minmax(0,1fr)_4.5rem] lg:items-center lg:gap-2 ${on ? "bg-[var(--brand)] text-white" : "text-stone-800 hover:bg-stone-100"}`}>
                <span className="font-semibold">{fyLabel(y.fy)}</span>
                <span aria-hidden className="max-lg:hidden"><span className="block h-2.5 rounded-sm bg-current opacity-60" style={{ width: y.voted ? `${Math.max(2, (100 * y.voted) / max)}%` : 0 }} /></span>
                <span className={`block tabular-nums lg:text-right ${on ? "" : "text-stone-600"}`}>{y.voted ? usd(y.voted) : "–"}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function YearItems({ y, entries, research }: { y: Year; entries: Entry[]; research: boolean }) {
  // One need can be on record twice (recommended as one sum, voted as another), so a year with votes adds up only what was voted.
  const counts = (e: Entry) => !y.votedItems || e.outcome === "voted", sumOf = (es: Entry[]) => es.filter(counts).reduce((s, e) => s + (e.amount ?? 0), 0);
  const depts = [...new Set(entries.map((e) => e.department))].map((d) => { const es = entries.filter((e) => e.department === d); return { d, es, sum: sumOf(es) }; }).sort((a, b) => b.sum - a.sum);
  return (
    <div className="rounded-2xl border border-stone-200 bg-white px-4 pb-1 pt-4 md:px-5">
      <h3 className="flex flex-wrap items-baseline justify-between gap-x-4"><span className="font-display text-xl font-semibold text-[var(--brand-ink)]">{fyLabel(y.fy)}</span>
        <span className="text-sm text-stone-600">{y.votedItems ? `${many(y.votedItems, "item")} voted, ${usd(y.voted)}` : `${many(y.items, "item")}, none voted on record`}{y.putOff ? ` · ${y.putOff} put off or cut` : ""}</span></h3>
      <div className="mt-2 border-t border-stone-200 [&>details:last-child]:border-0">
        {depts.map(({ d, es, sum }, i) => (
          <Fold key={d} sub id={`y${y.fy}-${d.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} title={d} gist={`${many(es.length, "item")}${sum ? `, ${usd(sum)} ${y.votedItems ? "voted" : "asked for"}` : ""}`} open={research || i === 0}>
            <ul className="divide-y divide-stone-100 text-sm">
              {es.map((e) => (
                <li key={e.key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-stone-900">{e.item}{e.rows[0].asset_unit && <span className="text-stone-500"> · replaces {e.rows[0].asset_unit}</span>}</p>
                    <Notes e={e} />
                    {research && <Cites rows={e.rows} />}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {e.amount != null && <span className="tabular-nums text-stone-800">{full(e.amount)}</span>}
                    {e.priority && <PriorityBadge p={e.priority} />}
                    <StatusPill kind={STAGE_LABEL[e.outcome].kind}>{STAGE_LABEL[e.outcome].label}</StatusPill>
                  </div>
                </li>
              ))}
            </ul>
          </Fold>
        ))}
      </div>
    </div>
  );
}

function Comebacks({ list, research }: { list: Comeback[]; research: boolean }) {
  const max = Math.max(...list.map((c) => c.last.amount ?? 0), 1);
  const bar = (label: string, n: number, cls: string) => (
    <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_5rem] items-center gap-2"><span className="text-stone-600">{label}</span>
      <span aria-hidden><span className={`block h-2.5 rounded-sm ${cls}`} style={{ width: `${Math.max(1, (100 * n) / max)}%` }} /></span><span className="text-right tabular-nums text-stone-900">{full(n)}</span></div>
  );
  return (
    <ul className="grid gap-x-8 gap-y-4 text-sm md:grid-cols-2 [&>*]:min-w-0">
      {list.map((c) => {
        const was = c.first.amount ?? 0, now = c.last.amount ?? 0;
        return (
          <li key={c.itemKey}>
            <p className="mb-1 flex items-baseline justify-between gap-3"><span className="font-medium text-stone-900">{c.item} <span className="font-normal text-stone-500">· {c.department}</span></span>
              <span className="shrink-0 font-semibold tabular-nums text-stone-900">+{Math.round(((now - was) / (was || 1)) * 100)}%</span></p>
            {bar(fyLabel(c.first.fy), was, "bg-[var(--brand)]/35")}{bar(fyLabel(c.last.fy), now, "bg-[var(--brand)]")}
            {research && <Cites rows={[...c.first.rows, ...c.last.rows]} />}
          </li>
        );
      })}
    </ul>
  );
}

function PutOff({ list, first, research }: { list: { entry: Entry; cameBack: Entry | null }[]; first: number; research: boolean }) {
  const rows = (some: typeof list) => (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
      {some.map(({ entry: e, cameBack }) => (
        <li key={e.key} className="rounded-2xl border border-stone-200 bg-white p-4 text-sm">
          <p className="flex items-center justify-between gap-2"><StatusPill kind={STAGE_LABEL[e.outcome].kind}>{STAGE_LABEL[e.outcome].label} {fyLabel(e.fy)}</StatusPill>
            {e.amount != null && <span className="font-semibold tabular-nums text-stone-900">{full(e.amount)}</span>}</p>
          <p className="mt-1.5 font-medium leading-snug text-stone-900">{e.item} <span className="font-normal text-stone-500">· {e.department}</span></p>
          <Notes e={e} />
          <p className="mt-1 text-xs text-stone-600">
            {cameBack ? <>Back in {fyLabel(cameBack.fy)}: {STAGE_LABEL[cameBack.outcome].label.toLowerCase()}{cameBack.amount != null ? <> at {full(cameBack.amount)}</> : null}.</> : <>Not seen again in the records so far.</>}
          </p>
          {research && <Cites rows={e.rows} />}
        </li>
      ))}
    </ul>
  );
  return <div>{rows(list.slice(0, first))}<More count={list.length - first} noun="items">{rows(list.slice(first))}</More></div>;
}

function Notes({ e }: { e: Entry }) {
  const note = e.rows.find((r) => r.note)?.note;
  const funding = e.rows.find((r) => r.funding)?.funding;
  if (!note && !funding) return null;
  return <p className="mt-0.5 text-xs text-stone-600">{note}{note && funding ? " " : ""}{funding && <span className="text-stone-500">Paid from {funding}.</span>}</p>;
}

function Cites({ rows }: { rows: CapRow[] }) {
  const seen = new Set<string>();
  const uniq = rows.filter((r) => { const k = `${r.document_id}:${r.page}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return (
    <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
      {uniq.map((r) => (
        <Link key={r.id} href={citeHref(r)} className="text-[var(--brand)] hover:underline" title={r.quote}>
          {STAGE_LABEL[r.stage].label}: {r.doc_title.length > 48 ? `${r.doc_title.slice(0, 46)}…` : r.doc_title}{r.page ? `, p. ${r.page}` : ""}
        </Link>
      ))}
    </p>
  );
}
