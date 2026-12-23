import Link from "next/link";
import { More } from "@/components/more";
import { Fold } from "@/components/fold";
import { MySchoolsPicker } from "@/components/my-schools";
import { OpenOnHash } from "@/components/open-on-hash";
import { SchoolWeek } from "@/components/school-five";
import { SimpleFoot } from "@/components/view";
import { getAllFives, mergeFives } from "@/lib/school-news";
import { Suspense } from "react";
import { IndexChart, LineChart } from "@/components/charts";
import { Help, Term } from "@/components/help";
import { Rich } from "@/components/rich";
import { Empty, Loading, PageHeader } from "@/components/ui";
import { BodyIcon, BodyName, Icon, StatusPill } from "@/components/visual";
import { getDistrictEnrollment } from "@/lib/about";
import { getSchoolStats } from "@/lib/dashboard";
import {
  getAccountability, getAlgonquin, getDese, getSchoolFiscal, getSchoolMeetings, getSchoolRosters, getSchoolSiteSpend, getSchoolsPlan,
  getSchoolTopics, PEERS, proposalHref, rankOf, STATE, valueFor, yearsOf, type DeseSeries, type SchoolsPlan, type YearValue,
} from "@/lib/schools";
import { FOLLOWABLE_SCHOOLS, getMySchools, getView } from "@/lib/view";
import { getTopicScores } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import { Bar, Chapter, Column, millions, money, NoSrc, Panel, shortDate, Src, Stat, targetFor, Versus } from "./parts";
import { DateList, day, DecidingCard, decidingNow, decidingTopics, NearyOptions, ROLES, SchoolHead, SITE, STAT_NAME, todayHere } from "./shared";
import { CommitteeCard, CommitteesChapter, getCommitteeNews } from "./committees";
import { SectionNav } from "@/components/section-nav";
import { EditorPlaced } from "@/components/editor-placed";
import { getStudentsDoing, studentsFinding } from "@/lib/state-data";
import { StudentsDoingBody } from "./students-doing";

export const metadata = { title: "Schools" };

export default function SchoolsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Schools />
    </Suspense>
  );
}

