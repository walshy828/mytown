import Link from "next/link";
import { notFound } from "next/navigation";
import { Help } from "@/components/help";
import { LineChart } from "@/components/line-chart";
import { Suspense } from "react";
import { Loading, PageHeader, Section } from "@/components/ui";
import { SchoolFiveCard, SchoolPostsList } from "@/components/school-five";
import { getSchoolFive, getSchoolPosts } from "@/lib/school-news";
import { getView } from "@/lib/view";
import { Icon, StatusPill } from "@/components/visual";
import { getAlgonquin, type Algonquin } from "@/lib/schools";
import { DESE_DATASETS, getAlgonquinOutcomes, schoolYear } from "@/lib/state-data";
import type { StatusKind } from "@/lib/visual";
import { Bar, Figure, Frame, millions, money, shortDate, Src } from "../parts";

export const metadata = { title: "Algonquin Regional High School · Schools" };

const SECTIONS = [["this-week", "This week"], ["glance", "At a glance"], ["students", "Who goes here"], ["money", "The money"], ["results", "Results"],
  ["strategy", "Strategy and projects"], ["building", "The building"], ["gaps", "What we can't show"]] as const;

const fy = (y: number) => `FY${String(y).slice(2)}`;
const pct = (n: number, d = 1) => `${n.toFixed(d)}%`;
const SB = "#2a78d6";   // Southborough: the site's brand blue. Northborough: neutral stone.

/** Which town a figure belongs to: icon + word, never color alone. */
function Town({ t }: { t: "sb" | "nb" }) {
  return t === "sb"
    ? <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f0fc] px-2 py-0.5 text-xs font-medium text-[#1d5aa8]"><Icon name="House" size={12} />Southborough</span>
    : <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600"><Icon name="Building" size={12} />Northborough</span>;
}

/** Two towns as one bar: Southborough's part in blue, with each number beside its town. */
function Split({ nb, sb, label, nbNote, sbNote }: { nb: number; sb: number; label?: React.ReactNode; nbNote?: string; sbNote?: string }) {
  const p = (sb / Math.max(nb + sb, 1)) * 100;
  return (
    <div className="space-y-1 text-sm">
      {label && <div className="text-stone-700">{label}</div>}
      <div className="flex h-4 overflow-hidden rounded-sm bg-stone-200" role="img" aria-label={`Southborough ${p.toFixed(1)} percent, Northborough ${(100 - p).toFixed(1)} percent`}>
        <div style={{ width: `${p}%`, background: SB }} />
      </div>
      <div className="flex justify-between text-xs text-stone-600">
        <span className="inline-flex items-center gap-1.5"><Town t="sb" /><b className="tabular-nums text-stone-900">{sbNote ?? sb.toLocaleString("en-US")}</b></span>
        <span className="inline-flex items-center gap-1.5"><b className="tabular-nums text-stone-900">{nbNote ?? nb.toLocaleString("en-US")}</b><Town t="nb" /></span>
      </div>
    </div>
  );
}

const STATUS: Record<Algonquin["initiatives"][number]["status"], { kind: StatusKind; label: string }> = {
  done: { kind: "done", label: "Done" }, underway: { kind: "active", label: "Under way" }, planned: { kind: "open", label: "Planned" },
};

/** The newsletter part reads the database and the reader's Simple/Research choice, so it streams in on its own. */
async function ThisWeek() {
  const [view, five] = await Promise.all([getView(), getSchoolFive("algonquin")]);
  const research = view === "research";
  const posts = research ? await getSchoolPosts("algonquin") : [];
  return (
    <>
      <SchoolFiveCard five={five} name="Algonquin" research={research} from="/schools/algonquin" feed="algonquin" />
      {research && (
        <div className="mt-6">
          <h3 className="mb-2 font-semibold text-stone-900">Every item from the newsletters, last 75 days</h3>
          <SchoolPostsList posts={posts} from="/schools/algonquin" />
        </div>
      )}
    </>
  );
}

