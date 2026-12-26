/**
 * The Southborough Five on Home: one list, all five on the first screen. Each row says what the topic is, the last
 * thing done, what is next and how far along it is; the topic page has the rest. Facts come from lib/topic-cards.ts,
 * the same ones /topics shows, so the two never disagree.
 */
import Link from "next/link";
import { type Area, getAreas } from "@/lib/areas";
import { getTopicScores, TOP_N, type TopicScore } from "@/lib/priority";
import { type CardStep, getTopicCards, type TopicCardInfo } from "@/lib/topic-cards";
import { STAGE_WORD } from "@/lib/headline-number";
import { EditorNote, HeatBadge, ScoreHelp, Sparkline } from "./priority";
import { firstSentence } from "./topic-bits";
import { RankMove, StepBar, when } from "./topic-row";
import { Empty, usd } from "./ui";
import { AreaMark, Icon } from "./visual";

export async function HomeFive({ research, className = "" }: { research: boolean; className?: string }) {
  const [scores, areas] = await Promise.all([getTopicScores(), getAreas()]);
  const open = scores.filter((t) => t.status !== "closed"), top = open.slice(0, TOP_N);
  const areaOf = new Map(areas.map((a) => [a.area_id, a]));
  const cards = await getTopicCards(top);
  return (
    <section aria-labelledby="five" data-tour="five" className={`flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}>
      <div className="flex items-center justify-between gap-3 bg-[var(--brand)] px-4 py-2.5 text-white md:px-5">
        <div className="min-w-0">
          <h2 id="five" className="font-display text-lg font-semibold leading-tight tracking-tight sm:text-xl">
            The Southborough Five{research && <span className="ml-1 align-middle"><ScoreHelp /></span>}
          </h2>
          <p className="hidden text-[13px] leading-snug text-white/75 sm:block">What the town is spending the most time and money on</p>
        </div>
        <Link href="/topics" className="shrink-0 whitespace-nowrap rounded-full border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">
          All {open.length}<span className="max-sm:sr-only"> topics</span> →
        </Link>
      </div>
      {top.length ? (
        <ol className="flex flex-1 flex-col divide-y divide-stone-100">
          {top.map((t) => <Row key={t.topic_id} t={t} info={cards.get(t.topic_id)} area={t.area_id ? areaOf.get(t.area_id) : undefined} research={research} />)}
        </ol>
      ) : <div className="p-4"><Empty>No topics yet. They appear as meetings get AI summaries.</Empty></div>}
    </section>
  );
}

function Row({ t, info, area, research }: { t: TopicScore; info?: TopicCardInfo; area?: Area; research: boolean }) {
  return (
    <li className="relative grid flex-1 grid-cols-[1.875rem_minmax(0,1fr)] content-center gap-x-2.5 px-3 py-2.5 sm:grid-cols-[2.25rem_minmax(0,1fr)] sm:gap-x-3 sm:py-3 transition-colors hover:bg-stone-50 md:px-5 short:py-2">
      <div className="flex flex-col items-center gap-1.5">
        <span className="font-display text-2xl font-semibold leading-none text-[var(--brand)]"><span className="sr-only">Number </span>{t.rank}</span>
        {area && <AreaMark area={area} size={30} />}
      </div>
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 font-display text-base font-semibold leading-snug sm:text-[17px] text-stone-900">
            <Link href={`/topics/${t.topic_id}`} className="after:absolute after:inset-0 hover:underline">{t.title}</Link>
          </h3>
          <span className="hidden shrink-0 items-center gap-2 pt-0.5 sm:flex"><RankMove t={t} /><HeatBadge heat={t.heat} score={research ? t.score : undefined} /></span>
        </div>
        <p className="hidden text-sm leading-snug text-stone-600 sm:line-clamp-1 lg:hidden xl:line-clamp-2 xl:short:line-clamp-1">{firstSentence(t.data.what_it_is ?? t.brief ?? undefined, 170)}</p>
        <div className="mt-1 grid items-end gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_8.5rem] lg:grid-cols-1 xl:grid-cols-[minmax(0,1fr)_8.5rem]">
          <div className="min-w-0 space-y-0.5">
            {info?.last && <Line kind={info.last.kind} s={info.last} />}
            {info?.next ? <Line kind="next" s={info.next} overdue={info.next.overdue} />
              : <p className="text-sm text-stone-500">No next step announced yet.</p>}
          </div>
          {info?.progress && <StepBar steps={info.progress.steps} className="sm:pb-0.5" />}
        </div>
        {research && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
            <span className="inline-flex items-center gap-2"><Sparkline weekly={t.weekly} heat={t.heat} />16 weeks</span>
            <span>{t.mentions} mentions · {t.meetings} meetings</span>
            {t.headline && <span title={t.headline.label}>{STAGE_WORD[t.headline.stage]} {usd(t.headline.value)}</span>}
            <EditorNote t={t} research />
          </p>
        )}
      </div>
    </li>
  );
}

const KIND = {
  done: { word: "Last", icon: "Check", bg: "bg-[var(--status-done)]" },
  talk: { word: "Last", icon: "MessagesSquare", bg: "bg-[var(--status-open)]" },
  next: { word: "Next", icon: "ArrowRight", bg: "bg-[var(--status-active)]" },
} as const;

/** One line: glyph, "Last" or "Next" with its date in a fixed column, then what it is. Lines up down the list. */
export function Line({ kind, s, overdue }: { kind: keyof typeof KIND; s: CardStep; overdue?: boolean }) {
  const k = KIND[kind], d = when(s);
  return (
    <p className="grid grid-cols-[1.125rem_minmax(0,1fr)] items-start gap-x-2 text-sm leading-snug sm:grid-cols-[1.125rem_minmax(6.25rem,max-content)_minmax(0,1fr)]">
      <span aria-hidden className={`mt-px grid h-[1.125rem] w-[1.125rem] place-items-center rounded-full text-white ${k.bg}`}><Icon name={k.icon} size={11} strokeWidth={2.75} /></span>
      <span className="hidden whitespace-nowrap sm:block"><When word={k.word} d={d} next={kind === "next"} /></span>
      <span className={`text-stone-700 sm:line-clamp-1 ${kind === "next" ? "line-clamp-2" : "line-clamp-1"}`} title={s.text}>
        <span className="sm:hidden"><When word={k.word} d={d} next={kind === "next"} />{" "}</span>
        {s.text}{overdue && <span className="text-stone-500"> (no record of it yet)</span>}
      </span>
    </p>
  );
}

const When = ({ word, d, next }: { word: string; d: string; next: boolean }) => (
  <>
    <span className="font-semibold text-stone-900">{word}</span>
    <span className={next ? "font-semibold text-[var(--brand)]" : "text-stone-500"}> {d || (next ? "no date" : "")}</span>
  </>
);
