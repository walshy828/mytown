import Link from "next/link";
import { shortBoardName } from "@/lib/board-order";
import { dayOf } from "@/lib/dates";
import { BOARD_WEIGHT_NOTE, BOOST_LABEL, HALF_LIFE_DAYS, HEAT_LABEL, type Heat, INTEREST_MAX, INTEREST_MIN_READERS, TOP_N, type TopicScore } from "@/lib/priority";
import { usd } from "@/lib/fmt";
import { Help } from "./help";

const HEAT_COLOR: Record<Heat, string> = {
  hot: "var(--heat-hot)", warm: "var(--heat-warm)", steady: "var(--heat-steady)", quiet: "var(--heat-quiet)",
};

export function HeatBadge({ heat, score }: { heat: Heat; score?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ background: `color-mix(in srgb, ${HEAT_COLOR[heat]} 14%, white)`, color: `color-mix(in srgb, ${HEAT_COLOR[heat]} 80%, black)` }}>
      <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: HEAT_COLOR[heat] }} />
      {HEAT_LABEL[heat]}{score !== undefined ? ` · ${score}` : ""}
    </span>
  );
}

const TREND: Record<TopicScore["trend"], { label: string; glyph: string }> = {
  rising: { label: "More talk lately", glyph: "↗" },
  falling: { label: "Quieter lately", glyph: "↘" },
  flat: { label: "Steady talk", glyph: "→" },
  new: { label: "New this month", glyph: "✦" },
};

export function TrendTag({ trend }: { trend: TopicScore["trend"] }) {
  const t = TREND[trend];
  return <span className="whitespace-nowrap text-xs text-stone-500"><span aria-hidden>{t.glyph}</span> {t.label}</span>;
}

/** Mentions per week for the last 16 weeks, as bars. */
export function Sparkline({ weekly, heat, className = "" }: { weekly: number[]; heat: Heat; className?: string }) {
  const max = Math.max(1, ...weekly);
  const w = 4, gap = 2, h = 24;
  const total = weekly.reduce((a, b) => a + b, 0);
  return (
    <svg viewBox={`0 0 ${weekly.length * (w + gap) - gap} ${h}`} className={`h-6 w-[94px] ${className}`} role="img"
      aria-label={`${total} mentions in the last 16 weeks`}>
      {weekly.map((v, i) => {
        const bh = v ? Math.max(3, (v / max) * h) : 1.5;
        return <rect key={i} x={i * (w + gap)} y={h - bh} width={w} height={bh} rx={1}
          fill={v ? HEAT_COLOR[heat] : "#d6d3d1"} opacity={v ? 0.35 + 0.65 * (i / weekly.length) : 1} />;
      })}
    </svg>
  );
}

