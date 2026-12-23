import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Term } from "@/components/help";
import { Rich } from "@/components/rich";
import { Loading, PageHeader, Section } from "@/components/ui";
import { BodyIcon, Icon, StatusPill } from "@/components/visual";
import { getSchoolsPlan, proposalHref } from "@/lib/schools";
import { SchoolTabs } from "@/components/school-tabs";
import { Bar, Column, Figure, Frame, millions, money, shortDate, Src } from "../../parts";

/**
 * Next year's school budget proposal on one page: what the Superintendent asks for and why, what it adds and gives
 * up, how it came down from the schools' requests, the risks, what the Committee asked and the dates ahead.
 * Everything comes from schools.yaml (next_year, with its `proposal` block), each entry cited.
 */

const fy = (y: number) => `FY${String(y).slice(2)}`;
const pct = (n: number, d = 2) => `${n.toFixed(d)}%`;

export async function generateMetadata({ params }: PageProps<"/schools/budget/[fy]">) {
  const { fy: slug } = await params;
  const ny = getSchoolsPlan()?.next_year;
  return { title: ny && proposalHref(ny.fiscal_year).endsWith(`/${slug}`) ? `${fy(ny.fiscal_year)} school budget proposal` : "School budget" };
}

export default function ProposalPage({ params }: PageProps<"/schools/budget/[fy]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Proposal params={params} />
    </Suspense>
  );
}

