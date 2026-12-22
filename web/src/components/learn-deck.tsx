/**
 * Home's "Get to know your town": six short lessons, one open at a time, each a question with a plain answer, a small
 * picture drawn from the site's own data and a link to the page that goes deeper. A different one opens each day, with
 * a money word of the day beside it. To add a lesson, add a function below that returns a Lesson (or null when its data is
 * missing) and list it in `getLessons`. No AI: every figure comes from the page the lesson links to.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { GLOSSARY } from "@/lib/budget-help";
import { getFiscalMetrics, getSchoolStats } from "@/lib/dashboard";
import { getProjects, projectSize } from "@/lib/development";
import { getGolf } from "@/lib/golf";
import { num } from "@/lib/police-shared";
import { getPoliceMix } from "@/lib/police";
import { getSchoolsPlan } from "@/lib/schools";
import { spendingByGroup, SPENDING_GROUPS, spendingTotal, spendingYears } from "@/lib/town-numbers";
import type { IconName } from "@/lib/visual";
import { PickOne } from "./pick-one";
import { fmtDate, usd } from "./ui";
import { BodyIcon, Icon } from "./visual";

type Lesson = { id: string; subject: string; icon: IconName; question: string; answer: ReactNode; picture: ReactNode; href: string; go: string };

// ---------------- small pictures (identity in the brand color, never a status color; the number beside every shape) ----------------

/** Rows of one measure: label, bar, value. */
function Bars({ rows, caption }: { rows: { label: string; n: number; say: string }[]; caption: string }) {
  const most = Math.max(...rows.map((r) => r.n), 1);
  return (
    <figure>
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.label} className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_3.5rem] items-center gap-2.5 text-sm">
            <span className="leading-tight text-stone-700">{r.label}</span>
            <span aria-hidden className="h-4 rounded bg-stone-100">
              <span className={`block h-full rounded ${i === 0 ? "bg-[var(--brand)]" : "bg-[var(--brand)]/55"}`} style={{ width: `${Math.max(2, (100 * r.n) / most)}%` }} />
            </span>
            <span className="text-right font-semibold tabular-nums text-stone-900">{r.say}</span>
          </li>
        ))}
      </ul>
      <figcaption className="mt-3 text-xs text-stone-500">{caption}</figcaption>
    </figure>
  );
}

/** A few years of one figure as columns, the value over each. */
function Columns({ pts, caption }: { pts: { x: string; n: number }[]; caption: string }) {
  const most = Math.max(...pts.map((p) => p.n), 1);
  return (
    <figure>
      <ol className="flex h-40 items-end gap-2 sm:gap-3">
        {pts.map((p, i) => (
          <li key={p.x} className="flex h-full flex-1 flex-col items-center justify-end text-xs">
            <span className="mb-1 font-semibold tabular-nums text-stone-900">{(p.n / 1000).toFixed(1)}k</span>
            <span aria-hidden className={`w-full rounded-t ${i === pts.length - 1 ? "bg-[var(--brand)]" : "bg-[var(--brand)]/45"}`} style={{ height: `${(70 * p.n) / most}%` }} />
            <span className="mt-1 text-stone-500">{p.x}</span>
          </li>
        ))}
      </ol>
      <figcaption className="mt-3 text-xs text-stone-500">{caption}</figcaption>
    </figure>
  );
}

// ---------------- the lessons ----------------

async function money(): Promise<Lesson | null> {
  const fiscal = await getFiscalMetrics();
  const fy = spendingYears(fiscal).at(-1), total = fy ? spendingTotal(fiscal, fy) : null;
  if (!fy || !total) return null;
  const by = spendingByGroup(fiscal, fy);
  const rows = SPENDING_GROUPS.map((g) => ({ label: g.id === "fixed-costs" ? "Benefits and insurance" : g.label, n: by.get(g.id) ?? 0 }))
    .filter((r) => r.n > 0).sort((a, b) => b.n - a.n)
    .map((r) => ({ ...r, say: `${Math.round((100 * r.n) / total)}¢` }));
  if (rows.length < 3) return null;
  return {
    id: "money", subject: "Money", icon: "Banknote", question: "Where does each town dollar go?",
    answer: <>Out of every dollar the town spent in fiscal year {fy}, about <strong>{rows[0].say}</strong> went to {rows[0].label.toLowerCase()}. The whole year came to {usd(total)}.</>,
    picture: <Bars rows={rows} caption={`Cents of each dollar spent, FY${fy}, as the town reported it to the state. Rounded.`} />,
    href: "/budget", go: "See the budget and your tax bill",
  };
}

