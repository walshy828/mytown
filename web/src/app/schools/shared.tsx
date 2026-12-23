/** The pieces every Schools page opens with, so /schools and each school read as one family (docs/visual-language.md §13). */
import Link from "next/link";
import { FoldLine } from "@/components/fold";
import { Line } from "@/components/home-five";
import { More } from "@/components/more";
import { SchoolTabs } from "@/components/school-tabs";
import { StepBar } from "@/components/topic-row";
import { Empty } from "@/components/ui";
import { BodyIcon, Icon } from "@/components/visual";
import { inArea } from "@/lib/areas";
import type { TopicScore } from "@/lib/priority";
import type { SchoolsPlan } from "@/lib/schools";
import type { TopicCardInfo } from "@/lib/topic-cards";
import { Bar, millions, Src } from "./parts";

type School = SchoolsPlan["schools"][number];
type Event = SchoolsPlan["calendar"]["events"][number];

/** Names in the budget books and staff tables for each K-8 school id in schools.yaml. */
export const SITE: Record<string, string> = { finn: "Finn School", woodward: "Woodward School", neary: "Neary School", trottier: "Trottier Middle School" };
export const STAT_NAME: Record<string, string> = { finn: "Finn", woodward: "Woodward", neary: "Neary", trottier: "Trottier" };
export const ROLES = ["K-5 teachers", "Grades 6-8 academic teachers", "Specialists", "Special education staff", "Administration", "Support staff"];

export const todayHere = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** "Schools" and the school tabs in the same place on every page; a school's own name goes on the line below. */
export function SchoolHead({ schools, at, name, line }: { schools: School[]; at: string | null; name?: string; line?: React.ReactNode }) {
  const label = "text-2xl font-semibold tracking-tight text-stone-900";
  return (
    <div className="pb-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
        {name ? <p aria-hidden className={`${label} max-sm:hidden`}>Schools</p> : <h1 className={label}>Schools</h1>}
        <div className="min-w-0 max-sm:w-full"><SchoolTabs schools={schools} at={at} /></div>
      </div>
      {name && (
        <div className="mt-2.5 flex flex-wrap items-baseline gap-x-3">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--brand-ink)]">{name}</h1>
          {line && <p className="text-sm text-stone-600">{line}</p>}
        </div>
      )}
    </div>
  );
}

/** Four or five Stats in one row; two to a row below `lg`, where an odd one out takes the full width. */
export function StatStrip({ children }: { children: React.ReactNode }) {
  return (
    <div id="glance" className="grid scroll-mt-28 grid-cols-2 gap-px overflow-hidden rounded-2xl border border-stone-200 bg-stone-200 shadow-sm max-lg:[&>*:last-child:nth-child(odd)]:col-span-2 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {children}
    </div>
  );
}

/** Catch-all topics (a board's routine business) hold no decision of their own. */
const CATCH_ALL = /-(general|operations)$/;
export const mentions = (text: string, s: School) => new RegExp(s.regional ? `${s.short}|regional` : s.short, "i").test(text);

/** The open school topics, highest ranked first, without catch-alls or a second topic of the same name. */
export function decidingTopics(scores: TopicScore[]): TopicScore[] {
  const seen = new Set<string>();
  return scores.filter((t) => {
    if (t.status === "closed" || !inArea(t, "schools") || CATCH_ALL.test(t.topic_id) || seen.has(t.title)) return false;
    seen.add(t.title);
    return true;
  });
}

/** What is being decided for one school: topics that name it first, then the ones that name no school. */
export function topicsFor(scores: TopicScore[], schools: School[], school: School): { topic: TopicScore; own: boolean }[] {
  const all = decidingTopics(scores).map((topic) => ({ topic, text: `${topic.title} ${topic.topic_id}` }));
  const others = schools.filter((s) => s.id !== school.id);
  // The K-8 budget isn't Algonquin's, and "elementary" stops at Neary.
  const notOurs = school.regional ? /K-8|elementary|^southborough-/i : school.id === "trottier" ? /elementary/i : /middle school/i;
  const own = all.filter((x) => mentions(x.text, school));
  const shared = all.filter((x) => !own.includes(x) && !others.some((s) => mentions(x.text, s)) && !notOurs.test(x.text));
  return [...own.map((x) => ({ topic: x.topic, own: true })), ...shared.map((x) => ({ topic: x.topic, own: false }))];
}

