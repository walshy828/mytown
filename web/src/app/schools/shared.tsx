/** The pieces every Schools page opens with, so /schools and each school read as one family (docs/visual-language.md §13). */
import Link from "next/link";
import { FamilyBar } from "@/components/family-tabs";
import { FoldLine } from "@/components/fold";
import { More } from "@/components/more";
import { SchoolTabs } from "@/components/school-tabs";
import { soonest, TopicSteps } from "@/components/topic-steps";
import { BodyIcon } from "@/components/visual";
import { inArea } from "@/lib/areas";
import type { TopicScore } from "@/lib/priority";
import type { SchoolsPlan } from "@/lib/schools";
import type { TopicCardInfo } from "@/lib/topic-cards";
import { Bar, millions, Src } from "./parts";

export { StatStrip } from "@/components/stat-strip";
export { soonest };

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
  return <FamilyBar label="Schools" front={!name} name={name} line={line} className="pb-2" tabs={<SchoolTabs schools={schools} at={at} />} />;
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

/** First screen, left: the open school decisions and the next date on the school calendar. */
export function DecidingCard({ next, total, ...rest }: Pick<React.ComponentProps<typeof TopicSteps>, "topics" | "cards" | "className"> & { next?: Event; total: number }) {
  return <TopicSteps {...rest} title="What's being decided" all={{ href: "/topics?area=schools", label: <>All {total}<span className="max-sm:sr-only"> school topics</span> →</> }}
    empty="No school topics yet." foot={next && { href: "#next", date: next.date, what: next.what }} />;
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