async function schools(): Promise<Lesson | null> {
  const plan = getSchoolsPlan(), stats = await getSchoolStats();
  if (!plan) return null;
  const years = [...stats.keys()].filter((k) => k.startsWith("enrollment|")).map((k) => Number(k.split("|")[1]));
  const fy = Math.max(...years);
  const list = plan.schools.map((s) => ({ ...s, n: stats.get(`enrollment|${fy}|${s.id === "algonquin" ? "Algonquin (Southborough students)" : s.short}|`) }));
  if (!list.some((s) => s.n)) return null;
  return {
    id: "schools", subject: "Schools", icon: "GraduationCap", question: "Which school do kids go to, and when?",
    answer: <>Children move through four town schools, a few grades in each, then go to Algonquin, the high school Southborough shares with Northborough.</>,
    picture: (
      <figure>
        <ol className="space-y-1.5">
          {list.map((s) => (
            <li key={s.id}>
              <Link href={`/schools/${s.id}`} className="flex items-center gap-3 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-sm hover:border-[var(--brand)]">
                <span className="w-14 shrink-0 font-display text-base font-semibold text-[var(--brand)]">{s.grades}</span>
                <span className="flex-1 font-medium text-stone-900">{s.short}</span>
                {s.n && <span className="tabular-nums text-stone-600">{num(s.n)} students</span>}
              </Link>
            </li>
          ))}
        </ol>
        <figcaption className="mt-3 text-xs text-stone-500">Grades and students, FY{fy}. Algonquin counts Southborough students only.</figcaption>
      </figure>
    ),
    href: "/schools", go: "See how the schools are doing",
  };
}

const VOTE_STEPS = [
  { who: "Select Board", what: "sets the list of questions, called the warrant" },
  { who: "Advisory Committee", what: "studies each one and recommends yes or no" },
  { who: "Town Meeting", what: "debates and votes: any registered voter can come" },
];

