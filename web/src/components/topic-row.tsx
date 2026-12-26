/**
 * How a topic reads in a list (docs/visual-language.md §10): where it ranks and which way it is moving, what was last
 * done, what is next, and how far along it is. The same pieces draw the full card and the one-line row.
 */
import Link from "next/link";
import { type Area } from "@/lib/areas";
import { shortBoardName } from "@/lib/board-order";
import { stepDate, type Step } from "@/lib/decision-path";
import type { TopicScore } from "@/lib/priority";
import type { CardStep, TopicCardInfo } from "@/lib/topic-cards";
import type { TopicPicture } from "@/lib/pictures";
import { EditorNote, HeatBadge } from "./priority";
import { firstSentence } from "./topic-bits";
import { PictureThumb } from "./topic-picture";
import { daysUntil, usd } from "./ui";
import { AreaMark, Icon, VoteDots } from "./visual";

/** Places moved since a week ago. Ink, not green and red: moving up the list is neither good nor bad. */
export function RankMove({ t, words = false, className = "" }: { t: Pick<TopicScore, "moved" | "trail" | "trend">; words?: boolean; className?: string }) {
  const m = t.moved;
  const fresh = m == null && t.trail.at(-1) != null;
  const say = fresh ? "New to the list this week" : !m ? "Same place as last week" : `${m > 0 ? "Up" : "Down"} ${Math.abs(m)} since last week`;
  return (
    <span title={say} className={`whitespace-nowrap text-xs tabular-nums ${m && m > 0 || fresh ? "font-semibold text-[var(--brand)]" : "text-stone-500"} ${className}`}>
      <span aria-hidden>{fresh ? "New" : !m ? "–" : `${m > 0 ? "▲" : "▼"} ${Math.abs(m)}`}{words && !fresh ? (m ? " this week" : " same as last week") : ""}</span>
      <span className="sr-only">{say}</span>
    </span>
  );
}

/** How far along a decision is: one block per step, done (green), next (blue), later (grey), with the count in words. */
export function StepBar({ steps, className = "" }: { steps: Step[]; className?: string }) {
  const now = steps.findIndex((s) => !s.done);
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <span aria-hidden className="flex flex-1 gap-0.5">
        {steps.map((s, i) => (
          <span key={i} title={`${s.label ?? s.what}${s.date ? `, ${stepDate(s)}` : ""}`} className={`h-1.5 min-w-2 flex-1 rounded-full ${
            s.done ? "bg-[var(--status-done)]" : i === now ? "bg-[var(--status-active)]" : "bg-stone-200"}`} />
        ))}
      </span>
      <span className="whitespace-nowrap text-xs text-stone-600">{now < 0 ? `All ${steps.length} steps done` : `Step ${now + 1} of ${steps.length}`}</span>
    </span>
  );
}

/** "Jan 20", with the year only when it isn't the obvious one (more than six months away). */
export const when = (s: CardStep) => (s.date ? stepDate({ date: s.date, month: s.month }, Math.abs(daysUntil(s.date)) > 183) : "");