/** Four-year graduation and chronic absence for the regional district, from the state's open data (hidden when not collected). */
async function Outcomes() {
  const [{ grad, absence }, view] = await Promise.all([getAlgonquinOutcomes(), getView()]);
  const research = view === "research";
  if (grad.length < 2 && absence.length < 2) return null;
  const g = grad.at(-1), a = absence.at(-1);
  const pts = (p: { year: number; value: number }[]) => p.map((x) => ({ label: schoolYear(x.year), value: x.value }));
  return (
    <div className="mb-6">
      <Frame icon="GraduationCap" kicker="Graduation and attendance"
        title={g ? `${g.value.toFixed(1)}% of students graduate in four years (class of ${g.year})` : "Attendance"}>
        <div className="grid gap-6 md:grid-cols-2">
          {grad.length > 1 && <LineChart title="Four-year graduation rate" subtitle="Students who graduate within four years of starting 9th grade" points={pts(grad)} fmt="pct"
            source={research ? DESE_DATASETS.graduation.name : undefined}
            help={{ what: "The state's four-year adjusted cohort rate: of the students who started 9th grade together (adjusted for those who move in or out), the share who earned a diploma within four years. Both towns' students are included.", why: "It is the clearest single measure of whether the high school gets students to a diploma.", lean: "neutral" }} />}
          {absence.length > 1 && <LineChart title="Students who miss a lot of school" subtitle="Share of Algonquin students absent 10% or more of the school year" points={pts(absence)} fmt="pct" zeroBased
            source={research ? DESE_DATASETS.absence.name : undefined}
            help={{ what: "Chronic absence means missing 10% or more of the days a student was enrolled, for any reason, excused or not.", why: "Students who miss that much fall behind more often, and the state tracks it as an early warning.", lean: "up-bad", upMeans: "more students missing school", downMeans: "fewer students missing school" }} />}
        </div>
        {a && <p className="mt-3 text-sm text-stone-700">{a.value.toFixed(1)}% of Algonquin students were chronically absent in {schoolYear(a.year)}.</p>}
        {research && (
          <p className="mt-2 text-xs text-stone-500">Source: <a className="underline" href={DESE_DATASETS.graduation.url} target="_blank" rel="noreferrer">{DESE_DATASETS.graduation.name}</a>;{" "}
            <a className="underline" href={DESE_DATASETS.absence.url} target="_blank" rel="noreferrer">{DESE_DATASETS.absence.name}</a>. Regional district (Northborough and Southborough), all students.</p>
        )}
      </Frame>
    </div>
  );
}