function townMeeting(): Lesson {
  return {
    id: "town-meeting", subject: "Town Meeting", icon: "Vote", question: "Who gets the final vote on the budget?",
    answer: <>You do. Southborough has an <strong>open Town Meeting</strong>: any registered voter can attend, speak and vote on the budget, zoning and big purchases. Ten voters can put a question on the annual list.</>,
    picture: (
      <ol>
        {VOTE_STEPS.map((s, i) => (
          <li key={s.who} className="relative flex gap-3 pb-5 last:pb-0">
            {i < VOTE_STEPS.length - 1 && <span aria-hidden className="absolute bottom-0 left-5 top-10 w-px bg-stone-300" />}
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${i === VOTE_STEPS.length - 1 ? "bg-[var(--brand)] text-white" : "border border-stone-300 bg-white text-[var(--brand)]"}`}>
              <BodyIcon name={s.who} size={19} className="" />
            </span>
            <p className="text-sm leading-snug text-stone-700"><span className="block font-semibold text-stone-900">{s.who}</span>{s.what}</p>
          </li>
        ))}
      </ol>
    ),
    href: "/learn/town-meeting", go: "How Town Meeting works",
  };
}

async function building(): Promise<Lesson | null> {
  const { projects } = await getProjects();
  if (!projects.length) return null;
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: "building", subject: "Development", icon: "Building2", question: "What could be built in town?",
    answer: <>{projects.length === 1 ? "One project is" : `${projects.length} projects are`} on record with the boards that review building plans. Hearings are open to the public, and neighbors can comment before a vote.</>,
    picture: (
      <ul className="space-y-1.5">
        {projects.slice(0, 4).map((t) => {
          const size = projectSize(t), d = t.data.next_deadline?.date;
          return (
            <li key={t.topic_id}>
              <Link href={`/topics/${t.topic_id}`} className="flex items-start gap-2.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm leading-snug hover:border-[var(--brand)]">
                <Icon name="MapPin" size={16} className="mt-0.5 text-[var(--brand)]" />
                <span className="min-w-0"><span className="block font-medium text-stone-900">{t.title}</span>
                  <span className="text-stone-600">{[size, d && d >= today ? `next step ${fmtDate(d, { month: "short", day: "numeric" })}` : null].filter(Boolean).join(" · ") || `${t.meetings} meeting${t.meetings === 1 ? "" : "s"} so far`}</span></span>
              </Link>
            </li>
          );
        })}
      </ul>
    ),
    href: "/development", go: "See every project",
  };
}

function golf(): Lesson | null {
  const g = getGolf();
  const paid = g?.seasons.filter((s) => s.gross && s.share_printed).at(-1);
  if (!g || !paid) return null;
  return {
    id: "golf", subject: "Golf course", icon: "Flag", question: "Did you know the town owns a golf course?",
    answer: <>{g.name} has nine holes and is open to everyone. A company runs it and pays the town a share of what it takes in: <strong>{usd(paid.share_printed!)}</strong> for {paid.year}.</>,
    picture: <Columns pts={g.seasons.map((s) => ({ x: String(s.year), n: s.rounds }))} caption="Rounds played each year, in thousands." />,
    href: "/assets/golf", go: "See the course's money and plans",
  };
}

async function police(): Promise<Lesson | null> {
  const m = await getPoliceMix().catch(() => null);
  if (!m) return null;
  const rows = [...m.groups].sort((a, b) => b.n - a.n).map((g) => ({ label: g.label, n: g.n, say: num(g.n) }));
  return {
    id: "police", subject: "Police", icon: "Siren", question: "What is in the police log?",
    answer: <>The public log lists <strong>{num(m.total)}</strong> entries over the latest {m.days} days. The biggest group is {rows[0].label.toLowerCase()}.</>,
    picture: <Bars rows={rows} caption={`Public log entries, ${m.days} days to ${fmtDate(m.last, { month: "short", day: "numeric", year: "numeric" })}. The log is only part of all calls.`} />,
    href: "/police", go: "See the calls on a map",
  };
}

async function getLessons(): Promise<Lesson[]> {
  const all = await Promise.all([money(), schools(), townMeeting(), building(), golf(), police()]);
  return all.filter((x): x is Lesson => !!x);
}

// ---------------- the section ----------------

/** Whole days since 1970 for a town date: what turns the lesson and the word over each day. */
const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T12:00:00Z`) / 864e5);

export async function LearnDeck({ today }: { today: string }) {
  const lessons = await getLessons(), n = dayNumber(today);
  const pick = lessons[n % lessons.length];
  const words = Object.values(GLOSSARY), word = words[n % words.length];
  return (
    <section id="learn" aria-labelledby="learn-h" className="scroll-mt-20">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div>
          <h2 id="learn-h" className="font-display text-2xl font-semibold tracking-tight text-[var(--brand-ink)]">Get to know your town</h2>
          <p className="text-sm text-stone-600">Two minutes on how Southborough works. A new one opens each day, or pick your own.</p>
        </div>
        <Link href="/learn" className="text-sm text-[var(--brand)] hover:underline">All guides →</Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <PickOne label="Pick a subject" look="pills" start={pick.id} className="min-w-0" choices={lessons.map((l) => ({
          id: l.id,
          tab: <span className="inline-flex items-center gap-1.5"><Icon name={l.icon} size={15} />{l.subject}</span>,
          panel: (
            <article className="mt-3 grid gap-x-8 gap-y-5 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm md:min-h-[19rem] md:grid-cols-2 md:p-6">
              <div className="flex flex-col items-start">
                <h3 className="font-display text-2xl font-semibold leading-tight text-[var(--brand-ink)]">{l.question}</h3>
                <p className="mt-2.5 leading-relaxed text-stone-700">{l.answer}</p>
                <Link href={l.href} className="mt-4 inline-flex min-h-11 items-center rounded-full bg-[var(--brand)] px-4 text-sm font-medium text-white hover:bg-[var(--brand-ink)]">{l.go} →</Link>
              </div>
              <div className="self-center">{l.picture}</div>
            </article>
          ),
        }))} />
        <aside aria-label="Word of the day" className="flex flex-col rounded-2xl bg-[var(--brand)] p-5 text-white">
          <p className="flex items-center gap-1.5 text-sm text-white/75"><Icon name="BookOpen" size={15} />Word of the day</p>
          <p className="mt-2 font-display text-2xl font-semibold leading-tight text-[var(--accent)]">{word.term}</p>
          <p className="mt-2 text-sm leading-relaxed text-white/90">{word.text}</p>
          <Link href="/learn/money-terms" className="mt-auto pt-4 text-sm font-medium underline decoration-white/40 underline-offset-4 hover:decoration-white">More town money words →</Link>
        </aside>
      </div>
    </section>
  );
}