/** "Last done" or "Next": a glyph, the date, and a few words. */
function StepLine({ kind, s, overdue }: { kind: "done" | "talk" | "next"; s: CardStep; overdue?: boolean }) {
  const next = kind === "next";
  return (
    <div className="flex min-w-0 gap-2.5">
      <span aria-hidden className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-white ${next ? "bg-[var(--status-active)]" : kind === "done" ? "bg-[var(--status-done)]" : "bg-[var(--status-quiet)]"}`}>
        <Icon name={next ? "ArrowRight" : kind === "done" ? "Check" : "MessagesSquare"} size={12} strokeWidth={2.75} />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-stone-500">
          <span className="font-semibold text-stone-700">{next ? "Next" : kind === "done" ? "Last done" : "Last discussed"}</span>
          {s.date ? <> · <span className={next ? "font-semibold text-[var(--brand)]" : ""}>{when(s)}</span></> : next ? " · no date yet" : ""}
          {overdue && <> · no record of it yet</>}
        </p>
        <p className="line-clamp-2 text-sm leading-snug text-stone-800">{s.text}</p>
        {s.vote && <VoteDots vote={s.vote} className="text-xs text-stone-500" />}
      </div>
    </div>
  );
}

const Money = ({ t }: { t: TopicScore }) => t.headline ? (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm" title={t.headline.label}>
    <Icon name="Banknote" size={15} className="text-stone-500" />
    <span className="font-semibold tabular-nums text-stone-900">{usd(t.headline.value)}</span>
    {t.headline.stage !== "unknown" && <span className="text-stone-500">{t.headline.stage}</span>}
  </span>
) : null;

/** One topic, one card, full width. The whole card is the link. */
export function TopicCard({ t, info, area, picture }: { t: TopicScore; info?: TopicCardInfo; area?: Area; picture?: TopicPicture }) {
  return (
    <li className="group relative grid grid-cols-[2.75rem_1fr] rounded-2xl border border-stone-200 bg-white transition hover:border-stone-300 hover:shadow-sm md:grid-cols-[4rem_1fr]">
      <div className="flex flex-col items-center gap-0.5 border-r border-stone-100 pt-4 md:pt-5">
        <span className="font-display text-2xl font-semibold leading-none text-[var(--brand-ink)] md:text-3xl"><span className="sr-only">Number </span>{t.rank}</span>
        <RankMove t={t} className="mt-1" />
      </div>
      <div className="min-w-0 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
          <h3 className="min-w-0 font-display text-lg font-semibold leading-snug text-stone-900 md:text-xl">
            <Link href={`/topics/${t.topic_id}`} className="after:absolute after:inset-0 after:rounded-2xl hover:underline">{t.title}</Link>
          </h3>
          <span className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
            <Money t={t} />
            <HeatBadge heat={t.heat} />
          </span>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500">
          {area && <span className="inline-flex items-center gap-1.5"><AreaMark area={area} size={18} />{area.title}</span>}
          {t.boards_30d > 0 && <span>{area ? "· " : ""}{t.boards_30d} board{t.boards_30d === 1 ? "" : "s"} took it up this month</span>}
          <EditorNote t={t} research={false} />
        </p>
        <div className="mt-2 flex items-start gap-4">
          <p className="line-clamp-2 min-w-0 flex-1 text-sm leading-relaxed text-stone-600">{firstSentence(t.data.what_it_is ?? t.brief ?? undefined, 170)}</p>
          {picture && <PictureThumb p={picture} className="h-16 w-28 shrink-0 max-sm:h-14 max-sm:w-20" />}
        </div>
        {(info?.last || info?.next) && (
          <div className="mt-3 grid gap-x-6 gap-y-3 border-t border-stone-100 pt-3 sm:grid-cols-2">
            {info.last && <StepLine kind={info.last.kind} s={info.last} />}
            {info.next ? <StepLine kind="next" s={info.next} overdue={info.next.overdue} />
              : <p className="self-center text-sm text-stone-500">No next step announced yet.</p>}
          </div>
        )}
        {info?.progress && <StepBar steps={info.progress.steps} className="mt-3" />}
      </div>
    </li>
  );
}

/** One topic on one line, for the ones further down the list. */
export function TopicLine({ t, info, area }: { t: TopicScore; info?: TopicCardInfo; area?: Area }) {
  const s = info?.next ?? info?.last;
  return (
    <li className="relative grid grid-cols-[2.75rem_1fr] items-center gap-y-0.5 py-2.5 pr-4 hover:bg-stone-50 md:grid-cols-[4rem_minmax(0,1fr)_minmax(0,1fr)]">
      <span className="row-span-2 flex flex-col items-center md:row-span-1">
        <span className="text-sm font-semibold tabular-nums text-stone-700"><span className="sr-only">Number </span>{t.rank}</span>
        <RankMove t={t} />
      </span>
      <span className="flex min-w-0 items-center gap-2">
        {area && <AreaMark area={area} size={22} />}
        <Link href={`/topics/${t.topic_id}`} className="font-medium text-stone-900 after:absolute after:inset-0 hover:underline">{t.title}</Link>
      </span>
      {s ? (
        <span className="col-start-2 flex min-w-0 items-baseline gap-1.5 text-sm text-stone-600 md:col-start-3">
          <span className={`shrink-0 text-xs font-semibold ${info?.next ? "text-[var(--brand)]" : "text-stone-500"}`}>{info?.next ? "Next" : info?.last?.kind === "done" ? "Last done" : "Last discussed"}{when(s) ? ` · ${when(s)}` : ""}</span>
          <span className="truncate">{s.text}</span>
        </span>
      ) : <span />}
    </li>
  );
}

/**
 * Where a topic ranked over the last weeks. Rank 1 is at the top, and the scale is stretched there (square root),
 * since moving from 8 to 4 matters more than from 58 to 54. `wide` adds the labels, for the topic page.
 */
export function RankTrail({ trail, wide = false }: { trail: (number | null)[]; wide?: boolean }) {
  const pts = trail.map((r, i) => ({ r, i })).filter((p): p is { r: number; i: number } => p.r != null);
  if (pts.length < 2) return <span className="text-xs text-stone-500">{pts.length ? "New to the list" : "Not ranked"}</span>;
  const w = wide ? 640 : 96, h = wide ? 150 : 26, px = wide ? 34 : 4, py = wide ? 26 : 4, base = wide ? 22 : 0;
  const lo = Math.sqrt(Math.min(...pts.map((p) => p.r))), hi = Math.sqrt(Math.max(...pts.map((p) => p.r), 2));
  const x = (i: number) => px + (i / (trail.length - 1)) * (w - 2 * px);
  const y = (r: number) => (hi === lo ? (h - base) / 2 : py + ((Math.sqrt(r) - lo) / (hi - lo)) * (h - base - 2 * py));
  const weeks = (i: number) => trail.length - 1 - i;
  const at = (i: number) => (weeks(i) === 0 ? "now" : `${weeks(i)} week${weeks(i) === 1 ? "" : "s"} ago`);
  const first = pts[0], last = pts[pts.length - 1];
  // Labels: both ends, plus the best and worst place between them when they aren't beside an end.
  const best = pts.reduce((m, p) => (p.r < m.r ? p : m)), worst = pts.reduce((m, p) => (p.r > m.r ? p : m));
  const named = new Set([first.i, last.i, ...[best, worst].filter((p) => p.i - first.i > 1 && last.i - p.i > 1).map((p) => p.i)]);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={wide ? "w-full max-w-2xl" : "h-[26px] w-24"} role="img"
      aria-label={`Rank by week, oldest first: ${pts.map((p) => `#${p.r} ${at(p.i)}`).join(", ")}`}>
      <polyline points={pts.map((p) => `${x(p.i)},${y(p.r)}`).join(" ")} fill="none" stroke="var(--brand)" strokeWidth={wide ? 2 : 1.75} strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((p) => (
        <g key={p.i}>
          {(wide || p.i === last.i) && <circle cx={x(p.i)} cy={y(p.r)} r={wide ? 4 : 2.5} fill="var(--brand)" stroke="white" strokeWidth={wide ? 2 : 0} />}
          {wide && named.has(p.i) && <text x={x(p.i)} y={p === worst && p !== first && p !== last ? y(p.r) + 20 : y(p.r) - 10} textAnchor="middle" className="fill-stone-800 text-[13px] font-semibold">#{p.r}</text>}
          <rect x={x(p.i) - (w / trail.length) / 2} y={0} width={w / trail.length} height={h} fill="transparent"><title>{`#${p.r}, ${at(p.i)}`}</title></rect>
        </g>
      ))}
      {wide && [first.i, last.i].map((i) => <text key={i} x={x(i)} y={h - 4} textAnchor={i === last.i ? "end" : "start"} className="fill-stone-500 text-[12px]">{at(i)}</text>)}
    </svg>
  );
}

/** What this week added to a topic, in words: the reason its rank moved. */
export function weekWords(t: Pick<TopicScore, "week" | "moved">): string {
  const b = t.week.boards;
  if (b.length) return b.slice(0, 3).map((x) => shortBoardName(x.name) + (x.n > 1 ? ` (${x.n})` : "")).join(", ") + (b.length > 3 ? ` +${b.length - 3} more` : "");
  if (t.week.documents) return `${t.week.documents} document page${t.week.documents === 1 ? "" : "s"}`;
  return t.moved && t.moved > 0 ? "Nothing new; others cooled faster" : "Nothing new";
}
