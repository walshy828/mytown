import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Fold } from "@/components/fold";
import { Help } from "@/components/help";
import { Rich } from "@/components/rich";
import { Loading } from "@/components/ui";
import { Icon, StatusPill } from "@/components/visual";
import { getSchoolStats } from "@/lib/dashboard";
import {
  BUCKETS, getDese, getK8Money, getK8Reports, getLocationMonths, getReportLines, getSchoolsPlan, getSchoolTopics, rankOf,
  type Bucket, type MoneyRow,
} from "@/lib/schools";
import type { IconName } from "@/lib/visual";
import { getView } from "@/lib/view";
import { getSchoolFive, getSchoolPosts } from "@/lib/school-news";
import { FiveWhy, OneSchoolWeek, SchoolPostsList } from "@/components/school-five";
import { OpenOnHash } from "@/components/open-on-hash";
import { SimpleFoot } from "@/components/view";
import { getTopicScores } from "@/lib/priority";
import { getTopicCards } from "@/lib/topic-cards";
import { CommitteeCard, CommitteesChapter, getCommitteeNews } from "../committees";
import { SectionNav } from "@/components/section-nav";
import { Bar, Chapter, millions, money, NoSrc, Panel, shortDate, Src, Stat, targetFor, Versus } from "../parts";
import { DateList, datesAnswer, datesFor, day, DecidingCard, decidingNow, NearyOptions, ROLES, SchoolHead, SITE, STAT_NAME, StatStrip, todayHere, topicsFor } from "../shared";

const BUCKET_ICON: Record<Bucket, IconName> = { people: "Users", programs: "BookOpen", building: "Building2" };
const GRADE_ORDER = ["K", "1", "2", "3", "4", "5", "6", "7", "8"];
const NAV = [
  { id: "now", label: "Right now" }, { id: "committees", label: "Committees" }, { id: "students", label: "Who goes here" }, { id: "money", label: "The money" }, { id: "results", label: "Results" },
  { id: "building", label: "The building" }, { id: "next", label: "What's ahead" },
];

const fy = (y: number) => `FY${String(y).slice(2)}`;
const signed = (n: number) => (n < 0 ? `−${money(-n)}` : money(n));

export async function generateMetadata({ params }: PageProps<"/schools/[id]">) {
  const { id } = await params;
  const s = SITE[id] ? getSchoolsPlan()?.schools.find((x) => x.id === id) : undefined;
  return { title: s ? `${s.name} · Schools` : "Schools" };
}

export default function SchoolPage({ params }: PageProps<"/schools/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <School params={params} />
    </Suspense>
  );
}

/** A school's dollars for a year and basis by bucket (basis "plan": the approved budget when there is one, else the book's). */
function budgetFor(rows: MoneyRow[], site: string, year: number, basis: "plan" | "actual" = "plan") {
  const mine = rows.filter((r) => r.location === site && r.fy === year);
  const b = basis === "actual" ? "actual" : mine.some((r) => r.basis === "approved") ? "approved" : "budget";
  const pick = mine.filter((r) => r.basis === b);
  const of = (k: Bucket, sped?: boolean) => pick.filter((r) => r.bucket === k && (sped === undefined || r.sped === sped)).reduce((t, r) => t + r.value, 0);
  return { basis: b, total: pick.reduce((t, r) => t + r.value, 0), of, full: pick.length > 0 && pick.every((r) => r.full) };
}