const fy = (y: number) => `FY${String(y).slice(2)}`;
const pct = (n: number, d = 0) => `${n.toFixed(d)}%`;
const ord = (n: number) => `${n}${["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;
const last = (s?: YearValue[]) => s?.at(-1);
const at = (s: YearValue[] | undefined, y: number) => s?.find((p) => p.fy === y)?.value;
const SECTIONS = [
  { id: "now", label: "Right now" }, { id: "committees", label: "Committees" }, { id: "schools", label: "The schools" }, { id: "money", label: "The money" }, { id: "results", label: "Results" },
  { id: "buildings", label: "Buildings" }, { id: "next", label: "What's ahead" }, { id: "people", label: "Who decides" },
];
async function Schools() {
  const plan = getSchoolsPlan();
  const [view, fiscal, stats, enroll, sites, rosters, topics, meetings, ppx, pupils, salary, ratio, teachers, elaMe, mathMe, elaN, mathN, accountability] = await Promise.all([
    getView(), getSchoolFiscal(), getSchoolStats(), getDistrictEnrollment(), getSchoolSiteSpend(), getSchoolRosters(), getSchoolTopics(), getSchoolMeetings(),
    getDese("ppx_total"), getDese("pupil_fte"), getDese("teacher_avg_salary"), getDese("student_teacher_ratio"), getDese("teachers_fte"),
    getDese("mcas_me_pct", "ELA"), getDese("mcas_me_pct", "MATH"), getDese("mcas_students", "ELA"), getDese("mcas_students", "MATH"),
    getAccountability(["Southborough", "Northboro-Southboro"]),
  ]);
  const [fives, mine, doing, scores] = await Promise.all([getAllFives(), getMySchools(), getStudentsDoing(), getTopicScores()]);
  // The school topics the boards are working on hardest, with the same last / next facts Home and /topics show.
  const candidates = decidingTopics(scores).slice(0, 10);
  const [cards, news] = await Promise.all([getTopicCards(candidates), getCommitteeNews(plan?.schools ?? [])]);
  const deciding = decidingNow(candidates.map((topic) => ({ topic })), cards);
  const followable = FOLLOWABLE_SCHOOLS.map((id) => plan?.schools.find((s) => s.id === id)).filter((s) => s != null);
  const names = Object.fromEntries(followable.filter((s) => mine.includes(s.id)).map((s) => [s.id, s.short]));
  const yourFive = mine.length ? mergeFives(fives, mine) : [];
  const research = view === "research";
  const Cite = research ? Src : NoSrc;
  if (!plan) {
    return (
      <div>
        <PageHeader title="Schools" />
        <Empty>The schools plan file has not been built yet. Run <code>python -m towndigest.schools</code> in the worker.</Empty>
      </div>
    );
  }

  // ---------- the share of the town budget ----------
  const edu = fiscal.get("budget-by-function:education"), grand = fiscal.get("budget-by-function:grand-total");
  const shareSeries = (edu ?? []).flatMap((p) => { const g = at(grand, p.fy); return g ? [{ label: fy(p.fy), value: (p.value / g) * 100 }] : []; });
  const shareNow = shareSeries.at(-1);
  const shareYear = last(edu)?.fy;
  const shareProposed = !!last(edu)?.proposed;
  const allIn = fiscal.get("budget-recap:total-school"), allTotal = fiscal.get("budget-recap:total-expenditures");
  const allInNow = shareYear ? at(allIn, shareYear) : undefined, allTotalNow = shareYear ? at(allTotal, shareYear) : undefined;
  const k8Line = fiscal.get("budget-line:education:southborough-schools"), algonquin = fiscal.get("budget-line:education:algonquin");
  const assabet = fiscal.get("budget-line:education:assabet");
  const benefits = fiscal.get("budget-recap:school-employee-benefits"), schoolDebt = fiscal.get("budget-recap:school-debt-and-interest");
  const pieces = shareYear ? [
    { label: "Southborough K-8 schools", v: at(k8Line, shareYear) },
    { label: "Algonquin Regional High School (Southborough's share)", v: at(algonquin, shareYear) },
    { label: "Benefits for school employees (paid in the town budget)", v: at(benefits, shareYear) },
    { label: "Assabet Valley vocational school", v: at(assabet, shareYear) },
    { label: "School building debt", v: at(schoolDebt, shareYear) },
  ].filter((x): x is { label: string; v: number } => !!x.v) : [];
  const piecesMax = Math.max(...pieces.map((p) => p.v), 1);

  // ---------- students and staff ----------
  const cs = plan.class_sizes;
  const preschool = cs.schools.reduce((t, s) => t + (s.preschool ?? 0), 0);
  // The same October 1 count as Algonquin's own page, else the budget book's older one.
  const oct1 = getAlgonquin()?.enrollment;
  const algonquinSb = oct1 ? { fy: Number(oct1.as_of.slice(0, 4)) + 1, v: oct1.sb_total } : [...stats].filter(([k]) => k.startsWith("enrollment|") && k.endsWith("|Algonquin (Southborough students)|")).map(([k, v]) => ({ fy: Number(k.split("|")[1]), v })).sort((a, b) => a.fy - b.fy).at(-1);
  const fteYear = Math.max(0, ...[...stats.keys()].filter((k) => k.startsWith("fte|")).map((k) => Number(k.split("|")[1])));
  const fteOf = (school: string, role?: string) => (role ? [role] : ROLES).reduce((t, r) => t + (stats.get(`fte|${fteYear}|${school}|${r}`) ?? 0), 0);
  const fteK8 = Object.values(STAT_NAME).reduce((t, s) => t + fteOf(s), 0);
  const teachersK8 = Object.values(STAT_NAME).reduce((t, s) => t + fteOf(s, "K-5 teachers") + fteOf(s, "Grades 6-8 academic teachers"), 0);
  const siteYear = Math.max(0, ...[...sites.keys()].filter((y) => y <= plan.current_year.fiscal_year));
  const siteSpend = sites.get(siteYear) ?? new Map<string, number>();

  // ---------- state comparisons ----------
  const ppxRank = rankOf(ppx, "Southborough", undefined, pupils, 500);
  const elaRank = rankOf(elaMe, "Southborough", undefined, elaN, 200);
  const mathRank = rankOf(mathMe, "Southborough", undefined, mathN, 200);
  const salaryRank = rankOf(salary, "Southborough");
  const ratioYear = Math.max(...ratio.keys());
  const acc = accountability.find((a) => a.district === "Southborough");
  const accRegional = accountability.find((a) => a.district === "Northboro-Southboro" && a.year === acc?.year);

  const ny = plan.next_year, cy = plan.current_year, lt = plan.long_term;
  const oneTime = ny.offsets.items.filter((o) => o.one_time).reduce((t, o) => t + o.amount, 0);
  const today = todayHere();
  const upcoming = plan.calendar.events.filter((e) => e.date >= today);


  // ---------- the schools, side by side ----------
  const gradeRows = cs.schools.flatMap((s) => s.grades.map((g) => {
    const size = g.n / g.t, target = targetFor(cs.targets, String(g.g));
    return { school: plan.schools.find((x) => x.id === s.school)?.short ?? s.school, g: String(g.g), n: g.n, t: g.t, size, target, over: !!target && size > target.hi };
  }));
  const gradesOver = gradeRows.filter((g) => g.over);
  const schoolRows = plan.schools.map((s) => {
    const c = cs.schools.find((x) => x.school === s.id), stat = STAT_NAME[s.id];
    return {
      s, c, students: c ? c.pupils + (c.preschool ?? 0) : undefined,
      site: SITE[s.id] ? siteSpend.get(SITE[s.id]) : undefined,
      staff: stat ? fteOf(stat) : 0,
      swd: stat ? [...stats].filter(([k]) => k.startsWith("swd|") && k.endsWith(`|${stat}|`)).sort().at(-1)?.[1] : undefined,
      capital: lt.capital_plan.by_school.find((b) => b.school === s.id),
      projects: cy.projects.items.filter((p) => p.name.toLowerCase().includes(s.short.toLowerCase())),
    };
  });
  const nearyPlan = lt.capital_plan.by_school.find((b) => b.school === "neary")?.total ?? 0;
  const nearyCosts = lt.neary.options.map((o) => o.amount);
  const requested = ny.stages.find((x) => x.amount);
  const chair = rosters.find((r) => /^School Committee$/i.test(r.board) && /^chair/i.test(r.role ?? ""));
  const finding = doing ? studentsFinding(doing) : null;
  const salaryNote = elaRank && mathRank ? `Reading ranks ${ord(elaRank.rank)} of ${elaRank.of} districts and math ${ord(mathRank.rank)} of ${mathRank.of}.` : "";

  return (
    <div>
      <OpenOnHash />
      <SchoolHead schools={plan.schools} at={null} />
      {/* Beside the content, not inside a block of it: a sticky row only sticks while its own parent is on screen. */}
      <SectionNav items={SECTIONS} />

      <div className="space-y-10 pt-4">
        {/* ---------------- first screen: the numbers, what is being decided, this week ---------------- */}
        <div id="now" className="scroll-mt-28 space-y-4">
          <div id="glance" className="grid scroll-mt-28 grid-cols-2 gap-px overflow-hidden rounded-2xl border border-stone-200 bg-stone-200 shadow-sm lg:grid-cols-[1fr_1fr_1.15fr_1fr_1fr]">
            <Stat icon="Users" label="Students" value={(cs.total_k8 + preschool).toLocaleString("en-US")} href="#schools"
              note={<>PreK-8{algonquinSb ? `, plus ${algonquinSb.v} at Algonquin` : ""}</>} />
            {shareNow && <Stat icon="PiggyBank" label="Share of budget" value={pct(shareNow.value)} href="#money"
              note={<>{shareYear ? fy(shareYear) : ""}{shareProposed ? " as proposed" : " operating budget"}</>} />}
            <div className="max-lg:order-last max-lg:col-span-2"><Stat icon="Banknote" label={`Next year's K-8 budget, ${fy(ny.fiscal_year)}`} value={millions(ny.recommended)} href="#money"
              note={<>Recommended, up {pct(ny.increase_pct, 2)} from {millions(cy.appropriated)}</>} /></div>
            {ppxRank && <Stat icon="Calculator" label="Spent per student" value={money(ppxRank.value)} href="#results"
              note={<>State {money(ppxRank.state ?? 0)}, {fy(ppxRank.year)}</>} />}
            {elaRank && <Stat icon="BookOpen" label="Reading scores" value={pct(elaRank.value)} href="#results"
              note={<>Grades 3-8; state {pct(elaRank.state ?? 0)}</>} />}
          </div>
          <div className="grid items-stretch gap-4 lg:grid-cols-12 [&>*]:min-w-0">
            <div className="flex flex-col gap-4 lg:col-span-7 [&>*:last-child]:flex-1">
              {deciding.topics.length > 0 && <DecidingCard topics={deciding.topics} cards={cards} next={upcoming[0]} total={topics.length} />}
              <CommitteeCard stories={news.stories} n={deciding.headlines} roomy={deciding.roomy} next={deciding.topics.length ? undefined : upcoming[0]} />
            </div>
            <SchoolWeek className="lg:col-span-5" schools={plan.schools} fives={fives} mine={mine} yours={yourFive} names={names} research={research}
              picker={<div className="space-y-1.5 pt-1.5">
                <MySchoolsPicker schools={followable} picked={mine} />
                <p className="text-xs text-stone-500">Saved in this browser only, no account.{" "}
                  {mine.length > 0 && <>Feeds for a reader app: {mine.map((id, i) => (
                    <span key={id}>{i ? ", " : ""}<a href={`/schools/feed/${id}`} className="text-[var(--brand)] underline">{names[id]}</a></span>
                  ))}.</>}</p>
              </div>} />
          </div>
        </div>

      {/* ---------------- the committees ---------------- */}
      <CommitteesChapter news={news} today={today} research={research}>
        <Fold sub id="meetings" title="Recent and upcoming school meetings" gist={meetings.length ? `Latest: ${meetings.filter((m) => m.date <= today)[0]?.board ?? meetings[0].board}` : undefined}>
          {meetings.length ? (
            <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white text-sm">
              {meetings.slice(0, 10).map((m) => (
                <li key={m.id} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tabular-nums text-stone-500">{shortDate(m.date)}</span>
                    <Link href={`/meetings/${m.id}`} className="inline-flex items-center gap-1.5 font-medium hover:underline"><BodyIcon slug={m.board_slug} name={m.board} />{m.board}</Link>
                    {m.date > today && <StatusPill kind="active">Upcoming</StatusPill>}
                  </div>
                  {m.headline && <p className="mt-0.5 text-stone-600">{m.headline}</p>}
                </li>
              ))}
            </ul>
          ) : <Empty>No school meetings in the last few weeks.</Empty>}
        </Fold>
      </CommitteesChapter>

      {/* ---------------- the schools ---------------- */}
      <Chapter id="schools" title="Which schools do we have?"
        answer={<>Four town schools, each covering two or three grades, so every child moves through all of them. Then Algonquin, the high
          school shared with Northborough. {gradesOver.length === 0 ? "Average class sizes are within the district's targets in every grade."
            : `Average class size is above the district's target in ${gradesOver.length} of ${gradeRows.length} grades.`}</>}>
        <ol className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
          {schoolRows.map(({ s, c, students, site, staff, swd, capital, projects }) => (
            <li key={s.id} className="relative grid gap-x-5 gap-y-1.5 border-b border-stone-100 px-4 py-3 transition-colors last:border-0 hover:bg-stone-50 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.5fr)_1rem] md:items-center md:px-5">
              <div className="min-w-0">
                <h3 className="flex items-baseline gap-2 font-semibold text-stone-900">
                  <Link href={`/schools/${s.id}`} className="after:absolute after:inset-0 hover:underline">{s.regional ? s.name : `${s.short} School`}</Link></h3>
                <p className="text-sm text-stone-600">Grades {s.grades}{s.principal ? ` · ${s.principal}, principal` : ""}</p>
              </div>
              <p className="text-sm text-stone-700">
                {students ? <><span className="font-semibold tabular-nums text-stone-900">{students}</span> students{c && <> · <span className="font-semibold tabular-nums text-stone-900">{c.ratio.toFixed(1)}</span> per class</>}</>
                  : s.regional && algonquinSb ? <><span className="font-semibold tabular-nums text-stone-900">{algonquinSb.v}</span> from Southborough ({fy(algonquinSb.fy)})</> : null}
                {research && site && students ? <span className="block text-xs text-stone-500">{millions(site, 2)} charged to the building, {money(site / students)} per student ({fy(siteYear)})</span> : null}
                {research && staff > 0 && <span className="block text-xs text-stone-500">{staff.toFixed(1)} staff ({fy(fteYear)}){swd ? `, ${swd} students with disabilities` : ""}</span>}
                {s.regional && algonquin && <span className="block text-xs text-stone-500">Southborough pays {millions(last(algonquin)?.value ?? 0, 2)} ({fy(last(algonquin)?.fy ?? 0)})</span>}
              </p>
              <div className="space-y-0.5 text-sm text-stone-600">
                {projects.map((p) => <p key={p.name} className="flex items-start gap-1.5"><Icon name={p.status === "done" ? "Check" : "ArrowRight"} size={14} className="mt-[3px] shrink-0 text-stone-500" />{p.name}: {p.status === "done" ? "done" : "under way"}</p>)}
                {capital && <p className="flex items-start gap-1.5"><Icon name="Construction" size={14} className="mt-[3px] shrink-0 text-stone-500" /><span>{millions(capital.total, 1)} of building work in the ten-year plan{research ? `. ${capital.text}` : ""}</span></p>}
              </div>
              <Icon name="ChevronRight" size={16} className="hidden text-stone-400 md:block" />
            </li>
          ))}
        </ol>
        {research && <p className="mt-2 text-xs text-stone-500">Building cost counts only the accounts charged to that school; special education tuition, busing, the central office and benefits are not split by school. <Src c={cs.cite} /> <Src c={plan.principals_cite}>Principals</Src></p>}
        <div className="mt-3">
          <Fold sub id="classes" open={research} title="Class sizes, grade by grade" gist={`Targets: ${cs.targets.map((t) => `${t.range} in ${t.grades}`).join(", ")}`}>
            <ul className="grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {gradeRows.map((g) => (
                <li key={g.g} className="flex items-baseline justify-between gap-3 border-b border-stone-100 pb-1.5 text-sm">
                  <span><span className="font-medium text-stone-900">{g.g === "K" ? "Kindergarten" : `Grade ${g.g}`}</span> <span className="text-stone-500">{g.school}</span></span>
                  <span className="text-right tabular-nums text-stone-600">{g.n} in {g.t} classes, <span className="font-semibold text-stone-900">{g.size.toFixed(1)}</span> each{g.over && <span className="block text-xs">above target</span>}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-stone-600">Counted {shortDate(cs.as_of)}{preschool ? `, plus ${preschool} children in preschool at Finn` : ""}. <Cite c={cs.cite} /></p>
          </Fold>
          {(enroll.get("Southborough")?.length ?? 0) > 1 && (
            <Fold sub id="enrollment" open={research} title="Student numbers over the years" gist={`${cs.projection_fy28.k8.toLocaleString("en-US")} in K-8 projected for next year`}>
              <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <LineChart title="Southborough PreK-8 enrollment" subtitle="Students on October 1, state count" fmt="num"
              points={(enroll.get("Southborough") ?? []).filter((p) => p.year >= 2005).map((p) => ({ label: String(p.year), value: p.value }))}
              source="Massachusetts DESE school profiles"
              help={{ what: "Every student in the Southborough district, preschool through grade 8, counted each October.", why: "Fewer students with a growing budget means a higher cost per student; more students means more classrooms and teachers.", lean: "neutral" }} />
            <EnrollmentVsBudget enroll={enroll.get("Southborough") ?? []} budget={(k8Line ?? []).filter((p) => !p.proposed)} />
              </div>
              <p className="mt-3 text-sm text-stone-600">{cs.projection_note} <Cite c={cs.projection_cite} /></p>
            </Fold>
          )}
        </div>
      </Chapter>

      {/* ---------------- the money ---------------- */}
      <Chapter id="money" title="What do they cost?"
        answer={<>{shareNow && <>Schools take {pct(shareNow.value)} of the town&apos;s operating budget, its biggest cost. </>}
          For {fy(ny.fiscal_year)} the K-8 schools {requested ? `first asked for ${pct(requested.pct ?? 0, 0)} more; ` : ""}the Superintendent recommends {pct(ny.increase_pct, 2)} more, {money(ny.increase)}.
          {" "}Town Meeting has the final vote.</>}>
        <div className="grid gap-4 lg:grid-cols-2">
          {pieces.length > 0 && (
            <Panel icon="PiggyBank" title={<>Where the school money goes, {shareYear ? fy(shareYear) : ""}{shareProposed ? " (proposed)" : ""}</>} note="Including costs paid on the town side of the budget">
              <div className="space-y-2.5">{pieces.map((p) => <Bar key={p.label} label={p.label} value={p.v} max={piecesMax} note={millions(p.v, 2)} />)}</div>
              <p className="mt-3 text-sm"><Link href="/budget" className="text-[var(--brand)] hover:underline">Every school line on the Money page →</Link></p>
            </Panel>
          )}
          <Panel id="next-year" icon="ArrowRight" title={<>Next year, {fy(ny.fiscal_year)}: how the increase came down</>} note={`Increase over this year's ${money(cy.appropriated)}`}>
                <div className="mt-3 space-y-2.5">
                  {ny.stages.map((s) => s.amount
                    ? <Bar key={s.stage} label={<><span className="block">{s.stage}</span><span className="text-xs text-stone-500">{s.month}</span></>} value={s.amount - cy.appropriated} max={ny.stages[0].amount! - cy.appropriated} note={`+${millions(s.amount - cy.appropriated, 2)} (${pct(s.pct ?? 0, 1)})`} />
                    : <div key={s.stage} className="flex items-center gap-2 text-sm text-stone-500"><Icon name="CircleDashed" size={14} />{s.stage}, {s.month}: not yet voted</div>)}
                </div>
                <p className="mt-2 text-xs text-stone-500">Bars show the increase over {fy(cy.fiscal_year)}&apos;s {money(cy.appropriated)}. Each 1% is {money(ny.one_percent)}. <Cite c={ny.stages_cite} /></p>

            {ny.proposal && <p className="mt-3 text-sm"><Link href={proposalHref(ny.fiscal_year)} className="font-medium text-[var(--brand)] hover:underline">The {fy(ny.fiscal_year)} proposal on one page: what it adds and gives up →</Link></p>}
          </Panel>
        </div>
        <div className="mt-3">
          <Fold sub id="gap" open={research} title={`What drives ${fy(ny.fiscal_year)}, and what closed the gap`} gist={`${millions(ny.offsets.total)} of savings and state money, ${ny.staffing.cut_fy28} fewer positions`}>
            <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
              <div className="[&>p:first-child]:mt-0">
                <p className="mt-4 text-sm text-stone-700"><span className="font-medium">What drives it.</span> {ny.drivers.text} <Cite c={ny.drivers.cite} /></p>
                <table className="mt-2 w-full text-sm [&_td:not(:first-child)]:pl-3 [&_td:not(:first-child)]:text-right [&_th:not(:first-child)]:pl-3 [&_th:not(:first-child)]:text-right">
                  <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="py-1 font-medium">Account</th><th className="font-medium">{fy(cy.fiscal_year)}</th><th className="font-medium">{fy(ny.fiscal_year)}</th><th className="font-medium">Change</th></tr></thead>
                  <tbody>{ny.drivers.lines.map((l) => <tr key={l.name} className="border-b border-stone-100 tabular-nums"><td className="py-1">{l.name}</td><td>{money(l.fy27)}</td><td>{money(l.fy28)}</td><td>+{pct(l.pct, 1)}</td></tr>)}</tbody>
                </table>
                <p className="mt-2 text-xs text-stone-500">{ny.drivers.other} <Cite c={ny.drivers.other_cite} /></p>
              </div>
              <div>
                <p className="text-sm font-medium text-stone-900">What closed the gap: {money(ny.offsets.total)}</p>
                <div className="mt-3 space-y-2.5">
                  {ny.offsets.items.map((o) => (
                    <Bar key={o.name} label={<>{o.name}{o.one_time && <StatusPill kind="attention" className="ml-1">One-time</StatusPill>}</>}
                      value={o.amount} max={Math.max(...ny.offsets.items.map((x) => x.amount))} tone={o.one_time ? "muted" : "brand"} note={money(o.amount)} />
                  ))}
                </div>
                <p className="mt-2 text-xs text-stone-500">
                  {money(oneTime)} of it is this year&apos;s state reimbursement for special education (<Term k="circuit-breaker">Circuit Breaker</Term>),
                  used once. If it doesn&apos;t come again, next year&apos;s budget starts that much behind. <Cite c={ny.offsets.cite} />
                </p>
                <details className="group/cb mt-3 text-xs text-stone-600">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full border border-stone-200 px-2.5 py-1 hover:border-stone-300 hover:text-stone-900 [&::-webkit-details-marker]:hidden">
                    <span aria-hidden className="text-[10px] text-stone-400 transition-transform group-open/cb:rotate-90">▶</span>
                    How Circuit Breaker works
                  </summary>
                  <ol id="circuit-breaker" className="scroll-mt-28 mt-2 list-decimal space-y-1.5 pl-5 leading-relaxed text-stone-700">
                    <li><strong>The district pays first.</strong> Out-of-district tuition, special education transportation and other high-cost services are paid from the school budget during the year (say FY26).</li>
                    <li><strong>Only the part above a threshold counts.</strong> The state sets a per-student amount (about $53,000 for FY26). It reimburses up to 75% of what a student costs above that, if the Legislature funds the full rate.</li>
                    <li><strong>The money arrives a year later.</strong> The district files after the year closes, and the state pays in the next fiscal year (FY27). That is why the FY28 budget lists &quot;FY27 Circuit Breaker&quot;.</li>
                    <li><strong>Why it&apos;s a risk.</strong> The amount depends on which students need costly placements and on the state budget. Using it to balance a budget works once; the next year has to find that money again.</li>
                  </ol>
                  <p className="mt-2 text-stone-500">Source: <a className="underline" href="https://www.doe.mass.edu/finance/circuitbreaker/faq.html">DESE Circuit Breaker FAQ</a>.</p>
                </details>
                <div className="mt-4 rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm text-stone-800">
                  <p className="flex items-center gap-1.5 font-medium"><Icon name="CircleHelp" size={14} className="text-stone-500" />If the budget were held level</p>
                  <p className="mt-1">{ny.staffing.level_funded_text} <Cite c={ny.staffing.level_funded_cite} /></p>
                </div>
                <p className="mt-4 text-sm font-medium text-stone-900">Positions already cut</p>
                <ul className="mt-1 space-y-1 text-sm text-stone-700">
                  {ny.staffing.prior_cuts.map((p) => <li key={p.fy}><span className="tabular-nums">{fy(p.fy)}: {p.fte} FTE</span> <span className="text-stone-500">({p.roles})</span></li>)}
                  <li><span className="tabular-nums">{fy(ny.fiscal_year)} recommended: {ny.staffing.cut_fy28} FTE</span></li>
                </ul>
                <p className="mt-1 text-xs text-stone-500"><Cite c={ny.staffing.prior_cite} /></p>
              </div>
            </div>
          </Fold>
          <Fold sub id="this-year" open={research} title={`This year, ${fy(cy.fiscal_year)}: is spending on track?`} gist={`${millions(cy.appropriated)} approved, ${pct(cy.spending.ending_balance_pct, 1)} expected left over`}>
            <div className="max-w-3xl">
              <div className="space-y-3 text-sm text-stone-700">
                <p>{cy.spending.text} <Cite c={cy.spending.cite} /></p>
                <p><span className="font-medium">Grants:</span> {money(cy.grants.total)}. {cy.grants.text} <Cite c={cy.grants.cite} /></p>
                <div>
                  <p className="font-medium">Fee-paid programs (revolving funds), as of {shortDate(cy.revolving.as_of)}</p>
                  <ul className="mt-1 space-y-0.5">
                    {cy.revolving.funds.map((f) => <li key={f.name} className="flex justify-between gap-3 tabular-nums"><span>{f.name}</span><span>{money(f.balance)} now · {money(f.projected)} at year end</span></li>)}
                  </ul>
                  <p className="mt-1 text-xs text-stone-500">{cy.revolving.note} <Cite c={cy.revolving.cite} /></p>
                </div>
              </div>
            </div>
          </Fold>
          <Fold sub id="growth" open={research} title="How the school budgets have grown" gist={ny.history.map((h) => `${fy(h.fy)} +${pct(h.pct, 1)}`).join(", ")}>
            <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
              {k8Line && k8Line.length > 1 && (
                <LineChart title="Southborough K-8 budget" subtitle={`Voted each year, with ${fy(ny.fiscal_year)} as recommended`} fmt="usd" zeroBased={false}
                  points={[...k8Line.map((p) => ({ label: fy(p.fy), value: p.value })),
                    ...ny.history.filter((h) => !k8Line.some((p) => p.fy === h.fy)).map((h) => ({ label: fy(h.fy), value: h.amount }))]}
                  source="Town budget documents; School Committee packet"
                  help={{ what: `The K-8 operating budget Town Meeting appropriated each year. The last point is the superintendent's ${fy(ny.fiscal_year)} recommendation, not yet voted.`, why: "This is the single biggest line in the town budget.", lean: "up-bad" }} />
              )}
              {algonquin && algonquin.length > 1 && (
                <LineChart title="Southborough's Algonquin assessment" subtitle="What the town pays the regional high school district" fmt="usd"
                  points={algonquin.map((p) => ({ label: fy(p.fy), value: p.value }))} source="Town budget documents"
                  help={{ what: "The regional district's operating budget is split between Northborough and Southborough by a formula based mostly on how many students each town sends.", why: "Southborough doesn't vote this budget line by line; it rises with the regional budget and the town's share of students.", lean: "up-bad" }} />
              )}
            </div>
            <div className="mt-5 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="py-1.5 pr-3 font-medium">Year</th><th className="pr-3 font-medium">K-8 budget</th><th className="pr-3 font-medium">Increase</th><th className="font-medium">What it added or changed</th></tr></thead>
                <tbody>
                  {ny.history.map((h) => (
                    <tr key={h.fy} className="border-b border-stone-100"><td className="py-1.5 pr-3">{fy(h.fy)} <span className="text-xs text-stone-500">{h.label.toLowerCase()}</span></td>
                      <td className="pr-3 tabular-nums">{money(h.amount)}</td><td className="pr-3 tabular-nums">+{money(h.increase)} ({pct(h.pct, 2)})</td><td className="text-stone-600">{h.added}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-xs text-stone-500"><Cite c={ny.history_cite} /></p>
            </div>
            {shareSeries.length > 1 && <div className="mt-6 lg:max-w-[50%]">

            <LineChart title="Education's share of the town budget" subtitle={`Schools as a percent of the operating budget voted at Town Meeting${shareProposed && shareYear ? ` (${fy(shareYear)} as proposed)` : ""}`}
              points={shareSeries} fmt="pct" source="Town budget documents"
              help={{ what: "The school lines (Southborough K-8, Algonquin, Assabet) divided by the whole operating budget Town Meeting votes. Employee benefits and debt for the schools are budgeted with the town and are not in this share.", why: "When the schools' share grows, either the schools are growing faster than the rest of the town or other services are being held down.", lean: "neutral" }} />
            </div>}
          </Fold>
        </div>
      </Chapter>

      {/* ---------------- results ---------------- */}
      <Chapter id="results" title="How are students doing?"
        answer={<>{elaRank?.state !== undefined && mathRank?.state !== undefined && <>{elaRank.value > elaRank.state && mathRank.value > mathRank.state ? "Better than the state average on both main tests." : "Mixed against the state average."} {salaryNote} </>}
          {ppxRank?.state !== undefined && <>The district spends {ppxRank.value > ppxRank.state ? "more" : "less"} per student than the state average.</>}</>}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {elaRank && <Versus icon="BookOpen" label="Reading" year={String(elaRank.year)} home={elaRank.value} state={elaRank.state} fmt={(n) => pct(n)} rank="Grades 3-8 meeting expectations (MCAS)" />}
          {mathRank && <Versus icon="Calculator" label="Math" year={String(mathRank.year)} home={mathRank.value} state={mathRank.state} fmt={(n) => pct(n)} rank="Grades 3-8 meeting expectations (MCAS)" />}
          {ppxRank && <Versus icon="Banknote" label="Spent per student" year={fy(ppxRank.year)} home={ppxRank.value} state={ppxRank.state} fmt={money} rank={`${ord(ppxRank.rank)} highest of ${ppxRank.of} districts`} />}
          {valueFor(ratio, "Southborough", ratioYear) !== undefined && <Versus icon="Users" label="Students per teacher" year={fy(ratioYear)} home={valueFor(ratio, "Southborough", ratioYear)!} state={valueFor(ratio, STATE, ratioYear)} fmt={(n) => n.toFixed(1)} rank="Fewer means more attention per child" />}
        </div>
        <div className="mt-3">
          <Fold sub id="compare" open={research} title="Beside nearby towns" gist={`${PEERS.length - 1} districts: spending, salaries, class load, test scores`}>
            <p className="mb-3 max-w-3xl text-sm text-stone-600">Southborough runs only PreK-8 while most neighbors run K-12, so spending and salaries are a rough comparison: high schools cost more per student.</p>
        <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                <th className="px-3 py-2 font-medium">District</th>
                <th className="px-3 font-medium">Spending per student{ppxRank ? `, ${fy(ppxRank.year)}` : ""}</th>
                <th className="px-3 font-medium">Avg. teacher salary{salaryRank ? `, ${fy(salaryRank.year)}` : ""}</th>
                <th className="px-3 font-medium">Students per teacher, {fy(ratioYear)}</th>
                <th className="px-3 font-medium">MCAS reading{elaRank ? `, ${elaRank.year}` : ""}</th>
                <th className="px-3 font-medium">MCAS math{mathRank ? `, ${mathRank.year}` : ""}</th>
              </tr>
            </thead>
            <tbody>
              {[...PEERS, "Northboro-Southboro", STATE].map((d) => {
                const v = (s: DeseSeries, r: { year: number } | null) => (r ? valueFor(s, d, r.year) : undefined);
                const home = d === "Southborough";
                return (
                  <tr key={d} className={`border-b border-stone-100 tabular-nums ${home ? "bg-sky-50 font-medium" : ""} ${d === STATE ? "text-stone-500" : ""}`}>
                    <td className="px-3 py-1.5">{d === "Northboro-Southboro" ? "Algonquin (regional 9-12)" : d === STATE ? "State" : d}</td>
                    <td className="px-3">{fmtOr(v(ppx, ppxRank), money)}</td>
                    <td className="px-3">{fmtOr(v(salary, salaryRank), money)}</td>
                    <td className="px-3">{fmtOr(valueFor(ratio, d, ratioYear), (n) => n.toFixed(1))}</td>
                    <td className="px-3">{fmtOr(v(elaMe, elaRank), (n) => pct(n))}</td>
                    <td className="px-3">{fmtOr(v(mathMe, mathRank), (n) => pct(n))}</td>
                  </tr>
                );
              })}
              <tr className="text-xs text-stone-600">
                <td className="px-3 py-1.5">Southborough&apos;s rank in the state</td>
                <td className="px-3">{ppxRank && `${ord(ppxRank.rank)} of ${ppxRank.of}`}</td>
                <td className="px-3">{salaryRank && `${ord(salaryRank.rank)} of ${salaryRank.of}`}</td>
                <td className="px-3">—</td>
                <td className="px-3">{elaRank && `${ord(elaRank.rank)} of ${elaRank.of}`}</td>
                <td className="px-3">{mathRank && `${ord(mathRank.rank)} of ${mathRank.of}`}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-stone-500">
          MCAS: percent of students in grades 3-8 meeting or exceeding expectations (Algonquin&apos;s students are in grades 9-12, so
          it has no figure here). Ranks count districts with at least 500 students (spending) or 200 students tested (MCAS); 1st is
          the highest. Teacher counts: {fmtOr(valueFor(teachers, "Southborough", ratioYear), (n) => n.toFixed(1))} teachers (FTE) in {fy(ratioYear)}.
          Source: <a className="underline" href="https://profiles.doe.mass.edu/statereport/" target="_blank" rel="noreferrer">DESE state reports</a>.
        </p>
          </Fold>
          <Fold sub id="trend" open={research} title="Test scores over time and the state's rating" gist={acc ? `${acc.year}: ${acc.classification.toLowerCase()}` : undefined}>
        <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
          <McasTrend ela={elaMe} math={mathMe} />
          {acc && (
            <div className="rounded-lg border border-stone-200 bg-white p-4">
              <p className="font-medium text-stone-900">The state&apos;s accountability rating, {acc.year}</p>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <StatusPill kind={acc.classification.startsWith("Requiring") ? "attention" : "done"}>{acc.classification}</StatusPill>
                <span className="text-stone-700">{acc.reason}</span>
              </p>
              <p className="mt-2 text-sm text-stone-700">Progress toward the state&apos;s improvement targets: <span className="font-semibold tabular-nums">{acc.progress}%</span>
                {accRegional && <> (Algonquin: {accRegional.classification.toLowerCase()}, {accRegional.reason.toLowerCase()}, {accRegional.progress}%)</>}.</p>
              <ul className="mt-2 space-y-0.5 text-xs text-stone-600">
                {accountability.filter((a) => a.district === "Southborough").map((a) => <li key={a.year}>{a.year}: {a.reason} ({a.progress}%)</li>)}
              </ul>
              <p className="mt-2 text-xs text-stone-500">
                The state can call for &quot;focused/targeted support&quot; even when overall progress is high, for example when one
                group of students (such as students with disabilities) scores low or too few students take the tests. This table
                doesn&apos;t say which applies here; the School Committee hears this year&apos;s MCAS results in January.
              </p>
            </div>
          )}
        </div>
          </Fold>
          {doing && (
            <Fold sub id="doing" title="Attendance, languages and where students enroll" gist={doing.absence.get("Southborough")?.length ? `${doing.absence.get("Southborough")!.at(-1)!.value.toFixed(1)}% miss a lot of school` : undefined}>
              {finding && <p className="mb-4 max-w-3xl text-sm leading-relaxed text-stone-700">{finding}</p>}
              <StudentsDoingBody d={doing} research={research} />
            </Fold>
          )}
        </div>
      </Chapter>

      {/* ---------------- buildings ---------------- */}
      <Chapter id="buildings" title="What do the buildings need?"
        answer={<>The draft ten-year plan adds up to {millions(lt.capital_plan.total, 0)}, {millions(nearyPlan, 0)} of it held for Neary. How far to go at Neary is the big
          open question: the options run from {millions(Math.min(...nearyCosts), 0)} to {millions(Math.max(...nearyCosts), 0)}.</>}>
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel icon="School" title="Neary: the options">
            <NearyOptions neary={lt.neary} research={research} />
          </Panel>
          <Panel icon="Construction" title="Projects under way" note={`Dark is paid, light is committed to contracts, as of ${shortDate(cy.projects.as_of)}`}>
                <div className="mt-3 space-y-4">
                  {cy.projects.items.map((p) => (
                    <div key={p.name}>
                      <div className="mb-1 flex items-center gap-2 text-sm">
                        <StatusPill kind={p.status === "done" ? "done" : "active"}>{p.status === "done" ? "Done" : "Under way"}</StatusPill>
                        <span className="font-medium">{p.name}</span>
                      </div>
                      <Bar label={<span className="text-xs text-stone-500">{millions(p.allocated, 2)} set aside</span>} value={p.spent} part={p.committed} max={p.allocated} note={`${Math.round(((p.spent + p.committed) / p.allocated) * 100)}% used`} />
                      {research && <p className="mt-1 text-xs text-stone-600"><Rich>{p.text}</Rich> <Src c={p.text_cite} /></p>}
                    </div>
                  ))}
                </div>
            <p className="mt-2 text-xs text-stone-500"><Cite c={cy.projects.cite} /></p>
          </Panel>
        </div>
        <div className="mt-3">
          <Fold sub id="long-term" open={research} title="The ten-year plan by school and year" gist="Roofs, heating and air conditioning, Neary">
            <div className="max-w-3xl [&>div:first-child]:mt-0">
                <div className="mt-3 space-y-2.5">
                  {lt.capital_plan.by_school.map((b) => {
                    const s = plan.schools.find((x) => x.id === b.school);
                    return <Bar key={b.school} label={s?.short ?? b.school} value={b.total} max={Math.max(...lt.capital_plan.by_school.map((x) => x.total))} note={millions(b.total, 1)} />;
                  })}
                </div>
                <p className="mt-3 text-xs font-medium text-stone-500">By year</p>
                <div className="mt-1 flex items-end gap-1.5" role="img" aria-label={Object.entries(lt.capital_plan.by_year).map(([y, v]) => `${fy(Number(y))} ${millions(v)}`).join(", ")}>
                  {Object.entries(lt.capital_plan.by_year).map(([y, v]) => {
                    const max = Math.max(...Object.values(lt.capital_plan.by_year));
                    return (
                      <div key={y} className="flex flex-1 flex-col items-center gap-1">
                        <span className="text-[10px] tabular-nums text-stone-600">{millions(v, v < 1e7 ? 1 : 0)}</span>
                        <div className="w-full rounded-t-sm bg-[#2a78d6]" style={{ height: `${Math.max(3, (v / max) * 80)}px` }} />
                        <span className="text-[10px] text-stone-500">{fy(Number(y))}</span>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-3 text-sm text-stone-700">{lt.capital_plan.fy28_text} ({money(lt.capital_plan.fy28_requests)}) <Cite c={lt.capital_plan.fy28_cite} /></p>
                <p className="mt-1 text-xs text-stone-500">FY28 shows the $45 million Neary placeholder; most later costs are heating and air conditioning and roofs. <Cite c={lt.capital_plan.cite} /></p>
            </div>
            <p className="mt-4 max-w-3xl text-sm text-stone-700"><span className="font-medium">Algonquin.</span> {lt.regional.text} <Cite c={lt.regional.cite} /> <Cite c={lt.regional.capital_cite}>Regional capital plan</Cite></p>
          </Fold>
        </div>
      </Chapter>

      <Suspense fallback={null}><EditorPlaced place="page:schools" /></Suspense>

      {/* ---------------- what's ahead ---------------- */}
      <Chapter id="next" title="What happens next?"
        answer={upcoming.length ? <>{upcoming.length} dates are on the calendar{upcoming.some((e) => e.body === "town-meeting") ? `, including the budget vote at Town Meeting on ${day(upcoming.find((e) => e.body === "town-meeting")!.date)}` : ""}.</> : "No dates are on the calendar yet."}>
        {upcoming.length > 0 && (
          <Panel icon="CalendarDays" title="Dates to know">
            <DateList events={upcoming} research={research} />
            <p className="mt-2 text-xs text-stone-500"><Cite c={plan.calendar.cite}>FY28 budget calendar</Cite></p>
          </Panel>
        )}
        <div id="outlook" className="mt-4 grid scroll-mt-28 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <Column title="Risks" tone="red" items={plan.risks} research={research} />
          <Column title="Opportunities" tone="green" items={plan.opportunities} research={research} />
        </div>
        <div className="mt-3">
          <Fold sub id="topics" title="School topics we follow" gist={`${topics.length} open topics`}>
            {topics.length ? (
              <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white text-sm">
                {topics.slice(0, research ? 40 : 10).map((t) => (
                  <li key={t.topic_id} className="px-3 py-2">
                    <Link href={`/topics/${t.topic_id}`} className="font-medium text-[var(--brand)] hover:underline">{t.title}</Link>
                    {t.last_date && <span className="ml-2 text-xs text-stone-500">last discussed {shortDate(t.last_date)}</span>}
                  </li>
                ))}
              </ul>
            ) : <Empty>No school topics yet.</Empty>}
            {!research && (
              <More count={Math.min(topics.length, 40) - 10} noun="school topics">
                <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white text-sm">
                  {topics.slice(10, 40).map((t) => (
                    <li key={t.topic_id} className="px-3 py-2">
                      <Link href={`/topics/${t.topic_id}`} className="font-medium text-[var(--brand)] hover:underline">{t.title}</Link>
                      {t.last_date && <span className="ml-2 text-xs text-stone-500">last discussed {shortDate(t.last_date)}</span>}
                    </li>
                  ))}
                </ul>
              </More>
            )}
          </Fold>
        </div>
      </Chapter>

      {/* ---------------- who decides ---------------- */}
      <Chapter id="people" title="Who decides?"
        answer={<>{chair ? `The elected School Committee, chaired by ${chair.name}, decides how school money is spent.` : "The elected School Committee decides how school money is spent."} Town Meeting votes only the total.</>}>
        <ol className="grid gap-px overflow-hidden rounded-2xl border border-stone-200 bg-stone-200 lg:grid-flow-col lg:auto-cols-fr">
          {plan.decision_path.map((d, i) => (
            <li key={d.who} className="flex gap-2.5 bg-white p-4 text-sm lg:flex-col lg:gap-1.5">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--brand)] text-xs font-semibold text-white">{i + 1}</span>
              <span className="min-w-0"><BodyName name={d.who} className="font-medium text-stone-900" /><span className="mt-0.5 block text-stone-600">{d.what}</span></span>
            </li>
          ))}
        </ol>
        <div className="mt-3">
          <Fold sub id="leaders" title="District leaders and the boards" gist={plan.district.leaders[0] ? `Superintendent: ${plan.district.leaders[0].name}` : undefined}>
            <p className="mb-3 max-w-3xl text-sm text-stone-600">{plan.district.union}</p>
            <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="Briefcase" size={16} className="text-[var(--brand)]" />District leaders</h3>
            <ul className="mt-3 space-y-2 text-sm">
              {plan.district.leaders.map((l) => <li key={l.name}><span className="font-medium">{l.name}</span>, {l.role}{l.note && <span className="block text-xs text-stone-500">{l.note}</span>}</li>)}
            </ul>
            <p className="mt-3 text-xs text-stone-500">Mission: {plan.district.mission} <Cite c={plan.district.vision_cite} /></p>
          </div>
              <Boards rosters={rosters} />
            </div>
          </Fold>
          <Fold sub id="priorities" title="What the district says it is working on" gist={`${plan.priorities.groups.length} goals`}>
        <div className="grid gap-4 md:grid-cols-2">
          {plan.priorities.groups.map((g) => (
            <div key={g.name} className="rounded-2xl border border-stone-200 bg-white p-5">
              <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="Target" size={16} className="text-[var(--brand)]" />{g.name}</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-700">{g.items.map((i) => <li key={i}>{i}</li>)}</ul>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-stone-500">{plan.priorities.plan_note} The district&apos;s vision is that students will be {plan.district.vision.map((v) => v.toLowerCase()).join(", ")}. <Cite c={plan.priorities.cite} /></p>
          </Fold>
        </div>
      </Chapter>

      {research && (
        <Fold id="built" title="How this page is built" gist={`Plans as of ${shortDate(plan.as_of)}`}>
          <p className="mb-2 text-sm text-stone-600">{plan.source_note}</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-stone-600">
            <li>Budgets by year: the town&apos;s budget documents (fiscal metrics). Building-level spending: the district budget books&apos; line items.</li>
            <li>Enrollment, staff and class sizes: district budget books, the state&apos;s October count, and the School Committee&apos;s enrollment sheet.</li>
            <li>Comparisons: the state&apos;s district reports, collected for every district each year (source <code>dese-profiles</code>).</li>
            <li>Plans, priorities, projects, risks and dates: <code>towns/southborough-ma/schools.yaml</code>, written from School Committee packets with a citation on each entry,
              checked by <code>python -m towndigest.schools --check</code> (every cited page must exist and every dollar figure must be printed on it).</li>
          </ul>
        </Fold>
      )}
      <SimpleFoot research={research} />
      </div>
    </div>
  );
}

function fmtOr(v: number | undefined, f: (n: number) => string) {
  return v === undefined ? <span className="text-stone-400">—</span> : f(v);
}

/** People on the school boards, from the Town Clerk's roster. */
function Boards({ rosters }: { rosters: Awaited<ReturnType<typeof getSchoolRosters>> }) {
  const want = [
    { match: /^School Committee$/i, slug: "school-committee", label: "Southborough School Committee (K-8, elected)" },
    { match: /Reg\. School District Committee|Regional School/i, slug: "regional-school-committee", label: "Regional School Committee (Algonquin)" },
    { match: /Elementary School Building/i, slug: "esbc", label: "Elementary School Building Committee" },
  ];
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-5">
      <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="Vote" size={16} className="text-[var(--brand)]" />The boards</h3>
      {want.map((w) => {
        const people = rosters.filter((r) => w.match.test(r.board) && !/Assabet/i.test(r.board));
        if (!people.length) return null;
        const chair = people.find((p) => /^chair/i.test(p.role ?? ""));
        return (
          <div key={w.slug} className="mt-3 text-sm">
            <p className="flex items-center gap-1.5 font-medium"><BodyIcon slug={w.slug} name={w.label} />{w.label}</p>
            <p className="text-stone-600">{people.length} members{chair ? `; chair ${chair.name}` : ""}.</p>
            {w.slug === "school-committee" && <p className="text-xs text-stone-500">{people.map((p) => `${p.name}${p.role ? ` (${p.role})` : ""}`).join(", ")}</p>}
          </div>
        );
      })}
      <p className="mt-3 text-xs"><Link href="/who-serves" className="text-[var(--brand)] hover:underline">Everyone who serves, and term ends</Link></p>
    </div>
  );
}

/** Enrollment, the K-8 budget and spending per student, each rescaled so the first shared year is 100. */
function EnrollmentVsBudget({ enroll, budget }: { enroll: { year: number; value: number }[]; budget: YearValue[] }) {
  const years = budget.map((b) => b.fy).filter((y) => enroll.some((e) => e.year === y));
  if (years.length < 3) return null;
  const indexed = (vals: number[]) => vals.map((v, i) => ({ label: fy(years[i]), value: (100 * v) / vals[0] }));
  const series = [
    { name: "K-8 budget", color: "#2a78d6", points: indexed(years.map((y) => budget.find((b) => b.fy === y)!.value)) },
    { name: "Students", color: "#d9822b", points: indexed(years.map((y) => enroll.find((e) => e.year === y)!.value)) },
  ];
  // The K-8 budget divided by the state's October count of students, the simplest cost per student.
  series.push({ name: "Budget per student", color: "#2f9e6e", points: indexed(years.map((y) => budget.find((b) => b.fy === y)!.value / enroll.find((e) => e.year === y)!.value)) });
  return (
    <IndexChart title="Budget, students and cost per student" subtitle={`Each line starts at 100 in ${fy(years[0])}`} series={series} source="Town budget documents (voted budgets); DESE October enrollment"
      help={{ what: "How fast the K-8 budget has grown compared with the number of students. When the budget line climbs and the student line is flat, the cost of each student is rising.", why: "Most of the increase is salaries and contracts, which rise every year whatever the enrollment.", lean: "neutral" }} />
  );
}

/** MCAS grades 3-8, Southborough against the state, by year. */
function McasTrend({ ela, math }: { ela: DeseSeries; math: DeseSeries }) {
  const years = yearsOf(ela);
  if (years.length < 2) return null;
  const pts = (s: DeseSeries, d: string) => years.map((y) => ({ label: String(y), value: valueFor(s, d, y) ?? 0 }));
  return (
    <LineChart title="MCAS reading, grades 3-8" subtitle="Percent meeting or exceeding expectations, Southborough and the state" fmt="pct" zeroBased
      points={pts(ela, "Southborough")} compare={pts(ela, STATE)} compareName="State"
      details={Object.fromEntries(years.map((y) => [String(y), [{ k: "Math, Southborough", v: `${valueFor(math, "Southborough", y) ?? "—"}%` }, { k: "Math, state", v: `${valueFor(math, STATE, y) ?? "—"}%` }]]))}
      source="DESE MCAS results (no tests in 2020)"
      help={{ what: "The share of Southborough students in grades 3-8 who met or exceeded the state's expectations in English language arts, beside the state average.", why: "The most widely used measure of how well students are learning; it also drives the state's accountability rating.", good: "Holding well above the state and rising.", lean: "neutral" }} />
  );
}
