import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Help } from "@/components/help";
import { Rich } from "@/components/rich";
import { Loading, PageHeader, Section } from "@/components/ui";
import { Icon, StatusPill } from "@/components/visual";
import { getSchoolStats } from "@/lib/dashboard";
import {
  BUCKETS, getK8Money, getK8Reports, getLocationMonths, getReportLines, getSchoolsPlan, getSchoolTopics,
  type Bucket, type MoneyRow,
} from "@/lib/schools";
import type { IconName } from "@/lib/visual";
import { getView } from "@/lib/view";
import { getSchoolFive, getSchoolPosts } from "@/lib/school-news";
import { SchoolFiveCard, SchoolPostsList } from "@/components/school-five";
import { Bar, Figure, Frame, millions, money, shortDate, Src } from "../parts";

/** Location names in the budget books and staff tables for each K-8 school id in schools.yaml. */
const SITE: Record<string, string> = { finn: "Finn School", woodward: "Woodward School", neary: "Neary School", trottier: "Trottier Middle School" };
const STAT_NAME: Record<string, string> = { finn: "Finn", woodward: "Woodward", neary: "Neary", trottier: "Trottier" };
const ROLES = ["K-5 teachers", "Grades 6-8 academic teachers", "Specialists", "Special education staff", "Administration", "Support staff"];
const BUCKET_ICON: Record<Bucket, IconName> = { people: "Users", programs: "BookOpen", building: "Building2" };
const GRADE_ORDER = ["K", "1", "2", "3", "4", "5", "6", "7", "8"];
const SECTIONS = [["this-week", "This week"], ["glance", "At a glance"], ["classes", "Classes"], ["money", "The money"], ["this-year", "This year so far"],
  ["staff", "Staff"], ["building", "The building"], ["results", "Results"]] as const;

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

/** Which target range a grade falls in ("K-2" covers K, 1, 2). */
function targetFor(targets: { grades: string; range: string }[], grade: string) {
  const i = GRADE_ORDER.indexOf(grade);
  for (const t of targets) {
    const [a, b] = t.grades.split("-").map((g) => GRADE_ORDER.indexOf(g.trim()));
    if (i >= a && i <= b) {
      const [lo, hi] = t.range.split("-").map(Number);
      return { lo, hi, range: t.range };
    }
  }
  return null;
}