/** The first `n` for the card: topics with a step dated in the next four months come first, since those are really being decided. */
export function soonest<T extends { topic: TopicScore }>(topics: T[], cards: Map<string, TopicCardInfo>, n: number, today = todayHere()): T[] {
  const limit = new Date(Date.parse(today) + 120 * 864e5).toISOString().slice(0, 10);
  const soon = (t: T) => { const d = cards.get(t.topic.topic_id)?.next?.date; return !!d && d <= limit; };
  return [...topics.filter(soon), ...topics.filter((t) => !soon(t))].slice(0, n);
}

/** Most topics under What's being decided; the committees' headlines sit below them. */
const DECIDING = 2;

/**
 * The topics really being decided now: a step dated in the next four months, or a vote in the last six weeks. Often none
 * outside budget season; the committees' card then says more (`roomy`) and, with no decisions at all, shows six meetings, not four.
 */
export function decidingNow<T extends { topic: TopicScore }>(topics: T[], cards: Map<string, TopicCardInfo>, today = todayHere()): { topics: T[]; headlines: number; roomy: boolean } {
  const ago = (n: number) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);
  const live = topics.filter(({ topic }) => {
    const c = cards.get(topic.topic_id);
    return (!!c?.next?.date && c.next.date >= ago(30) && c.next.date <= ago(-120)) || (c?.last?.kind === "done" && !!c.last.date && c.last.date >= ago(45));
  });
  const shown = soonest(live, cards, DECIDING, today);
  return { topics: shown, headlines: shown.length ? 4 : 6, roomy: shown.length < DECIDING };
}

/** Dates ahead that matter to one school: its own committee's, the town's, and none that name another school. */
export function datesFor(events: Event[], schools: School[], school: School, today = todayHere()): Event[] {
  const others = schools.filter((s) => s.id !== school.id);
  const skip = school.regional ? ["school-committee", "esbc"] : ["regional-school-committee"];
  return events.filter((e) => e.date >= today && (mentions(e.what, school) || (!skip.includes(e.body ?? "") && !others.some((s) => mentions(e.what, s)))));
}

