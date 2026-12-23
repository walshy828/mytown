import Link from "next/link";
import { notFound } from "next/navigation";
import { Help } from "@/components/help";
import { LineChart } from "@/components/line-chart";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { FiveWhy, OneSchoolWeek, SchoolPostsList } from "@/components/school-five";
import { getSchoolFive, getSchoolPosts } from "@/lib/school-news";
import { getView } from "@/lib/view";
import { Icon, StatusPill } from "@/components/visual";
import { Fold, FoldLine } from "@/components/fold";
import { OpenOnHash } from "@/components/open-on-hash";
import { SimpleFoot } from "@/components/view";
import { getTopicScores } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import { CommitteeCard, CommitteesChapter, getCommitteeNews } from "../committees";
import { SectionNav } from "@/components/section-nav";
import { getAlgonquin, getSchoolsPlan, getSchoolTopics, type Algonquin as AlgonquinData } from "@/lib/schools";
import { DESE_DATASETS, getAlgonquinOutcomes, schoolYear } from "@/lib/state-data";
import type { StatusKind } from "@/lib/visual";
import { Bar, Chapter, millions, money, NoSrc, Panel, shortDate, Src, Stat, Versus } from "../parts";
import { DateList, datesAnswer, datesFor, DecidingCard, decidingNow, SchoolHead, StatStrip, todayHere, topicsFor } from "../shared";

export const metadata = { title: "Algonquin Regional High School · Schools" };

const NAV = [
  { id: "now", label: "Right now" }, { id: "committees", label: "Committees" }, { id: "students", label: "Who goes here" }, { id: "money", label: "The money" }, { id: "results", label: "Results" },
  { id: "building", label: "The building" }, { id: "strategy", label: "School's work" }, { id: "next", label: "What's ahead" },
];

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
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-stone-600">
        <span className="inline-flex items-center gap-1.5"><Town t="sb" /><b className="tabular-nums text-stone-900">{sbNote ?? sb.toLocaleString("en-US")}</b></span>
        <span className="inline-flex items-center gap-1.5"><b className="tabular-nums text-stone-900">{nbNote ?? nb.toLocaleString("en-US")}</b><Town t="nb" /></span>
      </div>
    </div>
  );
}

const STATUS: Record<AlgonquinData["initiatives"][number]["status"], { kind: StatusKind; label: string }> = {
  done: { kind: "done", label: "Done" }, underway: { kind: "active", label: "Under way" }, planned: { kind: "open", label: "Planned" },
};

export default function AlgonquinPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Algonquin />
    </Suspense>
  );
}

