import Link from "next/link";
import type { TopicScore } from "@/lib/priority";
import type { TopicCardInfo } from "@/lib/topic-cards";
import { Line } from "./home-five";
import { StepBar } from "./topic-row";
import { Empty, fmtDate } from "./ui";
import { Icon } from "./visual";

/** The first `n` for the card: topics with a step dated in the next four months come first, since those are really being decided. */
export function soonest<T extends { topic: TopicScore }>(topics: T[], cards: Map<string, TopicCardInfo>, n: number, today: string): T[] {
  const limit = new Date(Date.parse(today) + 120 * 864e5).toISOString().slice(0, 10);
  const soon = (t: T) => { const d = cards.get(t.topic.topic_id)?.next?.date; return !!d && d <= limit; };
  return [...topics.filter(soon), ...topics.filter((t) => !soon(t))].slice(0, n);
}

/**
 * The first screen's card of open topics, with the last and next step of each: What's being decided on the Schools
 * pages, What it is working on on a board's page.
 */
export function TopicSteps({ title, topics, cards, all, foot, empty, stacked, className = "" }: {
  title: string; topics: { topic: TopicScore; /** Say whose it is, when the page is about one school. */ tag?: string }[]; cards: Map<string, TopicCardInfo>;
  all?: { href: string; label: React.ReactNode }; /** The next date, on the card's last line. */ foot?: { href: string; date: string; what: string }; empty: string; /** Last above Next, for a narrow card. */ stacked?: boolean; className?: string;
}) {
  return (
    <section aria-labelledby="deciding" className={`flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}>
      <div className="flex items-center justify-between gap-3 bg-[var(--brand)] px-4 py-2.5 text-white md:px-5">
        <h2 id="deciding" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight"><Icon name="Gavel" size={18} className="text-[var(--accent)]" />{title}</h2>
        {all && <Link href={all.href} className="shrink-0 whitespace-nowrap rounded-full border border-white/30 px-3 py-1 text-sm hover:bg-white/10">{all.label}</Link>}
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
                <div className={`grid gap-x-5 gap-y-0.5 [&>*]:min-w-0 ${stacked ? "[&>*>*:last-child]:line-clamp-2" : "xl:grid-cols-2 xl:[&>*]:grid-cols-[1.125rem_max-content_minmax(0,1fr)] xl:[&>*>*:last-child]:line-clamp-2"}`}>
                  {info?.last && <Line kind={info.last.kind} s={info.last} />}
                  {info?.next ? <Line kind="next" s={info.next} overdue={info.next.overdue} /> : <p className="text-sm text-stone-500">No next step announced yet.</p>}
                </div>
                {info?.progress && <StepBar steps={info.progress.steps} />}
              </li>
            );
          })}
        </ul>
      ) : <div className="p-4"><Empty>{empty}</Empty></div>}
      {foot && (
        <a href={foot.href} className="flex items-baseline gap-2 border-t border-stone-100 bg-stone-50 px-4 py-2.5 text-sm hover:bg-stone-100 md:px-5">
          <Icon name="CalendarClock" size={14} className="translate-y-0.5 text-[var(--brand)]" />
          <span className="min-w-0"><span className="font-semibold text-stone-900">Next date, {fmtDate(foot.date, { month: "short", day: "numeric" })}:</span> <span className="text-stone-700">{foot.what}</span></span>
        </a>
      )}
    </section>
  );
}
