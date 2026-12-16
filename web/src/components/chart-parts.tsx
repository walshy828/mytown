import { Help } from "@/components/help";
import type { ChartHelp } from "@/lib/budget-help";
import type { Fmt } from "@/lib/fmt";

export const C = {
  series: "#2a78d6",
  grid: "#e1e0d9",
  axis: "#c3c2b7",
  muted: "#898781",
  ink2: "#52514e",
  surface: "#ffffff",
};

export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) { min = min === 0 ? 0 : min * 0.9; max = max === 0 ? 1 : max * 1.1; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.001; v += step) ticks.push(Number(v.toPrecision(12)));
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

export type Pt = { label: string; value: number };

const TONE = { bad: "text-red-700", good: "text-emerald-700", flat: "text-stone-600" };

/** How far the line moved over the visible window, and what that means for a resident. */
export function trend(points: Pt[], help?: ChartHelp) {
  const a = points[0], b = points[points.length - 1];
  if (points.length < 2 || !a.value || a.value <= 0 || b.value <= 0) return null;
  const ch = b.value / a.value - 1;
  const cagr = (Math.pow(b.value / a.value, 1 / (points.length - 1)) - 1) * 100;
  const dir = ch > 0.005 ? "up" : ch < -0.005 ? "down" : "flat";
  const lean = help?.lean ?? "neutral";
  const tone = dir === "flat" || lean === "neutral" ? "flat" : (dir === "up") === (lean === "up-bad") ? "bad" : "good";
  // what the move means, in terms a resident cares about
  const own = dir === "up" ? help?.upMeans : dir === "down" ? help?.downMeans : undefined;
  const impact = own ?? (dir === "flat" || lean === "neutral" ? ""
    : lean === "up-bad" ? (dir === "up" ? "costs taxpayers more" : "costs taxpayers less")
    : (dir === "up" ? "a good sign for the town" : "less cushion for the town"));
  const text = dir === "flat" ? `About the same as ${a.label}`
    : `${dir === "up" ? "▲" : "▼"} ${Math.abs(ch * 100).toFixed(Math.abs(ch) < 0.1 ? 1 : 0)}% ${dir === "up" ? "higher" : "lower"} than ${a.label} (${cagr >= 0 ? "+" : "−"}${Math.abs(cagr).toFixed(1)}% a year)`;
  return { text, impact, tone: tone as keyof typeof TONE };
}

/** One plain sentence on where the line went over the chosen window, and whether that costs residents more. */
export function TrendNote({ points, help, prefix }: { points: Pt[]; help?: ChartHelp; prefix?: string }) {
  const t = trend(points, help);
  if (!t) return null;
  return (
    <p className={`mt-1 text-xs font-medium ${TONE[t.tone]}`}>
      {prefix}{t.text}{t.impact && <span className="font-semibold"> · {t.impact}</span>}
    </p>
  );
}

export function Caption({ title, subtitle, help }: { title: string; subtitle?: string; help?: ChartHelp }) {
  return (
    <figcaption>
      <p className="font-medium text-stone-900">
        {title}
        {help && <Help label={`About ${title}`}><strong className="block text-stone-900">{title}</strong>{help.what}</Help>}
      </p>
      {subtitle && <p className="text-xs text-stone-500">{subtitle}</p>}
    </figcaption>
  );
}

export function TableView({ rows, valueLabel, fmt, keyLabel = "Year", more }: {
  rows: Pt[]; valueLabel: string; fmt: Fmt; keyLabel?: string; more?: { name: string; fmt: Fmt; points: Pt[] }[];
}) {
  return (
    <details className="mt-2 text-xs text-stone-600">
      <summary className="cursor-pointer text-stone-500">Show as table</summary>
      <table className="mt-2 w-full max-w-md tabular-nums">
        <thead><tr className="text-left text-stone-500">
          <th className="py-1 font-normal">{keyLabel}</th><th className="py-1 text-right font-normal">{valueLabel}</th>
          {more?.map((m) => <th key={m.name} className="py-1 text-right font-normal">{m.name}</th>)}
        </tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.label} className="border-t border-stone-100"><td className="py-1">{r.label}</td><td className="py-1 text-right">{fmt(r.value)}</td>
            {more?.map((m) => { const p = m.points.find((q) => q.label === r.label); return <td key={m.name} className="py-1 text-right">{p ? m.fmt(p.value) : "—"}</td>; })}
          </tr>))}
        </tbody>
      </table>
    </details>
  );
}

/** x position (0..1 across the plot) -> nearest point index, from a pointer event on an svg with this viewBox. */
export function indexAt(e: React.PointerEvent<SVGSVGElement>, W: number, ml: number, iw: number, n: number) {
  const r = e.currentTarget.getBoundingClientRect();
  const vx = ((e.clientX - r.left) / r.width) * W;
  return Math.min(n - 1, Math.max(0, Math.round(((vx - ml) / iw) * (n - 1))));
}

/** The hover/tap card, positioned over the chart at the active point and kept inside it. */
export function Tooltip({ leftPct, title, rows }: { leftPct: number; title: string; rows: { name: string; value: string; color?: string; strong?: boolean; sub?: boolean }[] }) {
  const right = leftPct > 55;
  return (
    <div role="status" className="pointer-events-none absolute top-1 z-20 w-max max-w-[15rem] rounded-md border border-stone-200 bg-white/95 px-2.5 py-1.5 text-xs shadow-lg"
      style={{ left: `${leftPct}%`, transform: `translateX(${right ? "calc(-100% - 10px)" : "10px"})` }}>
      <p className="mb-0.5 font-semibold text-stone-900">{title}</p>
      {rows.map((r, i) => (
        <p key={i} className={`flex items-baseline justify-between gap-3 tabular-nums ${r.sub ? "text-stone-500" : "text-stone-700"}`}>
          <span>{r.color && <span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: r.color }} />}{r.name}</span>
          <span className={r.strong ? "font-semibold text-stone-900" : ""}>{r.value}</span>
        </p>
      ))}
    </div>
  );
}