async function Algonquin() {
  const a = getAlgonquin(), plan = getSchoolsPlan();
  const school = plan?.schools.find((s) => s.id === "algonquin");
  if (!a || !plan || !school) notFound();
  const [view, five, scores, topics, { grad, absence }] = await Promise.all([getView(), getSchoolFive("algonquin"), getTopicScores(), getSchoolTopics(), getAlgonquinOutcomes()]);
  const research = view === "research";
  const Cite = research ? Src : NoSrc;
  const posts = research ? await getSchoolPosts("algonquin") : [];
  const candidates = topicsFor(scores, plan.schools, school).slice(0, 10);
  const [cards, news] = await Promise.all([getTopicCards(candidates.map((x) => x.topic)), getCommitteeNews(plan.schools, school)]);
  const mine = decidingNow(candidates, cards);
  const dates = datesFor(plan.calendar.events, plan.schools, school);

  const e = a.enrollment, t = a.this_year, r = a.results;
  const sbNow = e.sb_total / e.total;
  const lastAssess = a.assessments.at(-1)!;
  const sbOfAssess = (x: AlgonquinData["assessments"][number]) => (x.sb_assessment / (x.sb_assessment + x.nb_assessment)) * 100;
  const peak = Math.max(...a.total_history.map(([, n]) => n));
  const grade9Avg = (k: "nb" | "sb") => (a.grade9.reduce((s, g) => s + g[k] / g[`${k}_expected`], 0) / a.grade9.length) * 100;
  const last9 = a.grade9.at(-1)!;
  const sbBack = a.grade9.at(-2)!;
  const yearsNeeded = a.assessments.slice(-6);
  const g = grad.at(-1), missing = absence.at(-1);
  const pts = (p: { year: number; value: number }[]) => p.map((x) => ({ label: schoolYear(x.year), value: x.value }));
  const mcasNow = r.mcas.years.length - 1;
  const ahead = (["ela", "math", "science"] as const).every((k) => r.mcas[k].arhs[mcasNow] > r.mcas[k].state[mcasNow]);
  const underway = a.initiatives.filter((x) => x.status !== "done"), done = a.initiatives.filter((x) => x.status === "done");

  return (
    <div>
      <OpenOnHash />
      <SchoolHead schools={plan.schools} at="algonquin" name={a.name} line={<>Grades 9-12 · {a.principal}, principal · Shared by Northborough and Southborough</>} />
      <SectionNav items={NAV} />

      <div className="space-y-10 pt-4 [&_.grid>*]:min-w-0">
        {/* ---------------- first screen: the numbers, what is being decided, this week ---------------- */}
        <div id="now" className="scroll-mt-28 space-y-4">
          <StatStrip>
            <Stat icon="Users" label="Students" value={e.total.toLocaleString("en-US")} href="#students" note={<>{e.sb_total} from Southborough</>} />
            <Stat icon="Scale" label="Southborough's share" value={pct(sbNow * 100)} href="#students" note={<>Of students; it sets our part of the bill</>} />
            <Stat icon="Banknote" label={`Southborough pays, ${fy(lastAssess.fy)}`} value={millions(lastAssess.sb_assessment, 2)} href="#money"
              note={<>Of {millions(lastAssess.sb_assessment + lastAssess.nb_assessment, 1)} from both towns</>} />
            <Stat icon="TrendingUp" label={`Next year's budget, ${fy(2028)}`} value={millions(a.fy28.amount, 2)} href="#money" note={<>Recommended, up {pct(a.fy28.pct, 2)}</>} />
            {g && <Stat icon="GraduationCap" label="Graduate in four years" value={pct(g.value)} href="#results" note={<>Class of {g.year}</>} />}
          </StatStrip>
          <div className="grid items-stretch gap-4 lg:grid-cols-12">
            <div className="flex flex-col gap-4 lg:col-span-7 [&>*:last-child]:flex-1">
              {mine.topics.length > 0 && <DecidingCard total={topics.length} cards={cards} next={dates[0]}
                topics={mine.topics.map((x) => ({ topic: x.topic, tag: x.own ? undefined : "district-wide" }))} />}
              <CommitteeCard stories={news.stories} n={mine.headlines} roomy={mine.roomy} short={school.short} next={mine.topics.length ? undefined : dates[0]} />
            </div>
            <OneSchoolWeek className="lg:col-span-5" id="algonquin" short="Algonquin" five={five} />
          </div>
          {research && (
            <Fold sub id="newsletters" title="From the newsletters" gist={`${posts.length} posts in the last 75 days`}>
              {five && five.items.length > 0 && <><h4 className="mb-2 text-sm font-semibold text-stone-900">Why this week&apos;s lines were picked</h4><FiveWhy five={five} /></>}
              <h4 className="mb-2 mt-5 text-sm font-semibold text-stone-900">Every item, newest post first</h4>
              <SchoolPostsList posts={posts} from="/schools/algonquin" />
            </Fold>
          )}
        </div>

        {/* ---------------- the committees ---------------- */}
        <CommitteesChapter news={news} short={"Algonquin"} today={todayHere()} research={research} />

        {/* ---------------- who goes here ---------------- */}
        <Chapter id="students" title="Who goes to Algonquin?"
          answer={<>{e.total.toLocaleString("en-US")} students from two towns, {e.sb_total} of them from Southborough. That share matters: each town pays in proportion to its students,
            so when ours rises, so does our part of the bill.</>}>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel icon="Users" title="Students by town" note={`Counted ${shortDate(e.as_of)}`}>
              <div className="space-y-3">
                <Split nb={e.nb_total} sb={e.sb_total} label="All students" />
              {e.grades.map((g, i) => (
                <Split key={g} nb={e.nb[i]} sb={e.sb[i]} label={g === "Post-grad" ? <>Post-graduate program <Help label="About the post-grad program">A program for students through age 22.</Help></> : `Grade ${g}`} />
              ))}
              </div>
              {research && <p className="mt-3 text-xs text-stone-500">{e.other} more student has no town listed. {e.note} <Src c={e.cite} /></p>}
            </Panel>
            <Panel icon="Scale" title="Southborough's share over the years"
              note={<>One point of share is roughly {money(lastAssess.sb_assessment / lastAssess.sb_pct)} a year</>}>
              <LineChart title="Southborough's share of Algonquin students" subtitle="October 1 count, by the fiscal year it sets" fmt="pct"
                points={a.share_history.map((x) => ({ label: fy(x.fy), value: x.sb }))} source="Regional FY27 budget book"
                help={{ what: "The part of Algonquin's students who live in Southborough, counted each October 1. It sets each town's share of the next year's assessment.", why: "When Southborough's share rises while the budget is flat, the town pays more even though nothing else changed.", lean: "up-bad" }} />
              <p className="mt-2 text-xs text-stone-500"><Cite c={a.share_history_cite} /></p>
            </Panel>
          </div>
          <div className="mt-3">
            <Fold sub id="grade9" open={research} title="How many eighth-graders go on to Algonquin" gist={`${pct(grade9Avg("sb"), 0)} of Southborough's, ${pct(grade9Avg("nb"), 0)} of Northborough's`}>
              <div className="max-w-3xl">
            <div className="space-y-2">
              <Bar value={grade9Avg("sb")} max={100} label={<span className="flex items-center gap-1.5"><Town t="sb" />average</span>} note={pct(grade9Avg("sb"))} />
              <Bar value={grade9Avg("nb")} max={100} tone="muted" label={<span className="flex items-center gap-1.5"><Town t="nb" />average</span>} note={pct(grade9Avg("nb"))} />
              <Bar value={(last9.sb / last9.sb_expected) * 100} max={100} label={<span className="flex items-center gap-1.5"><Town t="sb" />{last9.year}</span>} note={pct((last9.sb / last9.sb_expected) * 100)} />
              <Bar value={(last9.nb / last9.nb_expected) * 100} max={100} tone="muted" label={<span className="flex items-center gap-1.5"><Town t="nb" />{last9.year}</span>} note={pct((last9.nb / last9.nb_expected) * 100)} />
            </div>
            <p className="mt-3 text-sm leading-relaxed text-stone-700">{a.grade9_text}</p>
            <p className="mt-1 text-xs text-stone-500">In {last9.year}, {last9.sb} of an expected {last9.sb_expected} Southborough students started ninth grade ({sbBack.sb} of {sbBack.sb_expected} the year before). <Cite c={a.grade9_cite} /></p>
              </div>
            </Fold>
            <Fold sub id="forecast" open={research} title="Student numbers, past and forecast" gist={`Peak ${peak.toLocaleString("en-US")}, now ${e.total.toLocaleString("en-US")}`}>
              <div className="max-w-3xl">
            <LineChart title="Algonquin students, grades 9-12 (both towns)" subtitle={`Peak ${peak.toLocaleString("en-US")}; forecast after ${a.total_history.at(-1)![0]}`} fmt="num"
              points={[...a.total_history, ...a.total_projected].map(([y, n]) => ({ label: `${y}-${String(y + 1).slice(2)}`, value: n }))}
              source="NESDEC enrollment forecast, Oct 2026"
              help={{ what: "Students in grades 9-12 from both towns. The forecaster is the New England School Development Council; years 1-3 are the most reliable.", why: "Enrollment sets the town shares and the class sizes the school can offer.", lean: "neutral" }} />
            <p className="mt-3 text-sm leading-relaxed text-stone-700">{a.k12_text} <Cite c={a.k12_cite} /></p>
            <p className="mt-1 text-xs text-stone-500">{a.total_note} <Cite c={a.total_projection_cite} /></p>
              </div>
            </Fold>
            <Fold sub id="about" title="How the school is run" gist="One regional committee, two towns">
              <p className="max-w-3xl text-sm leading-relaxed text-stone-700">{a.about}</p>
            </Fold>
          </div>
        </Chapter>

        {/* ---------------- the money ---------------- */}
        <Chapter id="money" title="What does Southborough pay?"
          answer={<>{millions(lastAssess.sb_assessment, 2)} in {fy(lastAssess.fy)}, {pct(sbOfAssess(lastAssess))} of what the two towns pay together. For {fy(2028)} the recommended school
            budget is up {pct(a.fy28.pct, 2)}, or {money(a.fy28.increase)}.</>}>
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
            <LineChart title="Southborough's assessment" subtitle="Operating, under the levy limit" fmt="usd"
              points={a.assessments.map((x) => ({ label: fy(x.fy), value: x.sb_assessment }))} source="Regional FY27 budget book"
              help={{ what: "What Southborough pays toward the regional high school's operating budget, before the building debt that is voted separately.", why: "It is one of the largest lines in the town budget and grows with the school's budget and Southborough's share of students.", lean: "up-bad" }} />
            </div>
            <Panel icon="TrendingUp" title={`What drives ${fy(2028)}`} note={`Biggest increases over ${fy(2027)}`}>
            <div className="mt-4 space-y-2">
              {a.fy28.drivers.map((d) => (
                <Bar key={d.name} tone="muted" value={d.fy28 - d.fy27} max={Math.max(...a.fy28.drivers.map((x) => x.fy28 - x.fy27))}
                  label={d.name} note={`+${money(d.fy28 - d.fy27)} (${pct(d.pct)})`} />
              ))}
            </div>
              <p className="mt-3 text-xs text-stone-500"><Cite c={a.fy28.drivers_cite} /></p>
              {research && <p className="mt-2 text-sm leading-relaxed text-stone-700">{a.fy28.offset.text} <Src c={a.fy28.offset.cite} /></p>}
              <p className="mt-3 text-sm"><Link href="/topics/regional-school-budget" className="text-[var(--brand)] hover:underline">Follow the regional budget →</Link></p>
            </Panel>
          </div>
          <div className="mt-3">
            <Fold sub id="assessments" open={research} title="What each town paid, year by year" gist={`Southborough ${pct(sbOfAssess(yearsNeeded[0]))} in ${fy(yearsNeeded[0].fy)}, ${pct(sbOfAssess(lastAssess))} in ${fy(lastAssess.fy)}`}>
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
            <p className="mt-3 text-xs text-stone-500">{a.assessment_note} <Cite c={a.assessments_cite} /></p>
            <p className="mt-2 text-sm leading-relaxed text-stone-700">{a.fy27_assessment.text} <Cite c={a.fy27_assessment.cite} /></p>
              <p className="mt-3 max-w-3xl text-sm leading-relaxed text-stone-700">{a.assessment_outlook}</p>
              <div className="mt-5 max-w-3xl">
              <Split nb={a.capital_assessment.nb} sb={a.capital_assessment.sb} nbNote={money(a.capital_assessment.nb)} sbNote={money(a.capital_assessment.sb)}
                label={`${fy(a.capital_assessment.fy)} capital assessment, ${money(a.capital_assessment.total)}`} />
              <p className="mt-2 text-xs text-stone-500"><Cite c={a.capital_assessment.cite} /></p>
              </div>
            </Fold>
            <Fold sub id="this-year" open={research} title={`This year, ${fy(2027)}: is spending on track?`} gist={`${money(t.left)} left of ${millions(t.budget, 1)}`}>
              <div className="max-w-3xl">
            <div className="space-y-2">
              <Bar value={t.spent} part={t.committed} max={t.budget} label="Spent, and committed" note={`${money(t.spent)} spent`} />
              <Bar value={t.regular.budget - t.regular.left} max={t.regular.budget} label={`Regular education: ${millions(t.regular.budget, 1)} budget, spent and committed`} note={`${money(t.regular.left)} left`} />
              <Bar value={t.sped.budget} max={t.sped.budget} label={`Special education: ${millions(t.sped.budget, 1)} budget, spent and committed`} note={<span className="inline-flex items-center justify-end gap-1 text-red-800"><Icon name="TriangleAlert" size={12} />{money(Math.abs(t.sped.left))} over</span>} />
            </div>
            <p className="mt-3 text-sm leading-relaxed text-stone-700">{t.sped_text} <Cite c={t.cite} /></p>
            <p className="mt-2 text-sm leading-relaxed text-stone-700">{t.memo} <Cite c={t.memo_cite} /></p>
            <p className="mt-2 text-sm leading-relaxed text-stone-700">{t.revenue} <Cite c={t.revenue_cite} /></p>
            <p className="mt-2 text-sm leading-relaxed text-stone-700">{t.grants.text} <Cite c={t.grants.cite} /></p>
              </div>
            </Fold>
            <Fold sub id="budgets" open={research} title="How the budget has grown" gist={a.budget_history.slice(-3).map((b) => `${fy(b.fy)} +${pct(b.pct, 1)}`).join(", ")}>
              <ul className="max-w-3xl divide-y divide-stone-100 text-sm tabular-nums">
                {a.budget_history.map((b) => <li key={b.fy} className="flex justify-between gap-3 py-1.5"><span>{fy(b.fy)}{b.proposed ? " (recommended)" : ""}</span><span>{millions(b.amount, 2)} <span className="text-stone-500">+{pct(b.pct, 2)}</span></span></li>)}
              </ul>
              <p className="mt-2 text-xs text-stone-500"><Cite c={a.budget_history_cite} /></p>
            </Fold>
          </div>
        </Chapter>

        {/* ---------------- results ---------------- */}
        <Chapter id="results" title="How are students doing?"
          answer={<>{ahead ? "Tenth-graders score well above the state in English, math and science." : "Tenth-graders' scores are mixed against the state."}{" "}
            {g && <>{pct(g.value)} of students graduate in four years. </>}The average class has {r.class_sizes.average.at(-1)} students, {r.class_sizes.average.at(-1)! > r.class_sizes.average[0] ? "up" : "down"} from {r.class_sizes.average[0]} in {r.class_sizes.years[0]}.</>}>
          <div className="grid gap-3 md:grid-cols-3">
            {(["ela", "math", "science"] as const).map((k) => (
              <Versus key={k} name="Algonquin" icon={k === "ela" ? "BookOpen" : k === "math" ? "Calculator" : "Sprout"} label={k === "ela" ? "English" : k === "math" ? "Math" : "Science"}
                year={String(r.mcas.years[mcasNow])} home={r.mcas[k].arhs[mcasNow]} state={r.mcas[k].state[mcasNow]} fmt={(n) => pct(n, 0)} rank="Grade 10 meeting expectations (MCAS)" />
            ))}
          </div>
          <div className="mt-3">
            <Fold sub id="mcas" open={research} title="Test scores over time" gist={`English ${r.mcas.ela.arhs.map((v) => `${v}%`).join(", ")}`}>
              <table className="w-full max-w-xl text-sm tabular-nums">
                <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="py-1.5 pr-3 font-medium">Algonquin</th>{r.mcas.years.map((y) => <th key={y} className="pr-3 text-right font-medium">{y}</th>)}</tr></thead>
                <tbody>{(["ela", "math", "science"] as const).map((k) => (
                  <tr key={k} className="border-b border-stone-100"><td className="py-1.5 pr-3">{k === "ela" ? "English" : k === "math" ? "Math" : "Science"}</td>{r.mcas[k].arhs.map((v, j) => <td key={j} className="pr-3 text-right">{v}%</td>)}</tr>
                ))}</tbody>
              </table>
              <p className="mt-3 max-w-3xl text-sm leading-relaxed text-stone-700">{r.mcas_text} <Cite c={r.cite} /></p>
            </Fold>
            {(grad.length > 1 || absence.length > 1) && (
              <Fold sub id="outcomes" open={research} title="Graduation and attendance" gist={missing ? `${pct(missing.value)} miss a lot of school` : undefined}>
        <div className="grid gap-6 md:grid-cols-2 [&>*]:min-w-0">
          {grad.length > 1 && <LineChart title="Four-year graduation rate" subtitle="Students who graduate within four years of starting 9th grade" points={pts(grad)} fmt="pct"
            source={research ? DESE_DATASETS.graduation.name : undefined}
            help={{ what: "The state's four-year adjusted cohort rate: of the students who started 9th grade together (adjusted for those who move in or out), the share who earned a diploma within four years. Both towns' students are included.", why: "It is the clearest single measure of whether the high school gets students to a diploma.", lean: "neutral" }} />}
          {absence.length > 1 && <LineChart title="Students who miss a lot of school" subtitle="Share of Algonquin students absent 10% or more of the school year" points={pts(absence)} fmt="pct" zeroBased
            source={research ? DESE_DATASETS.absence.name : undefined}
            help={{ what: "Chronic absence means missing 10% or more of the days a student was enrolled, for any reason, excused or not.", why: "Students who miss that much fall behind more often, and the state tracks it as an early warning.", lean: "up-bad", upMeans: "more students missing school", downMeans: "fewer students missing school" }} />}
        </div>
                {research && (
          <p className="mt-2 text-xs text-stone-500">Source: <a className="underline" href={DESE_DATASETS.graduation.url} target="_blank" rel="noreferrer">{DESE_DATASETS.graduation.name}</a>;{" "}
            <a className="underline" href={DESE_DATASETS.absence.url} target="_blank" rel="noreferrer">{DESE_DATASETS.absence.name}</a>. Regional district (Northborough and Southborough), all students.</p>
                )}
              </Fold>
            )}
            <Fold sub id="sat" open={research} title="SAT and AP exams" gist={`Average SAT ${r.sat.arhs}; ${pct(r.ap.pct_3plus.at(-1)!, 0)} of AP students score 3 or more`}>
              <div className="max-w-3xl">
              <p className="text-sm leading-relaxed text-stone-700">{r.sat.text} <Cite c={r.sat.cite} /></p>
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
              <p className="mt-2 text-xs text-stone-500"><Cite c={r.ap.cite} /></p>
              </div>
            </Fold>
            <Fold sub id="class-size" open={research} title="Class size" gist={`${r.class_sizes.average[0]} in ${r.class_sizes.years[0]}, ${r.class_sizes.average.at(-1)} in ${r.class_sizes.years.at(-1)}`}>
              <div className="max-w-3xl">
              <LineChart title="Average class size" fmt="decimal" points={r.class_sizes.years.map((y, i) => ({ label: String(y), value: r.class_sizes.average[i] }))}
                source="Regional School Committee packet" help={{ what: "Students per class, averaged over every class at Algonquin.", why: "The district reports that class sizes have risen for five years as teaching positions were cut.", lean: "up-bad", upMeans: "bigger classes", downMeans: "smaller classes" }} />
              <p className="mt-2 text-sm leading-relaxed text-stone-700">{r.class_sizes.text} <Cite c={r.class_sizes.text_cite} /> <Cite c={r.class_sizes.meeting_cite} /></p>
              </div>
            </Fold>
          </div>
        </Chapter>

        {/* ---------------- the building ---------------- */}
        <Chapter id="building" title="What does the building need?"
          answer={<>{millions(a.capital.total, 2)} of work over six years, {money(a.capital.fy28)} of it in {fy(2028)}. Southborough pays about {pct(a.capital_assessment.sb_pct, 0)} of the towns&apos; part.
            {a.capital.long_term.length ? " Bigger projects are listed but have no money behind them yet." : ""}</>}>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel icon="Construction" title="Six-year plan, by year">
              <div className="space-y-2">
              {Object.entries(a.capital.years).map(([y, v]) => <Bar key={y} value={v} max={Math.max(...Object.values(a.capital.years))} label={fy(Number(y))} />)}
              </div>
              {research && <p className="mt-3 text-xs text-stone-500">{a.capital.sb_share_text} <Src c={a.capital.cite} /></p>}
            </Panel>
            <Panel icon="Hammer" title="Largest items in the plan">
              <ul className="divide-y divide-stone-100 text-sm">
                {a.capital.items.map((x) => <li key={x.name} className="flex items-baseline justify-between gap-3 py-1.5"><span className="text-stone-800">{x.name}{research && x.text ? <span className="block text-xs text-stone-500">{x.text}</span> : null}</span><span className="shrink-0 tabular-nums text-stone-900">{money(x.amount)}</span></li>)}
              </ul>
            </Panel>
          </div>
          <div className="mt-3">
            <Fold sub id="long-term" open={research} title="Long-term projects with no funding yet" gist={`${a.capital.long_term.length} projects, ${millions(a.capital.long_term.reduce((n, x) => n + x.amount, 0), 1)}`}>
              <div className="max-w-3xl">
              <ul className="mt-1 space-y-1 text-sm text-stone-700">
                {a.capital.long_term.map((x) => <li key={x.name}><span className="font-medium">{x.name}</span>, {money(x.amount)}. {x.text}</li>)}
              </ul>
              <p className="mt-2 text-xs text-stone-500">{a.capital.long_term_note} <Cite c={a.capital.cite} /></p>
              </div>
            </Fold>
          </div>
        </Chapter>

        {/* ---------------- what the school is working on ---------------- */}
        <Chapter id="strategy" title="What is the school working on?"
          answer={<>{underway.length} efforts are planned or under way and {done.length} finished recently. Open one to read where it stands.</>}>
          <ul className="grid gap-x-8 rounded-2xl border border-stone-200 bg-white px-4 py-2 md:px-5 lg:grid-cols-2">
            {[...underway, ...done].map((x) => (
              <li key={x.name} className="border-b border-stone-100 py-2 last:border-0">
                <FoldLine open={research} line={<span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium text-stone-900">{x.name}</span><StatusPill kind={STATUS[x.status].kind}>{STATUS[x.status].label}</StatusPill></span>}>
                  <p className="text-sm leading-relaxed text-stone-700">{x.text} <Cite c={x.cite} /></p>
                </FoldLine>
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <Fold sub id="priorities" title="What the Committee funds first" gist={`${a.strategy.long_standing.length} standing priorities, ${a.strategy.fy28.length} new for ${fy(2028)}`}>
              <div className="max-w-3xl">
            <ul className="space-y-1.5 text-sm text-stone-700">
              {a.strategy.long_standing.map((x) => <li key={x} className="flex gap-2"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-stone-400" />{x}</li>)}
            </ul>
            <ol className="mt-4 space-y-3 border-t border-stone-100 pt-3 text-sm text-stone-700">
              {a.strategy.fy28.map((x, i) => (
                <li key={x.name}><span className="font-medium text-stone-900">{i + 1}. {x.name}.</span> {x.text} <Cite c={x.cite} /></li>
              ))}
            </ol>
            <p className="mt-3 text-xs text-stone-500"><Cite c={a.strategy.cite} /></p>
              </div>
            </Fold>
          </div>
        </Chapter>

        {/* ---------------- what's ahead ---------------- */}
        <Chapter id="next" title="What happens next?"
          answer={<>{datesAnswer(dates, school.short)} The Regional School Committee sets the budget and each town&apos;s bill; Town Meeting in each town votes its share.</>}>
          {dates.length > 0 && (
            <Panel icon="CalendarDays" title="Dates to know">
              <DateList events={dates} research={research} />
              <p className="mt-2 text-xs text-stone-500"><Cite c={a.calendar_cite}>{fy(2028)} budget calendar</Cite></p>
            </Panel>
          )}
          <p className="mt-3 text-sm"><Link href="/schools#people" className="text-[var(--brand)] hover:underline">Who decides about the schools →</Link></p>
        </Chapter>

        {research && (
          <Fold id="gaps" title="What we can't show yet" gist={`Updated ${shortDate(a.as_of)}`}>
            <ul className="space-y-2 text-sm text-stone-700">
              {a.gaps.map((x) => <li key={x} className="flex gap-2"><Icon name="CircleDashed" size={14} className="mt-0.5 shrink-0 text-stone-400" />{x}</li>)}
            </ul>
            <p className="mt-4 text-xs text-stone-500">{a.source_note}.</p>
          </Fold>
        )}
        <SimpleFoot research={research} />
      </div>
    </div>
  );
}