async function School({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const plan = getSchoolsPlan();
  const school = plan?.schools.find((s) => s.id === id && !s.regional);
  const site = SITE[id];
  if (!plan || !school || !site) notFound();

  const [rows, stats, reports, topics, view, five] = await Promise.all([getK8Money(), getSchoolStats(), getK8Reports(), getSchoolTopics(),
    getView(), getSchoolFive(id)]);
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
  const related = topics.filter((t) => t.title.toLowerCase().includes(school.short.toLowerCase()));
  const others = plan.schools.filter((s) => SITE[s.id] && s.id !== id);

  return (
    <div className="space-y-12">
      <PageHeader title={school.name}
        intro={<>Grades {school.grades}{school.principal ? <>, principal {school.principal}</> : null}. {school.note} This page puts
          together what the district&apos;s own records say about this building: its students and classes, what its budget pays for
          (people, programs and the building), how this year&apos;s spending is going, and what the building needs.</>}>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <Link href="/schools" className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline"><Icon name="School" size={14} />All schools</Link>
          {others.map((s) => <Link key={s.id} href={`/schools/${s.id}`} className="text-stone-600 hover:underline">{s.short}</Link>)}
        </p>
      </PageHeader>

      <nav aria-label="On this page" className="-mt-6 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {SECTIONS.map(([sid, label]) => <a key={sid} href={`#${sid}`} className="text-[var(--brand)] hover:underline">{label}</a>)}
      </nav>

      {/* ---------------- this week (newsletters) ---------------- */}
      <Section id="this-week" title="This week">
        <SchoolFiveCard five={five} name={school.short} research={research} from={`/schools/${id}`} feed={id} />
        {research && (
          <div className="mt-6">
            <h3 className="mb-2 font-semibold text-stone-900">Every item from the newsletters, last 75 days</h3>
            <SchoolPostsList posts={posts} from={`/schools/${id}`} />
          </div>
        )}
      </Section>

      {/* ---------------- at a glance ---------------- */}
      <Section id="glance" title="At a glance">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {cs && <Figure icon="Users" label="Students" value={students.toLocaleString("en-US")}
            note={<>{cs.preschool ? `${cs.pupils} in grades ${school.grades.replace("PreK-", "K-")} and ${cs.preschool} in preschool` : `Grades ${school.grades}`}, {shortDate(plan.class_sizes.as_of)}</>} />}
          {cs && <Figure icon="GraduationCap" label="Students per class" value={cs.ratio.toFixed(1)} note={<>{cs.teachers} classroom teachers</>} />}
          <Figure icon="Banknote" label={`Budget charged to the building, ${fy(year)}`} value={millions(now.total, 2)}
            note={students ? <>{money(now.total / students)} per student, before shared district costs</> : undefined} />
          {latest && <Figure icon="Clock" label={`Left this year, as of ${shortDate(latest.as_of)}`} value={signed(left)}
            note={left < 0 ? <>Over budget after spending and commitments</> : <>After spending and money already committed</>} />}
        </div>
      </Section>

      {/* ---------------- classes ---------------- */}
      {cs && (
        <Section id="classes" title="Classes">
          <div className="space-y-2 rounded-2xl border border-stone-200 bg-white p-5">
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
            <p className="pt-2 text-xs text-stone-500">
              Bars show students per homeroom class. The School Committee&apos;s target ranges are{" "}
              {plan.class_sizes.targets.map((t) => `${t.range} in grades ${t.grades}`).join(", ")}. <Src c={plan.class_sizes.cite} />
            </p>
          </div>
        </Section>
      )}

      {/* ---------------- money ---------------- */}
      <Section id="money" title="The money: what this school's budget pays for">
        <div className="grid gap-6 lg:grid-cols-2">
          <Frame icon="Banknote" kicker={`${fy(year)} ${now.basis === "approved" ? "approved budget" : "budget"}`} title={`${millions(now.total, 2)} charged to ${school.short}`}>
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
            <p className="mt-4 text-xs text-stone-500">From the district&apos;s budget book: every account charged to this building, sorted by its account code
              (operations and maintenance accounts are the building, salary accounts are people, the rest are programs and materials).</p>
          </Frame>

          <Frame icon="Landmark" kicker={`Shared costs, ${fy(year)}`} title={`${millions(sharedTotal, 1)} more is budgeted for the whole district`}>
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
          </Frame>
        </div>

        <div className="mt-6 overflow-x-auto rounded-2xl border border-stone-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-stone-900">{school.short} by bucket, each year</h3>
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
      </Section>

      {/* ---------------- this year so far ---------------- */}
      {latest && (
        <Section id="this-year" title="This year so far">
          <Frame icon="CalendarDays" kicker={`${fy(latest.fiscal_year)}, as of ${shortDate(latest.as_of)}`}
            title={left < 0 ? `${money(-left)} over budget at ${school.short}` : `${money(left)} left at ${school.short}`}>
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
            <p className="mt-3 text-xs text-stone-500">
              Dark bar: spent so far. Light bar: committed (contracts and the rest of the year&apos;s payroll). The figure on the right is
              what is left after both; a minus means the accounts need more than their budget.
              {yearBudget && Math.abs(yearBudget - now.total) > 1000 ? ` ${school.short}'s accounts now carry ${money(yearBudget)}, not the ${money(now.total)} in the budget book: the district moves money between accounts and locations during the year.` : ""} <Src c={reportCite} />
            </p>
            {reports.length > 1 && (
              <div className="mt-4 border-t border-stone-100 pt-3">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Left after commitments, month by month</h4>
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
              </div>
            )}
          </Frame>
          {over.length > 0 && (
            <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-5">
              <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="TriangleAlert" size={16} className="text-[var(--status-urgent)]" />Accounts over budget</h3>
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
            </div>
          )}
        </Section>
      )}

      {/* ---------------- staff ---------------- */}
      {fte.length > 0 && (
        <Section id="staff" title="Staff">
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <div className="space-y-2">
              {fte.map((r) => <Bar key={r.role} value={r.v} max={Math.max(...fte.map((x) => x.v))} label={r.role} note={`${r.v.toFixed(1)} FTE`} />)}
            </div>
            <p className="mt-3 text-xs text-stone-500">
              {fteTotal.toFixed(1)} full-time equivalents in {fy(fteYear)}, from the district&apos;s budget book.
              {swd ? ` ${swd[1]} students with disabilities (${fy(Number(swd[0].split("|")[1]))}, state count).` : ""}
            </p>
          </div>
        </Section>
      )}

      {/* ---------------- building ---------------- */}
      <Section id="building" title="The building">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-stone-200 bg-white p-5 text-sm text-stone-700">
            <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="Construction" size={16} className="text-[var(--brand)]" />Ten-year capital plan</h3>
            {capital ? <p className="mt-2 leading-relaxed"><span className="font-medium">{millions(capital.total, 1)}</span> planned. {capital.text} <Src c={plan.long_term.capital_plan.cite} /></p>
              : <p className="mt-2 text-stone-500">Nothing listed for this building.</p>}
            <p className="mt-2 text-xs text-stone-500">{plan.long_term.capital_plan.title}.</p>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-5 text-sm text-stone-700">
            <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name="Hammer" size={16} className="text-[var(--brand)]" />Projects now</h3>
            {projects.length ? (
              <ul className="mt-2 space-y-3">
                {projects.map((p) => (
                  <li key={p.name}>
                    <div className="flex flex-wrap items-center gap-2 font-medium text-stone-900">{p.name}
                      <StatusPill kind={p.status === "done" ? "done" : "active"}>{p.status === "done" ? "Done" : "Under way"}</StatusPill></div>
                    <p className="mt-1 leading-relaxed"><Rich>{p.text}</Rich> <Src c={p.text_cite ?? plan.current_year.projects.cite} /></p>
                    <p className="mt-1 text-xs text-stone-500">{millions(p.allocated, 2)} approved, {millions(p.spent, 2)} spent, {millions(p.committed, 2)} committed.</p>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-stone-500">No capital project under way.</p>}
          </div>
        </div>
      </Section>

      {/* ---------------- results ---------------- */}
      <Section id="results" title="Results">
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-5 text-sm text-stone-600">
          <p className="flex items-center gap-2"><Icon name="CircleDashed" size={16} className="text-stone-400" />
            Test results for each school are not on the site yet; the state publishes them and they are next.
            For now, see <Link href="/schools#compare" className="text-[var(--brand)] hover:underline">how the district compares</Link>.</p>
        </div>
        {related.length > 0 && (
          <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-5">
            <h3 className="font-semibold text-stone-900">Topics about {school.short}</h3>
            <ul className="mt-2 space-y-1 text-sm">{related.map((t) => <li key={t.topic_id}><Link href={`/topics/${t.topic_id}`} className="text-[var(--brand)] hover:underline">{t.title}</Link></li>)}</ul>
          </div>
        )}
      </Section>
    </div>
  );
}