/** First screen, left: the open decisions with the last and next step of each, and the next date underneath. */
export function DecidingCard({ topics, cards, next, total, className = "" }: {
  topics: { topic: TopicScore; /** Say whose it is, when the page is about one school. */ tag?: string }[];
  cards: Map<string, TopicCardInfo>; next?: Event; total: number; className?: string;
}) {
  return (
    <section aria-labelledby="deciding" className={`flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}>
      <div className="flex items-center justify-between gap-3 bg-[var(--brand)] px-4 py-2.5 text-white md:px-5">
        <h2 id="deciding" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight"><Icon name="Gavel" size={18} className="text-[var(--accent)]" />What&apos;s being decided</h2>
        <Link href="/topics?area=schools" className="shrink-0 whitespace-nowrap rounded-full border border-white/30 px-3 py-1 text-sm hover:bg-white/10">All {total}<span className="max-sm:sr-only"> school topics</span> →</Link>
      </div>
      {topics.length ? (
        <ul className="flex flex-1 flex-col divide-y divide-stone-100">
          {topics.map(({ topic: t, tag }, i) => {
            const info = cards.get(t.topic_id);
            return (
              <li key={t.topic_id} className={`relative flex flex-1 flex-col justify-center gap-1.5 px-4 py-2.5 transition-colors hover:bg-stone-50 md:px-5 ${i > 2 ? "max-lg:hidden" : ""}`}>
                <h3 className="font-display text-base font-semibold leading-snug text-stone-900 sm:text-[17px]">
                  <Link href={`/topics/${t.topic_id}`} className="after:absolute after:inset-0 hover:underline">{t.title}</Link>
                  {tag && <span className="ml-2 whitespace-nowrap font-sans text-xs font-normal text-stone-500">{tag}</span>}</h3>
                <div className="grid gap-x-5 gap-y-0.5 xl:grid-cols-2 [&>*]:min-w-0 xl:[&>*]:grid-cols-[1.125rem_max-content_minmax(0,1fr)] xl:[&>*>*:last-child]:line-clamp-2">
                  {info?.last && <Line kind={info.last.kind} s={info.last} />}
                  {info?.next ? <Line kind="next" s={info.next} overdue={info.next.overdue} /> : <p className="text-sm text-stone-500">No next step announced yet.</p>}
                </div>
                {info?.progress && <StepBar steps={info.progress.steps} />}
              </li>
            );
          })}
        </ul>
      ) : <div className="p-4"><Empty>No school topics yet.</Empty></div>}
      {next && (
        <a href="#next" className="flex items-baseline gap-2 border-t border-stone-100 bg-stone-50 px-4 py-2.5 text-sm hover:bg-stone-100 md:px-5">
          <Icon name="CalendarClock" size={14} className="translate-y-0.5 text-[var(--brand)]" />
          <span className="min-w-0"><span className="font-semibold text-stone-900">Next date, {day(next.date)}:</span> <span className="text-stone-700">{next.what}</span></span>
        </a>
      )}
    </section>
  );
}

/** Dated steps ahead: the date in its own column, so the eye runs down it. */
function Dates({ events, research }: { events: Event[]; research: boolean }) {
  return (
    <ol className="divide-y divide-stone-100">
      {events.map((e) => (
        <li key={e.date + e.what} className="grid grid-cols-[3.75rem_minmax(0,1fr)] gap-3 py-2 text-sm">
          <span className="font-semibold tabular-nums text-[var(--brand)]">{day(e.date)}</span>
          <span className="flex items-start gap-1.5 text-stone-800">{e.body && <BodyIcon slug={e.body} name={e.what} className="mt-0.5 shrink-0 text-stone-500" />}<span>{e.what} {research && <Src c={e.cite} />}</span></span>
        </li>
      ))}
    </ol>
  );
}

/** Every date in Research; in Simple the first five, unless that would hide only one. */
export function DateList({ events, research }: { events: Event[]; research: boolean }) {
  const cut = research || events.length <= 6 ? events.length : 5;
  return (
    <>
      <Dates events={events.slice(0, cut)} research={research} />
      {cut < events.length && <More count={events.length - cut} noun="dates"><Dates events={events.slice(cut)} research={research} /></More>}
    </>
  );
}

/** "6 dates on the calendar matter for Finn, including the budget vote ..." */
export function datesAnswer(events: Event[], short: string) {
  if (!events.length) return "No dates are on the calendar yet.";
  const vote = events.find((e) => e.body === "town-meeting"), one = events.length === 1;
  return `${events.length} date${one ? "" : "s"} on the calendar matter${one ? "s" : ""} for ${short}${vote ? `, including the budget vote at Town Meeting on ${day(vote.date)}` : ""}.`;
}

/** The renovation choices for Neary, on /schools and on Neary's own page. */
export function NearyOptions({ neary, research }: { neary: SchoolsPlan["long_term"]["neary"]; research: boolean }) {
  const max = Math.max(...neary.options.map((o) => o.amount));
  return (
    <>
      <div className="space-y-2.5">
        {neary.options.map((o) => <Bar key={o.name} label={<>{o.name}{o.note && <span className="block text-xs text-stone-500">{o.note}</span>}</>} value={o.amount} max={max} note={millions(o.amount, 1)} />)}
      </div>
      {research ? <p className="mt-3 text-sm text-stone-700">{neary.text} <Src c={neary.cite} /> <Src c={neary.soi_cite}>State aid decision</Src></p>
        : <div className="mt-2"><FoldLine line={<span className="text-sm font-medium text-[var(--brand)]">What each option covers</span>}><p className="text-sm text-stone-700">{neary.text}</p></FoldLine></div>}
      <p className="mt-2 text-sm"><Link href="/topics/neary-school-project" className="text-[var(--brand)] hover:underline">Follow the Neary School project →</Link></p>
    </>
  );
}