export default function AlgonquinPage() {
  const a = getAlgonquin();
  if (!a) notFound();
  const e = a.enrollment, t = a.this_year, r = a.results;
  const sbNow = e.sb_total / e.total, sbFy27 = a.share_history.at(-1)!.sb;
  const lastAssess = a.assessments.at(-1)!;
  const sbOfAssess = (x: Algonquin["assessments"][number]) => (x.sb_assessment / (x.sb_assessment + x.nb_assessment)) * 100;
  const peak = Math.max(...a.total_history.map(([, n]) => n));
  const grade9Avg = (k: "nb" | "sb") => (a.grade9.reduce((s, g) => s + g[k] / g[`${k}_expected`], 0) / a.grade9.length) * 100;
  const last9 = a.grade9.at(-1)!;
  const sbBack = a.grade9.at(-2)!;
  const yearsNeeded = a.assessments.slice(-6);

  return (
    <div className="space-y-12">
      <PageHeader title={a.name}
        intro={<>Grades 9-12, {a.address}, principal {a.principal}. {a.about} This page puts together what the district&apos;s records say about
          the school, and shows <Town t="sb" /> and <Town t="nb" /> side by side wherever the two differ.</>}>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <Link href="/schools" className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline"><Icon name="School" size={14} />All schools</Link>
          <Link href="/topics/regional-school-budget" className="text-stone-600 hover:underline">Regional budget topic</Link>
        </p>
      </PageHeader>

      <nav aria-label="On this page" className="-mt-6 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {SECTIONS.map(([sid, label]) => <a key={sid} href={`#${sid}`} className="text-[var(--brand)] hover:underline">{label}</a>)}
      </nav>

      <Section id="this-week" title="This week">
        <Suspense fallback={<Loading />}><ThisWeek /></Suspense>
      </Section>

      {/* ---------------- at a glance ---------------- */}
      <Section id="glance" title="At a glance">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Figure icon="Users" label="Students, Oct 1, 2026" value={e.total.toLocaleString("en-US")}
            note={<>{e.sb_total} from Southborough ({pct(sbNow * 100)}), {e.nb_total} from Northborough</>} />
          <Figure icon="Scale" label="Southborough's share of students" value={pct(sbNow * 100)}
            note={<>Was {pct(sbFy27, 2)} when FY27 was set. A higher share means a larger part of the bill.</>} />
          <Figure icon="Banknote" label={`${fy(lastAssess.fy)} Southborough assessment`} value={millions(lastAssess.sb_assessment, 2)}
            note={<>Of {millions(lastAssess.sb_assessment + lastAssess.nb_assessment, 1)} assessed to both towns (non-exempt, January estimate)</>} />
          <Figure icon="TrendingUp" label={`${fy(2028)} budget, recommended`} value={millions(a.fy28.amount, 2)}
            note={<>Up {pct(a.fy28.pct, 2)} ({money(a.fy28.increase)}). The vote is Feb 24, 2027</>} />
        </div>
        <p className="mt-3 text-xs text-stone-500">
          Sources: <Src c={e.cite}>Nov 18 packet, p. 102 (students)</Src> · <Src c={a.assessments_cite}>FY27 regional budget book, p. 57 (assessments)</Src> · <Src c={a.fy28.cite}>Dec 16 packet, p. 86 (FY28 recommended budget)</Src>
        </p>
      </Section>

      {/* ---------------- who goes here ---------------- */}
      <Section id="students" title="Who goes here: the two towns">
        <div className="grid gap-6 lg:grid-cols-2">
          <Frame icon="Users" kicker="October 1, 2026" title={`${e.total.toLocaleString("en-US")} students, ${e.sb_total} from Southborough`}>
            <div className="space-y-3">
              {e.grades.map((g, i) => (
                <Split key={g} nb={e.nb[i]} sb={e.sb[i]} label={g === "Post-grad" ? <>Post-graduate program <Help label="About the post-grad program">A program for students through age 22.</Help></> : `Grade ${g}`} />
              ))}
              <div className="border-t border-stone-100 pt-3"><Split nb={e.nb_total} sb={e.sb_total} label="All students" /></div>
            </div>
            <p className="mt-3 text-xs text-stone-500">{e.other} more student has no town listed. {e.note} <Src c={e.cite} /></p>
          </Frame>

          <Frame icon="Scale" kicker="Why it matters" title="Student share sets the town's share of the bill">
            <p className="text-sm leading-relaxed text-stone-700">
              Each town pays the regional district in proportion to its students on October 1 of the year before. Southborough&apos;s
              share has moved between {pct(Math.min(...a.share_history.map((x) => x.sb)))} and {pct(Math.max(...a.share_history.map((x) => x.sb)))} since{" "}
              {fy(a.share_history[0].fy)}. One point of share is roughly {money(lastAssess.sb_assessment / lastAssess.sb_pct)} of
              Southborough&apos;s assessment at {fy(lastAssess.fy)} levels.
            </p>
            <div className="mt-4">
              <LineChart title="Southborough's share of Algonquin students" subtitle="October 1 count, by the fiscal year it sets" fmt="pct"
                points={a.share_history.map((x) => ({ label: fy(x.fy), value: x.sb }))} source="Regional FY27 budget book"
                help={{ what: "The part of Algonquin's students who live in Southborough, counted each October 1. It sets each town's share of the next year's assessment.", why: "When Southborough's share rises while the budget is flat, the town pays more even though nothing else changed.", lean: "up-bad" }} />
            </div>
            <p className="mt-2 text-xs text-stone-500"><Src c={a.share_history_cite} /></p>
          </Frame>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Frame icon="GraduationCap" kicker="Ninth-grade intake" title="Fewer Southborough eighth-graders go on to Algonquin">
            <div className="space-y-2">
              <Bar value={grade9Avg("sb")} max={100} label={<span className="flex items-center gap-1.5"><Town t="sb" />average</span>} note={pct(grade9Avg("sb"))} />
              <Bar value={grade9Avg("nb")} max={100} tone="muted" label={<span className="flex items-center gap-1.5"><Town t="nb" />average</span>} note={pct(grade9Avg("nb"))} />
              <Bar value={(last9.sb / last9.sb_expected) * 100} max={100} label={<span className="flex items-center gap-1.5"><Town t="sb" />{last9.year}</span>} note={pct((last9.sb / last9.sb_expected) * 100)} />
              <Bar value={(last9.nb / last9.nb_expected) * 100} max={100} tone="muted" label={<span className="flex items-center gap-1.5"><Town t="nb" />{last9.year}</span>} note={pct((last9.nb / last9.nb_expected) * 100)} />
            </div>
            <p className="mt-3 text-sm leading-relaxed text-stone-700">{a.grade9_text}</p>
            <p className="mt-1 text-xs text-stone-500">In {last9.year}, {last9.sb} of an expected {last9.sb_expected} Southborough students started ninth grade ({sbBack.sb} of {sbBack.sb_expected} the year before). <Src c={a.grade9_cite} /></p>
          </Frame>

          <Frame icon="TrendingUp" kicker="Looking ahead" title="Grades 9-12 are expected to grow a little, then level off">
            <LineChart title="Algonquin students, grades 9-12 (both towns)" subtitle={`Peak ${peak.toLocaleString("en-US")}; forecast after ${a.total_history.at(-1)![0]}`} fmt="num"
              points={[...a.total_history, ...a.total_projected].map(([y, n]) => ({ label: `${y}-${String(y + 1).slice(2)}`, value: n }))}
              source="NESDEC enrollment forecast, Oct 2026"
              help={{ what: "Students in grades 9-12 from both towns. The forecaster is the New England School Development Council; years 1-3 are the most reliable.", why: "Enrollment sets the town shares and the class sizes the school can offer.", lean: "neutral" }} />
            <p className="mt-3 text-sm leading-relaxed text-stone-700">{a.k12_text} <Src c={a.k12_cite} /></p>
            <p className="mt-1 text-xs text-stone-500">{a.total_note} <Src c={a.total_projection_cite} /></p>
          </Frame>
        </div>
      </Section>

      {/* ---------------- the money ---------------- */}
      <Section id="money" title="The money: what each town pays">
        <div className="grid gap-6 lg:grid-cols-2">
          <Frame icon="Banknote" kicker="Assessments" title={`Southborough paid ${millions(lastAssess.sb_assessment, 2)} in ${fy(lastAssess.fy)}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                  <th className="py-1.5 pr-3 font-medium">Year</th><th className="pr-3 font-medium"><Town t="sb" /></th><th className="pr-3 font-medium"><Town t="nb" /></th>
                  <th className="pr-3 font-medium">Southborough share</th><th className="font-medium">Surplus applied</th></tr></thead>
                <tbody>
                  {yearsNeeded.map((x) => (
                    <tr key={x.fy} className="border-b border-stone-100 tabular-nums">
                      <td className="py-1.5 pr-3">{fy(x.fy)}</td><td className="pr-3 font-medium text-stone-900">{money(x.sb_assessment)}</td>
                      <td className="pr-3 text-stone-700">{money(x.nb_assessment)}</td><td className="pr-3">{pct(sbOfAssess(x))}</td>
                      <td>{x.e_d ? money(x.e_d) : "none"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-stone-500">{a.assessment_note} <Src c={a.assessments_cite} /></p>
            <p className="mt-2 text-sm leading-relaxed text-stone-700">{a.fy27_assessment.text} <Src c={a.fy27_assessment.cite} /></p>
          </Frame>

          <div className="space-y-6">
            <LineChart title="Southborough's assessment" subtitle="Operating, under the levy limit" fmt="usd"
              points={a.assessments.map((x) => ({ label: fy(x.fy), value: x.sb_assessment }))} source="Regional FY27 budget book"
              help={{ what: "What Southborough pays toward the regional high school's operating budget, before the building debt that is voted separately.", why: "It is one of the largest lines in the town budget and grows with the school's budget and Southborough's share of students.", lean: "up-bad" }} />
            <Frame icon="Landmark" kicker="Capital" title={`Southborough pays ${pct(a.capital_assessment.sb_pct, 2)} of building work`}>
              <Split nb={a.capital_assessment.nb} sb={a.capital_assessment.sb} nbNote={money(a.capital_assessment.nb)} sbNote={money(a.capital_assessment.sb)}
                label={`${fy(a.capital_assessment.fy)} capital assessment, ${money(a.capital_assessment.total)}`} />
              <p className="mt-2 text-xs text-stone-500"><Src c={a.capital_assessment.cite} /></p>
            </Frame>
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Frame icon="TrendingUp" kicker={`${fy(2028)} recommended budget, Dec 16`} title={`${millions(a.fy28.amount, 2)}, up ${pct(a.fy28.pct, 2)}`}>
            <p className="text-sm leading-relaxed text-stone-700">{a.fy28.offset.text} <Src c={a.fy28.offset.cite} /></p>
            <div className="mt-4 space-y-2">
              {a.fy28.drivers.map((d) => (
                <Bar key={d.name} tone="muted" value={d.fy28 - d.fy27} max={Math.max(...a.fy28.drivers.map((x) => x.fy28 - x.fy27))}
                  label={d.name} note={`+${money(d.fy28 - d.fy27)} (${pct(d.pct)})`} />
              ))}
            </div>
            <p className="mt-2 text-xs text-stone-500">Biggest increases over {fy(2027)}. {a.fy28.stage} <Src c={a.fy28.drivers_cite} /></p>
            <p className="mt-3 rounded-lg bg-[#e6f0fc] p-3 text-sm leading-relaxed text-stone-800"><Icon name="Scale" size={14} className="mr-1 inline text-[#1d5aa8]" />{a.assessment_outlook}</p>
          </Frame>

          <Frame icon="Clock" kicker={`${fy(2027)} so far, as of ${shortDate(t.as_of)}`} title={`${money(t.left)} left of ${millions(t.budget, 1)} (${pct(t.left_pct, 2)})`}>
            <div className="space-y-2">
              <Bar value={t.spent} part={t.committed} max={t.budget} label="Spent, and committed" note={`${money(t.spent)} spent`} />
              <Bar value={t.regular.budget - t.regular.left} max={t.regular.budget} label={`Regular education: ${millions(t.regular.budget, 1)} budget, spent and committed`} note={`${money(t.regular.left)} left`} />
              <Bar value={t.sped.budget} max={t.sped.budget} label={`Special education: ${millions(t.sped.budget, 1)} budget, spent and committed`} note={<span className="inline-flex items-center justify-end gap-1 text-red-800"><Icon name="TriangleAlert" size={12} />{money(Math.abs(t.sped.left))} over</span>} />
            </div>
            <p className="mt-3 text-sm leading-relaxed text-stone-700">{t.sped_text} <Src c={t.cite} /></p>
            <p className="mt-2 text-sm leading-relaxed text-stone-700">{t.memo} <Src c={t.memo_cite} /></p>
            <p className="mt-2 text-sm leading-relaxed text-stone-700">{t.revenue} <Src c={t.revenue_cite} /></p>
            <p className="mt-2 text-sm leading-relaxed text-stone-700">{t.grants.text} <Src c={t.grants.cite} /></p>
          </Frame>
        </div>
        <p className="mt-3 text-xs text-stone-500">
          Budget history: {a.budget_history.map((b) => `${fy(b.fy)} ${millions(b.amount, 2)} (+${pct(b.pct, 2)}${b.proposed ? ", recommended" : ""})`).join("; ")}. <Src c={a.budget_history_cite} />
        </p>
      </Section>

      {/* ---------------- results ---------------- */}
      <Section id="results" title="Results">
        <Suspense fallback={null}><Outcomes /></Suspense>
        <div className="grid gap-6 lg:grid-cols-2">
          <Frame icon="BookOpen" kicker="10th grade MCAS" title="Well above the state, but sliding">
            <div className="space-y-3">
              {(["ela", "math", "science"] as const).map((k) => {
                const m = r.mcas[k], i = m.arhs.length - 1;
                return (
                  <div key={k}>
                    <Bar value={m.arhs[i]} max={100} label={<span className="capitalize">{k === "ela" ? "English (ELA)" : k}, Algonquin {r.mcas.years[i]}</span>} note={pct(m.arhs[i], 0)} />
                    <Bar value={m.state[i]} max={100} tone="muted" label="Massachusetts" note={pct(m.state[i], 0)} />
                    <p className="pl-1 text-xs text-stone-500">Algonquin {m.arhs.map((v, j) => `${r.mcas.years[j]}: ${v}%`).join(", ")}</p>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-sm leading-relaxed text-stone-700">{r.mcas_text} <Src c={r.cite} /></p>
          </Frame>

          <div className="space-y-6">
            <Frame icon="GraduationCap" kicker="SAT and AP" title={`Average SAT ${r.sat.arhs}; ${pct(r.ap.pct_3plus.at(-1)!, 0)} of AP students score 3+`}>
              <p className="text-sm leading-relaxed text-stone-700">{r.sat.text} <Src c={r.sat.cite} /></p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm tabular-nums">
                  <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="py-1.5 pr-3 font-medium">AP</th>{r.ap.years.map((y) => <th key={y} className="pr-3 font-medium">{y}</th>)}</tr></thead>
                  <tbody>
                    <tr className="border-b border-stone-100"><td className="py-1.5 pr-3">Students</td>{r.ap.students.map((v, i) => <td key={i} className="pr-3">{v}</td>)}</tr>
                    <tr className="border-b border-stone-100"><td className="py-1.5 pr-3">Exams</td>{r.ap.exams.map((v, i) => <td key={i} className="pr-3">{v.toLocaleString("en-US")}</td>)}</tr>
                    <tr><td className="py-1.5 pr-3">Scoring 3+</td>{r.ap.pct_3plus.map((v, i) => <td key={i} className="pr-3">{pct(v, 1)}</td>)}</tr>
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-stone-500"><Src c={r.ap.cite} /></p>
            </Frame>

            <Frame icon="Users" kicker="Class size" title={`Average class: ${r.class_sizes.average.at(-1)} students, up from ${r.class_sizes.average[0]} in ${r.class_sizes.years[0]}`}>
              <LineChart title="Average class size" fmt="decimal" points={r.class_sizes.years.map((y, i) => ({ label: String(y), value: r.class_sizes.average[i] }))}
                source="Regional School Committee packet" help={{ what: "Students per class, averaged over every class at Algonquin.", why: "The district reports that class sizes have risen for five years as teaching positions were cut.", lean: "up-bad", upMeans: "bigger classes", downMeans: "smaller classes" }} />
              <p className="mt-2 text-sm leading-relaxed text-stone-700">{r.class_sizes.text} <Src c={r.class_sizes.text_cite} /> <Src c={r.class_sizes.meeting_cite} /></p>
            </Frame>
          </div>
        </div>
      </Section>

      {/* ---------------- strategy ---------------- */}
      <Section id="strategy" title="Strategy and what is under way">
        <div className="grid gap-6 lg:grid-cols-2">
          <Frame icon="Target" kicker="What the Committee funds first" title="Six standing priorities, five new ones for FY28">
            <ul className="space-y-1.5 text-sm text-stone-700">
              {a.strategy.long_standing.map((x) => <li key={x} className="flex gap-2"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-stone-400" />{x}</li>)}
            </ul>
            <ol className="mt-4 space-y-3 border-t border-stone-100 pt-3 text-sm text-stone-700">
              {a.strategy.fy28.map((x, i) => (
                <li key={x.name}><span className="font-medium text-stone-900">{i + 1}. {x.name}.</span> {x.text} <Src c={x.cite} /></li>
              ))}
            </ol>
            <p className="mt-3 text-xs text-stone-500"><Src c={a.strategy.cite} /></p>
          </Frame>

          <div className="space-y-3">
            {a.initiatives.map((x) => (
              <div key={x.name} className="rounded-2xl border border-stone-200 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-base font-semibold text-stone-900">{x.name}</h3>
                  <StatusPill kind={STATUS[x.status].kind}>{STATUS[x.status].label}</StatusPill>
                </div>
                <p className="mt-1 text-sm leading-relaxed text-stone-700">{x.text} <Src c={x.cite} /></p>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* ---------------- building ---------------- */}
      <Section id="building" title="The building">
        <Frame icon="Construction" kicker={`${fy(2028)} to ${fy(2033)} capital plan`} title={`${millions(a.capital.total, 2)} over six years, ${money(a.capital.fy28)} in ${fy(2028)}`}>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-2">
              {Object.entries(a.capital.years).map(([y, v]) => <Bar key={y} value={v} max={Math.max(...Object.values(a.capital.years))} label={fy(Number(y))} />)}
              <p className="pt-1 text-xs text-stone-500">Southborough pays about {pct(a.capital_assessment.sb_pct, 0)} of each year&apos;s assessed share. {a.capital.sb_share_text}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Largest items in the six years</p>
              <ul className="mt-1 space-y-1 text-sm text-stone-700">
                {a.capital.items.map((x) => <li key={x.name}><span className="font-medium">{x.name}</span>, {money(x.amount)}. {x.text}</li>)}
              </ul>
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-stone-500">Long-term projects, not yet funded</p>
              <ul className="mt-1 space-y-1 text-sm text-stone-700">
                {a.capital.long_term.map((x) => <li key={x.name}><span className="font-medium">{x.name}</span>, {money(x.amount)}. {x.text}</li>)}
              </ul>
              <p className="mt-2 text-xs text-stone-500">{a.capital.long_term_note} <Src c={a.capital.cite} /></p>
            </div>
          </div>
        </Frame>
      </Section>

      {/* ---------------- gaps ---------------- */}
      <Section id="gaps" title="What we can't show yet">
        <ul className="space-y-2 text-sm text-stone-700">
          {a.gaps.map((g) => <li key={g} className="flex gap-2"><Icon name="CircleDashed" size={14} className="mt-0.5 shrink-0 text-stone-400" />{g}</li>)}
        </ul>
        <p className="mt-4 text-xs text-stone-500">
          {a.source_note}. Updated {shortDate(a.as_of)}. Key dates for the FY28 budget are in the district&apos;s calendar: <Src c={a.calendar_cite} />
        </p>
      </Section>
    </div>
  );
}