async function School({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const plan = getSchoolsPlan();
  const school = plan?.schools.find((s) => s.id === id && !s.regional);
  const site = SITE[id];
  if (!plan || !school || !site) notFound();

  const [rows, stats, reports, topics, view, five, scores, ela, math] = await Promise.all([getK8Money(), getSchoolStats(), getK8Reports(), getSchoolTopics(),
    getView(), getSchoolFive(id), getTopicScores(), getDese("mcas_me_pct", "ELA"), getDese("mcas_me_pct", "MATH")]);
  const research = view === "research";
  const posts = research ? await getSchoolPosts(id) : [];
  const latest = reports.at(-1);
  const [lines, months] = latest
    ? await Promise.all([getReportLines(latest.id, site), getLocationMonths(reports.map((r) => r.id), site)])
    : [[], new Map<number, number>()];

  // ---------- students and classes ----------
  const cs = plan.class_sizes.schools.find((c) => c.school === id);
  const students = cs ? cs.pupils + (cs.preschool ?? 0) : 0;
  const statName = STAT_NAME[id];
  const fteYear = Math.max(0, ...[...stats.keys()].filter((k) => k.startsWith(`fte|`) && k.includes(`|${statName}|`)).map((k) => Number(k.split("|")[1])));
  const fte = ROLES.map((r) => ({ role: r, v: stats.get(`fte|${fteYear}|${statName}|${r}`) ?? 0 })).filter((r) => r.v > 0);
  const fteTotal = fte.reduce((t, r) => t + r.v, 0);
  const swd = [...stats].filter(([k]) => k.startsWith("swd|") && k.endsWith(`|${statName}|`)).sort().at(-1);

  // ---------- money ----------
  const years = [...new Set(rows.filter((r) => r.location === site && r.basis !== "actual").map((r) => r.fy))].sort((a, b) => a - b);
  const year = Math.max(...years.filter((y) => y <= plan.current_year.fiscal_year));
  const now = budgetFor(rows, site, year);
  const k8Students = plan.class_sizes.total_k8 + plan.class_sizes.schools.reduce((t, s) => t + (s.preschool ?? 0), 0);
  const shared = rows.filter((r) => r.fy === year && r.basis === now.basis && !Object.values(SITE).includes(r.location));
  const sharedOf = (b: Bucket) => shared.filter((r) => r.bucket === b).reduce((t, r) => t + r.value, 0);
  const sharedTotal = shared.reduce((t, r) => t + r.value, 0);
  // Only years whose every account carries its object code can be split into buckets (FY23 on for actuals).
  const trend = [...new Set(rows.filter((r) => r.location === site).map((r) => r.fy))].sort((a, b) => a - b).flatMap((y) =>
    (["actual", "plan"] as const).map((k) => ({ y, kind: k, ...budgetFor(rows, site, y, k) })).filter((t) => t.full && t.total > 0));
  const maxBucket = Math.max(...BUCKETS.map((b) => now.of(b.id)), 1);

  // ---------- this year so far ----------
  const byBucket = BUCKETS.map((b) => {
    const ls = lines.filter((l) => l.bucket === b.id);
    const sum = (k: "gl_budget" | "ytd" | "encumbered" | "budget_balance") => ls.reduce((t, l) => t + l[k], 0);
    return { ...b, budget: sum("gl_budget"), spent: sum("ytd"), committed: sum("encumbered"), left: sum("budget_balance"),
      spedLeft: ls.filter((l) => l.sped).reduce((t, l) => t + l.budget_balance, 0) };
  });
  const left = byBucket.reduce((t, b) => t + b.left, 0);
  const yearBudget = byBucket.reduce((t, b) => t + b.budget, 0);
  const over = lines.filter((l) => l.budget_balance < -2500).sort((a, b) => a.budget_balance - b.budget_balance).slice(0, 8);
  const reportCite = latest ? { url: `/documents/${latest.document_id}?page=${latest.first_page}`, label: `${shortDate(latest.as_of)} expenditure report, pp. ${latest.first_page}-${latest.last_page}` } : undefined;

  // ---------- building ----------
  const capital = plan.long_term.capital_plan.by_school.find((b) => b.school === id);
  const projects = plan.current_year.projects.items.filter((p) => p.name.toLowerCase().includes(school.short.toLowerCase()));

  // ---------- the first screen ----------
  const Cite = research ? Src : NoSrc;
  const candidates = topicsFor(scores, plan.schools, school).slice(0, 10);
  const [cards, news] = await Promise.all([getTopicCards(candidates.map((x) => x.topic)), getCommitteeNews(plan.schools, school)]);
  const mine = decidingNow(candidates, cards);
  const dates = datesFor(plan.calendar.events, plan.schools, school);
  const grades = (cs?.grades ?? []).map((g) => ({ size: g.n / g.t, t: targetFor(plan.class_sizes.targets, g.g) }));
  const gradeSpan = `grades ${school.grades.replace("PreK-", "K-")}`;
  const above = grades.filter((g) => g.t && g.size > g.t.hi).length, below = grades.filter((g) => g.t && g.size < g.t.lo).length;
  const inRange = !above && !below;
  const nearyCosts = plan.long_term.neary.options.map((o) => o.amount);
  const people = Math.round((now.of("people") / Math.max(now.total, 1)) * 100);
  const active = projects.filter((p) => p.status !== "done");
  const elaRank = rankOf(ela, "Southborough"), mathRank = rankOf(math, "Southborough");
  const tested = GRADE_ORDER.filter((g) => Number(g) >= 3).some((g) => cs?.grades.some((x) => String(x.g) === g));

  return (
    <div>
      <OpenOnHash />
      <SchoolHead schools={plan.schools} at={id} name={school.name}
        line={<>Grades {school.grades}{school.principal ? <> · {school.principal}, principal {research && <Src c={plan.principals_cite}>Source</Src>}</> : null}</>} />
      <SectionNav items={NAV} />

      <div className="space-y-10 pt-4 [&_.grid>*]:min-w-0">
        {/* ---------------- first screen: the numbers, what is being decided, this week ---------------- */}
        <div id="now" className="scroll-mt-28 space-y-4">
          <StatStrip>
            {cs && <Stat icon="Users" label="Students" value={students.toLocaleString("en-US")} href="#students"
              note={cs.preschool ? <>With {cs.preschool} in preschool</> : <>Grades {school.grades}</>} />}
            {cs && <Stat icon="GraduationCap" label="Students per class" value={cs.ratio.toFixed(1)} href="#students"
              note={inRange ? <>{cs.teachers} classes, all grades in range</> : <>{cs.teachers} classes, {above ? `${above} grade${above > 1 ? "s" : ""} above target` : `${below} grade${below > 1 ? "s" : ""} below target`}</>} />}
            {fteTotal > 0 && <Stat icon="Briefcase" label="Staff" value={fteTotal.toFixed(1)} href="#staff" note={<>Full-time equivalents, {fy(fteYear)}</>} />}
            <Stat icon="Banknote" label={`Budget, ${fy(year)}`} value={millions(now.total, 2)} href="#money"
              note={students ? <>{money(now.total / students)} per student</> : <>Charged to the building</>} />
            {latest && <Stat icon="Clock" label={left < 0 ? "Over budget this year" : "Left this year"} value={money(Math.abs(left))} href="#this-year"
              note={<>After spending and commitments, {day(latest.as_of)}</>} />}
          </StatStrip>
          <div className="grid items-stretch gap-4 lg:grid-cols-12">
            <div className="flex flex-col gap-4 lg:col-span-7 [&>*:last-child]:flex-1">
              {mine.topics.length > 0 && <DecidingCard total={topics.length} cards={cards} next={dates[0]}
                topics={mine.topics.map((t) => ({ topic: t.topic, tag: t.own ? undefined : "district-wide" }))} />}
              <CommitteeCard stories={news.stories} n={mine.headlines} roomy={mine.roomy} short={school.short} next={mine.topics.length ? undefined : dates[0]} />
            </div>
            <OneSchoolWeek className="lg:col-span-5" id={id} short={school.short} five={five} />
          </div>
          {research && (
            <Fold sub id="newsletters" title="From the newsletters" gist={`${posts.length} posts in the last 75 days`}>
              {five && five.items.length > 0 && <><h4 className="mb-2 text-sm font-semibold text-stone-900">Why this week&apos;s lines were picked</h4><FiveWhy five={five} /></>}
              <h4 className="mb-2 mt-5 text-sm font-semibold text-stone-900">Every item, newest post first</h4>
              <SchoolPostsList posts={posts} from={`/schools/${id}`} />
            </Fold>
          )}
        </div>

        {/* ---------------- the committees ---------------- */}
        <CommitteesChapter news={news} short={school.short} today={todayHere()} research={research} />

        {/* ---------------- who goes here ---------------- */}
        {cs && (
          <Chapter id="students" title={`Who goes to ${school.short}?`}
            answer={<>{cs.pupils} children in {gradeSpan}, in {cs.teachers} classes of about {Math.round(cs.ratio)}{cs.preschool ? `, plus ${cs.preschool} in preschool` : ""}.{" "}
              {inRange ? "Every grade is within the School Committee's target for class size." : above ? "Some classes are larger than the School Committee's target." : "Some classes are smaller than the School Committee's target, and none are larger."}</>}>
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel id="classes" icon="GraduationCap" title="Class sizes" note={`Students per class, ${shortDate(plan.class_sizes.as_of)}`}>
                <div className="space-y-2.5">
            {cs.grades.map((g) => {
              const size = g.n / g.t;
              const t = targetFor(plan.class_sizes.targets, g.g);
              const kind = !t ? null : size > t.hi ? "attention" : size < t.lo ? "quiet" : "done";
              return (
                <Bar key={g.g} value={size} max={26} label={<span className="flex flex-wrap items-center gap-2">Grade {g.g}: {g.n} students, {g.t} classes
                  {kind && <StatusPill kind={kind}>{kind === "done" ? `In range ${t!.range}` : kind === "attention" ? `Above ${t!.range}` : `Below ${t!.range}`}</StatusPill>}</span>}
                  note={`${size.toFixed(1)} per class`} />
              );
            })}
                </div>
                {research && <p className="mt-3 text-xs text-stone-500">The School Committee&apos;s target ranges are {plan.class_sizes.targets.map((t) => `${t.range} in grades ${t.grades}`).join(", ")}. <Src c={plan.class_sizes.cite} /></p>}
              </Panel>
              {fte.length > 0 && (
                <Panel id="staff" icon="Briefcase" title="Who works here" note={`Full-time equivalents, ${fy(fteYear)}`}>
            <div className="space-y-2">
              {fte.map((r) => <Bar key={r.role} value={r.v} max={Math.max(...fte.map((x) => x.v))} label={r.role} note={`${r.v.toFixed(1)} FTE`} />)}
            </div>
                  {swd && <p className="mt-3 text-sm text-stone-600">{swd[1]} students with disabilities ({fy(Number(swd[0].split("|")[1]))}).</p>}
                  {research && <p className="mt-2 text-xs text-stone-500">Staff from the district&apos;s budget book; students with disabilities from the state count.</p>}
                </Panel>
              )}
            </div>
          </Chapter>
        )}

        {/* ---------------- the money ---------------- */}
        <Chapter id="money" title={`What does ${school.short} cost?`}
          answer={<>{millions(now.total, 2)} is charged to the building in {fy(year)}{students ? `, about ${money(now.total / students)} per student` : ""}. {people}% of it pays people.
            {" "}Costs the district shares, such as busing and special education tuition, come on top.</>}>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel icon="Banknote" title={`Where the money goes, ${fy(year)}`} note={now.basis === "approved" ? "Approved budget" : "Budget"}>
            <div className="space-y-3">
              {BUCKETS.map((b) => {
                const v = now.of(b.id), sp = now.of(b.id, true);
                return (
                  <div key={b.id}>
                    <Bar value={v} max={maxBucket} label={<span className="flex items-center gap-1.5"><Icon name={BUCKET_ICON[b.id]} size={14} className="text-[var(--brand)]" />{b.label}
                      <Help label={`About ${b.label.toLowerCase()}`}>{b.means}</Help></span>} />
                    <p className="mt-0.5 pl-1 text-xs text-stone-500">
                      {Math.round((v / Math.max(now.total, 1)) * 100)}% of the building&apos;s budget{students ? `, ${money(v / students)} per student` : ""}
                      {sp > 0 ? <>. Special education: {money(sp)}</> : null}
                    </p>
                  </div>
                );
              })}
            </div>
              {research && <p className="mt-4 text-xs text-stone-500">From the district&apos;s budget book: every account charged to this building, sorted by its account code
                (operations and maintenance accounts are the building, salary accounts are people, the rest are programs and materials).</p>}
            </Panel>
            {latest && (
              <Panel id="this-year" icon="CalendarDays" title={left < 0 ? `This year: ${money(-left)} over budget` : `This year: ${money(left)} left`}
                note={`Dark is spent, light is committed, as of ${shortDate(latest.as_of)}`}>
            <div className="space-y-3">
              {byBucket.filter((b) => b.budget > 0).map((b) => (
                <div key={b.id}>
                  <Bar value={b.spent} part={b.committed} max={Math.max(b.budget, b.spent + b.committed)}
                    label={<span className="flex items-center gap-1.5"><Icon name={BUCKET_ICON[b.id]} size={14} className="text-[var(--brand)]" />{b.label}</span>}
                    note={signed(b.left)} />
                  <p className="mt-0.5 pl-1 text-xs text-stone-500">
                    {money(b.spent)} spent and {money(b.committed)} committed of {money(b.budget)}
                    {b.left < 0 && <> <StatusPill kind="urgent">Over budget</StatusPill></>}
                    {b.spedLeft < -1000 ? <>; special education accounts are {money(-b.spedLeft)} over</> : null}
                  </p>
                </div>
              ))}
            </div>
                {research &&
            <p className="mt-3 text-xs text-stone-500">
              Dark bar: spent so far. Light bar: committed (contracts and the rest of the year&apos;s payroll). The figure on the right is
              what is left after both; a minus means the accounts need more than their budget.
              {yearBudget && Math.abs(yearBudget - now.total) > 1000 ? ` ${school.short}'s accounts now carry ${money(yearBudget)}, not the ${money(now.total)} in the budget book: the district moves money between accounts and locations during the year.` : ""} <Src c={reportCite} />
            </p>
                }
              </Panel>
            )}
          </div>
          <div className="mt-3">
            <Fold sub id="shared" open={research} title="Costs shared by the whole district" gist={`${millions(sharedTotal, 1)}, about ${money(sharedTotal / k8Students)} per student`}>
              <div className="max-w-3xl">
            <p className="text-sm leading-relaxed text-stone-700">
              Some costs aren&apos;t charged to any one school: special education tuition for students placed outside the district,
              busing, most utilities and maintenance contracts, insurance, technology and the central office. Spread over all{" "}
              {k8Students.toLocaleString("en-US")} PreK-8 students, that is about {money(sharedTotal / k8Students)} per student on
              top of {school.short}&apos;s {students ? money(now.total / students) : "own"}.
            </p>
            <div className="mt-4 space-y-2">
              {BUCKETS.map((b) => <Bar key={b.id} tone="muted" value={sharedOf(b.id)} max={Math.max(...BUCKETS.map((x) => sharedOf(x.id)), 1)}
                label={<span className="flex items-center gap-1.5"><Icon name={BUCKET_ICON[b.id]} size={14} className="text-stone-400" />{b.label}</span>} />)}
            </div>
            <p className="mt-3 text-xs text-stone-500">The per-student share is an even split for comparison; the district does not divide these costs by school.</p>
              </div>
            </Fold>
            {latest && reports.length > 1 && (
              <Fold sub id="months" open={research} title="This year month by month" gist={over.length ? `${over.length} accounts over budget` : "No account over budget"}>
                <h4 className="text-sm font-medium text-stone-900">Left after commitments</h4>
                <ul className="mt-2 flex flex-wrap gap-2 text-sm tabular-nums">
                  {reports.map((r) => {
                    const v = months.get(r.id);
                    return v === undefined ? null : (
                      <li key={r.id} className="rounded-lg bg-stone-50 px-3 py-1.5">
                        <Link href={`/documents/${r.document_id}?page=${r.first_page}`} className="hover:underline">
                          <span className="text-xs text-stone-500">{new Date(r.as_of + "T12:00:00").toLocaleDateString("en-US", { month: "short" })}</span>{" "}
                          <span className={v < 0 ? "font-medium text-stone-900" : "text-stone-800"}>{signed(v)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                {over.length > 0 && <>
                  <h4 className="mt-5 text-sm font-medium text-stone-900">Accounts over budget</h4>
                  <div className="max-w-3xl">
              <ul className="mt-3 divide-y divide-stone-100 text-sm">
                {over.map((l) => (
                  <li key={l.account} className="flex flex-wrap items-baseline justify-between gap-2 py-1.5">
                    <span className="text-stone-700">{l.description.toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}
                      <span className="text-xs text-stone-500"> · {BUCKETS.find((b) => b.id === l.bucket)?.label}{l.sped ? ", special education" : ""}</span></span>
                    <span className="tabular-nums text-stone-900">{signed(l.budget_balance)}{" "}
                      <Link href={`/documents/${latest.document_id}?page=${l.page}`} className="text-xs text-stone-500 underline decoration-stone-300">p. {l.page}</Link></span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-stone-500">Budget minus spending and commitments, from the district&apos;s monthly report. Districts often move money between
                accounts during the year, so an account over budget is not by itself a problem; the total for the district is what has to balance.</p>
                  </div></>}
              </Fold>
            )}
            {trend.length > 0 && (
              <Fold sub id="years" open={research} title="Each year&apos;s budget and spending" gist={`${fy(trend[0].y)} ${millions(trend[0].total, 2)} to ${fy(trend.at(-1)!.y)} ${millions(trend.at(-1)!.total, 2)}`}>
                <div className="overflow-x-auto">
          <table className="mt-3 w-full text-sm tabular-nums">
            <thead><tr className="text-left text-xs text-stone-500"><th className="pb-2 font-medium">Year</th><th className="pb-2 font-medium">What</th>
              {BUCKETS.map((b) => <th key={b.id} className="pb-2 text-right font-medium">{b.label}</th>)}<th className="pb-2 text-right font-medium">Total</th>
              <th className="pb-2 text-right font-medium">Special education</th></tr></thead>
            <tbody>{trend.map((t) => (
              <tr key={`${t.y}-${t.kind}`} className="border-t border-stone-100">
                <td className="py-1.5">{fy(t.y)}</td>
                <td className="py-1.5 text-stone-600">{t.kind === "actual" ? "Spent" : t.basis === "approved" ? "Approved" : "Budget"}</td>
                {BUCKETS.map((b) => <td key={b.id} className="py-1.5 text-right">{millions(t.of(b.id), 2)}</td>)}
                <td className="py-1.5 text-right font-medium">{millions(t.total, 2)}</td>
                <td className="py-1.5 text-right text-stone-600">{millions(BUCKETS.reduce((x, b) => x + t.of(b.id, true), 0), 2)}</td>
              </tr>
            ))}</tbody>
          </table>
          <p className="mt-2 text-xs text-stone-500">From the district&apos;s budget books. Years start where the books print full account codes (needed to sort
            salaries from other costs); &ldquo;Spent&rdquo; is the year&apos;s actual spending, the others are the budget.</p>
                </div>
              </Fold>
            )}
          </div>
        </Chapter>

        {/* ---------------- results ---------------- */}
        <Chapter id="results" title="How are students doing?"
          answer={<>{tested ? "The state publishes test results for each school, but they are not on this site yet." : `State tests start in grade 3, so ${school.short}'s children don't take them yet.`}
            {" "}These are the results for all of Southborough&apos;s K-8 schools together.</>}>
          <div className="grid gap-3 sm:grid-cols-2">
            {elaRank && <Versus icon="BookOpen" label="Reading, all schools" year={String(elaRank.year)} home={elaRank.value} state={elaRank.state} fmt={(n) => `${Math.round(n)}%`} rank="Grades 3-8 meeting expectations (MCAS)" />}
            {mathRank && <Versus icon="Calculator" label="Math, all schools" year={String(mathRank.year)} home={mathRank.value} state={mathRank.state} fmt={(n) => `${Math.round(n)}%`} rank="Grades 3-8 meeting expectations (MCAS)" />}
          </div>
          <p className="mt-3 text-sm"><Link href="/schools#compare" className="text-[var(--brand)] hover:underline">How the district compares with nearby towns →</Link></p>
        </Chapter>

        {/* ---------------- the building ---------------- */}
        <Chapter id="building" title="What does the building need?"
          answer={<>{id === "neary" ? `A renovation is being planned, with options from ${millions(Math.min(...nearyCosts), 0)} to ${millions(Math.max(...nearyCosts), 0)}.` : active.length ? `${active.map((p) => p.name).join(" and ")} ${active.length > 1 ? "are" : "is"} under way.` : "No building project is under way right now."}
            {capital ? ` The draft ten-year plan sets aside ${millions(capital.total, 1)} for ${school.short}.` : ""}</>}>
          <div className="grid gap-4 lg:grid-cols-2">
            {id === "neary" && <Panel icon="School" title="The renovation: the options"><NearyOptions neary={plan.long_term.neary} research={research} /></Panel>}
            <div className={id === "neary" ? "space-y-4" : "contents"}>
            {projects.length > 0 && (
              <Panel icon="Hammer" title="Projects now">
                <div className="text-sm text-stone-700">
              <ul className="mt-2 space-y-3">
                {projects.map((p) => (
                  <li key={p.name}>
                    <div className="flex flex-wrap items-center gap-2 font-medium text-stone-900">{p.name}
                      <StatusPill kind={p.status === "done" ? "done" : "active"}>{p.status === "done" ? "Done" : "Under way"}</StatusPill></div>
                    <p className="mt-1 leading-relaxed"><Rich>{p.text}</Rich> <Cite c={p.text_cite ?? plan.current_year.projects.cite} /></p>
                    <p className="mt-1 text-xs text-stone-500">{money(p.allocated)} approved, {money(p.spent)} spent, {money(p.committed)} committed.</p>
                  </li>
                ))}
              </ul>
                </div>
              </Panel>
            )}
            <Panel icon="Construction" title="In the ten-year plan" note={plan.long_term.capital_plan.title}>
              {capital ? <p className="text-sm leading-relaxed text-stone-700"><span className="font-semibold text-stone-900">{millions(capital.total, 1)}.</span> {capital.text} <Cite c={plan.long_term.capital_plan.cite} /></p>
                : <p className="text-sm text-stone-500">Nothing listed for this building.</p>}
              <p className="mt-3 text-sm"><Link href="/schools#long-term" className="text-[var(--brand)] hover:underline">The plan for every school, year by year →</Link></p>
            </Panel>
            </div>
          </div>
        </Chapter>

        {/* ---------------- what's ahead ---------------- */}
        <Chapter id="next" title="What happens next?"
          answer={datesAnswer(dates, school.short)}>
          {dates.length > 0 && (
            <Panel icon="CalendarDays" title="Dates to know">
              <DateList events={dates} research={research} />
            </Panel>
          )}
          <p className="mt-3 text-sm"><Link href="/schools#people" className="text-[var(--brand)] hover:underline">Who decides about the schools →</Link></p>
        </Chapter>
        <SimpleFoot research={research} />
      </div>
    </div>
  );
}