async function Proposal({ params }: { params: Promise<{ fy: string }> }) {
  await connection();   // "what happens next" depends on today's date, so render per request
  const { fy: slug } = await params;
  const plan = getSchoolsPlan();
  const ny = plan?.next_year;
  const p = ny?.proposal;
  if (!plan || !ny || !p || !proposalHref(ny.fiscal_year).endsWith(`/${slug}`)) notFound();

  const cy = plan.current_year;
  const requested = ny.stages[0]?.amount ?? 0;
  const oneTime = ny.offsets.items.filter((o) => o.one_time).reduce((t, o) => t + o.amount, 0);
  const priorFte = ny.staffing.prior_cuts.reduce((t, c) => t + c.fte, 0);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const ahead = plan.calendar.events.filter((e) => e.date >= today).slice(0, 6);
  const tuition = ny.sped_tuition;
  const tuitionMax = Math.max(...(tuition?.years ?? []).map((y) => y.amount), 1);
  const voted = p.committee_vote;

  return (
    <div className="[&_.grid>*]:min-w-0">
      <SchoolTabs schools={plan.schools} at="" />
      <div className="mt-4 space-y-10">
      <PageHeader title={`${fy(ny.fiscal_year)} school budget proposal`}
        intro={<>{p.title} for Southborough&apos;s PreK-8 schools, for the year July {ny.fiscal_year - 1} to June {ny.fiscal_year}. Proposed by {p.presented_by},{" "}
          {shortDate(p.presented)}. <Src c={p.presented_cite} /></>}>
        <p className="flex flex-wrap items-center gap-2 text-sm">
          {voted
            ? <StatusPill kind="active">School Committee supported it {voted.result}, {shortDate(voted.date)}</StatusPill>
            : <StatusPill kind="active">Proposed; School Committee still to vote</StatusPill>}
          {voted && <span className="text-stone-600">Town Meeting still to vote</span>}
          {p.topic && <Link href={`/topics/${p.topic}`} className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline"><Icon name="Files" size={14} />Follow the topic</Link>}
        </p>
      </PageHeader>

      {/* ---------------- the numbers ---------------- */}
      <section aria-label="The numbers" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Figure icon="Banknote" label="Recommended" value={millions(ny.recommended, 2)} note={<>{money(ny.recommended)} <Src c={ny.cite} /></>} />
        <Figure icon="TrendingUp" label={`Increase over ${fy(cy.fiscal_year)}`} value={`+${pct(ny.increase_pct)}`} note={<>+{money(ny.increase)} on {money(cy.appropriated)}</>} />
        <Figure icon="ArrowRight" label="Schools first asked for" value={millions(requested, 2)} note={<>+{pct(ny.stages[0]?.pct ?? 0, 1)}; {money(requested - ny.recommended)} was taken out</>} />
        <Figure icon="Users" label="Positions" value={`−${ny.staffing.cut_fy28}`} note={<>after {priorFte.toFixed(1)} cut in {fy(ny.staffing.prior_cuts[0]?.fy ?? 0)}-{fy(ny.staffing.prior_cuts.at(-1)?.fy ?? 0)}</>} />
      </section>

      {/* ---------------- in short ---------------- */}
      <Section title="In short">
        <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
          <div className="rounded-2xl border border-stone-200 bg-white p-5 leading-relaxed text-stone-800">
            <p><Rich>{p.summary}</Rich> <Src c={p.summary_cite} /></p>
            {p.protects && <p className="mt-3 text-stone-700"><span className="font-semibold text-stone-900">What it tries to protect: </span>{p.protects} <Src c={p.protects_cite} /></p>}
            {voted && <p className="mt-3 text-stone-700"><span className="font-semibold text-stone-900">Where it stands: </span>{voted.text} <Src c={voted.cite} /></p>}
          </div>
          <div className="rounded-2xl bg-[var(--brand)] p-5 text-white">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">What drives the increase</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5">{p.drivers.map((d) => <li key={d}>{d}</li>)}</ol>
            <p className="mt-3 text-sm text-white/80">{ny.drivers.text}</p>
          </div>
        </div>
      </Section>

      {/* ---------------- adds and gives up ---------------- */}
      <Section title="What it adds and what it gives up">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="Check" size={16} className="text-[var(--status-done)]" />Adds</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-700">{p.adds.map((a) => <li key={a}>{a}</li>)}</ul>
            <p className="mt-2 text-xs text-stone-500"><Src c={p.adds_cite} /></p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="Minus" size={16} className="text-stone-500" />Gives up</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-700">{p.gives_up.map((a) => <li key={a}>{a}</li>)}</ul>
            <p className="mt-2 text-xs text-stone-500"><Src c={p.gives_up_cite} /></p>
          </div>
        </div>
        <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 p-5 text-sm text-stone-800">
          <p className="flex items-center gap-1.5 font-medium"><Icon name="CircleHelp" size={14} className="text-stone-500" />If the budget were held level instead</p>
          <p className="mt-1">{ny.staffing.level_funded_text} <Src c={ny.staffing.level_funded_cite} /></p>
        </div>
      </Section>

      {/* ---------------- how it came down ---------------- */}
      <Section title="How it got from the schools' requests to the recommendation">
        <div className="grid gap-6 lg:grid-cols-2">
          <Frame icon="ArrowRight" kicker="Stage by stage" title={`From +${pct(ny.stages[0]?.pct ?? 0, 1)} to +${pct(ny.increase_pct)}`}>
            <div className="space-y-2.5">
              {ny.stages.map((s) => s.amount
                ? <Bar key={s.stage} label={<><span className="block">{s.stage}</span><span className="text-xs text-stone-500">{s.month} {s.cite && <Src c={s.cite} />}</span></>}
                    value={s.amount - cy.appropriated} max={requested - cy.appropriated} note={`+${millions(s.amount - cy.appropriated, 2)}`} />
                : <div key={s.stage} className="flex items-center gap-2 text-sm text-stone-500"><Icon name="CircleDashed" size={14} />{s.stage}, {s.month}: not yet voted</div>)}
            </div>
            <p className="mt-2 text-xs text-stone-500">Bars show the increase over {fy(cy.fiscal_year)}. Each 1% is {money(ny.one_percent)}. <Src c={ny.stages_cite} /></p>
          </Frame>
          <Frame icon="Banknote" kicker="What closed the gap" title={money(ny.offsets.total)}>
            <div className="space-y-2.5">
              {ny.offsets.items.map((o) => (
                <Bar key={o.name} label={<>{o.name}{o.one_time && <StatusPill kind="attention" className="ml-1">One-time</StatusPill>}</>}
                  value={o.amount} max={Math.max(...ny.offsets.items.map((x) => x.amount))} tone={o.one_time ? "muted" : "brand"} note={money(o.amount)} />
              ))}
            </div>
            <p className="mt-2 text-xs text-stone-500">{money(oneTime)} is last year&apos;s state special education reimbursement
              (<Term k="circuit-breaker">Circuit Breaker</Term>), which can be used once. <Src c={ny.offsets.cite} /></p>
          </Frame>
        </div>
        <div className="mt-6 overflow-x-auto rounded-2xl border border-stone-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-stone-900">The biggest increases outside salaries</h3>
          <table className="mt-2 w-full text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="py-1 font-medium">Account</th><th className="font-medium">{fy(cy.fiscal_year)}</th><th className="font-medium">{fy(ny.fiscal_year)}</th><th className="font-medium">Change</th></tr></thead>
            <tbody>{ny.drivers.lines.map((l) => <tr key={l.name} className="border-b border-stone-100 tabular-nums"><td className="py-1">{l.name}</td><td>{money(l.fy27)}</td><td>{money(l.fy28)}</td><td>+{money(l.fy28 - l.fy27)} ({pct(l.pct, 1)})</td></tr>)}</tbody>
          </table>
          <p className="mt-2 text-xs text-stone-500"><Src c={ny.drivers.lines_cite} /></p>
        </div>
      </Section>

      {/* ---------------- special education tuition ---------------- */}
      {tuition && (
        <Section title="Special education tuition outside the district">
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <div className="space-y-2">
              {tuition.years.map((y) => <Bar key={y.fy} tone={y.label === "Spent" ? "brand" : "muted"} value={y.amount} max={tuitionMax}
                label={<>{fy(y.fy)} <span className="text-xs text-stone-500">{y.label === "Spent" ? "spent" : "budget"}</span></>} />)}
            </div>
            <p className="mt-3 text-sm text-stone-700"><Rich>{tuition.note}</Rich> <Src c={tuition.years_cite} /></p>
            {tuition.outlook && <p className="mt-2 text-sm text-stone-700">{tuition.outlook} <Src c={tuition.outlook_cite} /></p>}
            <p className="mt-2 text-xs text-stone-500">Figures read from the packet&apos;s chart, which has no text to search.</p>
          </div>
        </Section>
      )}

      {/* ---------------- risks ---------------- */}
      <Section title="Risks and openings">
        <div className="grid gap-4 md:grid-cols-2">
          <Column title="Risks" tone="red" items={plan.risks} />
          <Column title="Openings" tone="green" items={plan.opportunities} />
        </div>
      </Section>

      {/* ---------------- what the committee asked ---------------- */}
      {p.discussion && p.discussion.length > 0 && (
        <Section title={`What the School Committee asked, ${shortDate(p.presented)}`}>
          <ul className="grid gap-3 md:grid-cols-2">
            {p.discussion.map((d) => (
              <li key={d.topic} className="rounded-2xl border border-stone-200 bg-white p-5 text-sm leading-relaxed">
                <p className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="MessagesSquare" size={15} className="text-[var(--brand)]" />{d.topic}</p>
                <p className="mt-2 text-stone-700"><span className="font-medium text-stone-900">Asked: </span>{d.asked}</p>
                <p className="mt-1 text-stone-700"><span className="font-medium text-stone-900">Answer: </span>{d.answer}</p>
                <p className="mt-2 text-xs text-stone-500">{d.time ? `At ${d.time} in the meeting video. ` : ""}<Src c={d.cite} /></p>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-stone-500">From the meeting video&apos;s captions, which don&apos;t name speakers.</p>
        </Section>
      )}

      {/* ---------------- next ---------------- */}
      <Section title="What happens next">
        <div className="grid gap-6 lg:grid-cols-2">
          <ol className="relative space-y-3 border-l border-stone-200 pl-5">
            {ahead.map((e) => (
              <li key={e.date + e.what} className="text-sm">
                <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-[#2a78d6]" aria-hidden />
                <span className="font-medium tabular-nums">{shortDate(e.date)}</span>
                <span className="ml-2 inline-flex items-center gap-1.5">{e.body && <BodyIcon slug={e.body} name={e.what} />}{e.what}</span> <Src c={e.cite} />
              </li>
            ))}
          </ol>
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-stone-900">Who decides</h3>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-stone-700">
              {plan.decision_path.map((d) => <li key={d.who}><span className="font-medium text-stone-900">{d.who}.</span> {d.what}</li>)}
            </ol>
          </div>
        </div>
        <p className="mt-4 text-xs text-stone-500">Plans as of {shortDate(plan.as_of)}: {plan.source_note}. <Src c={plan.calendar.cite}>Budget calendar</Src></p>
      </Section>
      </div>
    </div>
  );
}