/** A horizontal 0–100 meter. */
export function ScoreMeter({ score, heat }: { score: number; heat: Heat }) {
  return (
    <span className="inline-flex items-center gap-2" title={`Priority ${score} of 100`}>
      <span className="relative h-1.5 w-20 overflow-hidden rounded-full bg-stone-200">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(3, score)}%`, background: HEAT_COLOR[heat] }} />
      </span>
      <span className="w-6 text-right text-xs tabular-nums text-stone-600">{score}</span>
    </span>
  );
}

/** "How this score is worked out", for the Research view. */
export function ScoreWorking({ t }: { t: TopicScore }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
      <div><dt className="text-xs text-stone-500">Activity</dt><dd className="tabular-nums">{t.activity.toFixed(1)}</dd></div>
      <div><dt className="text-xs text-stone-500">Select Board goal</dt><dd>{t.strategic ? "Yes · +50%" : "No"}</dd></div>
      <div><dt className="text-xs text-stone-500">Money at stake</dt><dd>{t.money_usd ? `${usd(t.money_usd)} · +${Math.round(50 * t.money)}%` : "None stated"}</dd></div>
      <div><dt className="text-xs text-stone-500">Score</dt><dd className="tabular-nums">{t.raw.toFixed(1)} → {t.base_score}/100</dd></div>
      <div><dt className="text-xs text-stone-500">Evidence</dt><dd>{t.meetings} meetings · {t.documents} documents</dd></div>
      <div><dt className="text-xs text-stone-500">Editor&apos;s priority</dt><dd>{t.boost ? `+${t.boost}` : "None"}{t.featured ? " · featured" : ""}</dd></div>
      <div><dt className="text-xs text-stone-500">Reader interest</dt><dd>{t.interest ? `+${t.interest}` : "None"}
        <span className="text-stone-500"> · {t.readers_14d} reader{t.readers_14d === 1 ? "" : "s"} in 14 days</span></dd></div>
      <div><dt className="text-xs text-stone-500">Final</dt><dd className="tabular-nums">{t.score}/100 · #{t.rank}</dd></div>
    </dl>
  );
}

export function ScoreHelp({ align = "left" }: { align?: "left" | "right" }) {
  return (
    <Help label="How priority is worked out" align={align}>
      <strong className="block text-stone-900">How the priority score works</strong>
      <span className="block">Each time a topic comes up in a summarized meeting it earns points:</span>
      <span className="mt-1 block"><strong>Where:</strong> {BOARD_WEIGHT_NOTE}.</span>
      <span className="mt-1 block"><strong>How important the item was:</strong> must-know ×2, money ×1.5, getting attention ×1.2, good to know ×0.7, and more when the tax impact is high.</span>
      <span className="mt-1 block"><strong>How recent:</strong> a mention counts half as much every {HALF_LIFE_DAYS} days.</span>
      <span className="mt-1 block">Topics tied to a <strong>Select Board goal</strong> get up to +50%, and topics with <strong>big dollars</strong> at stake up to +50% more.
        The top topic is 100; the rest are scaled to it.</span>
      <span className="mt-1 block"><strong>Up or down this week:</strong> the places a topic moved since a week ago, using the same rules on what was on record then.
        A topic also slips when others are discussed more.</span>
      <span className="mt-1 block"><strong>Documents</strong> (reports, plans) that discuss a topic count half as much as a meeting.</span>
      <span className="mt-1 block"><strong>Reader interest:</strong> once at least {INTEREST_MIN_READERS} people have read a topic&apos;s page in two weeks, it can earn
        up to +{INTEREST_MAX} points. Readers are counted anonymously (a random id, scrambled differently each day; no IP addresses),
        browsers that ask not to be tracked aren&apos;t counted, and clicks from the home page&apos;s five don&apos;t count.</span>
      <span className="mt-1 block"><strong>Editor&apos;s priority:</strong> the site&apos;s editor can add points to a topic for a limited time, or feature one in the top five,
        when something new matters before the record shows it. It is always labeled on the topic.</span>
    </Help>
  );
}

/** A small chip list of the boards where a topic comes up. */
export function Bodies({ t, max = 3 }: { t: TopicScore; max?: number }) {
  if (!t.bodies.length) return null;
  const rest = t.bodies.length - max;
  return (
    <span className="text-xs text-stone-500">
      {t.bodies.slice(0, max).map((b) => shortBoardName(b.name)).join(" · ")}{rest > 0 ? ` +${rest} more` : ""}
    </span>
  );
}

export function TopicLink({ id, children, className = "" }: { id: string; children: React.ReactNode; className?: string }) {
  return <Link href={`/topics/${id}`} className={className}>{children}</Link>;
}

/** Discloses an editor's boost or feature. Simple view: a small tag; Research view: points, reason and end date. */
/** "New to the Five" when a topic in the top five wasn't there a week ago (from the daily snapshots). */
export function NewToFive({ t, weekAgo }: { t: TopicScore; weekAgo: number | undefined | null }) {
  if (t.rank > TOP_N || (weekAgo != null && weekAgo <= TOP_N)) return null;
  return (
    <span className="rounded-full bg-[var(--brand)]/10 px-2 py-0.5 text-xs font-medium text-[var(--brand-ink)]"
      title={weekAgo ? `Ranked #${weekAgo} a week ago` : "Not ranked a week ago"}>New to the Five</span>
  );
}

export function EditorNote({ t, research }: { t: TopicScore; research: boolean }) {
  if (!t.featured && !t.boost) return null;
  const label = t.featured ? "Editor's pick" : `Editor's priority${research ? ` +${t.boost}` : ""}`;
  const detail = [t.boost ? `${BOOST_LABEL[t.boost] ?? "Boost"} +${t.boost} points` : null, t.boost_reason,
    t.boost_until ? `until ${dayOf(t.boost_until)}` : null].filter(Boolean).join(" · ");
  return (
    <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-900" title={detail || undefined}>
      {label}{research && t.boost_reason ? `: ${t.boost_reason}` : ""}
    </span>
  );
}
