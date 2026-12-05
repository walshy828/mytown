/**
 * Server-rendered SVG charts (no client JS). Follows the dataviz rules used across the app:
 * one series per chart in the chart blue (no legend - the title names it), 2px lines, 8px end marker
 * with a 2px surface ring, bars <= 24px with a 4px rounded data end and square baseline, hairline
 * gridlines, value at the line end / bar tip, hover tooltip on every mark (SVG <title>), and a table view.
 */

import { Help, HowToRead } from "@/components/help";
import type { ChartHelp } from "@/lib/budget-help";

const C = {
  series: "#2a78d6",
  grid: "#e1e0d9",
  axis: "#c3c2b7",
  muted: "#898781",
  ink2: "#52514e",
  surface: "#ffffff",
};

export type Fmt = (n: number) => string;

function niceTicks(min: number, max: number, count = 4): number[] {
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

const TONE = { bad: "text-red-700", good: "text-emerald-700", flat: "text-stone-600" };

/** One plain sentence on where the line went and whether that is the good or bad direction. */
function TrendNote({ points, help, prefix }: { points: { label: string; value: number }[]; help?: ChartHelp; prefix?: string }) {
  const a = points[0], b = points[points.length - 1];
  if (points.length < 2 || !a.value || a.value <= 0 || b.value <= 0) return null;
  const ch = b.value / a.value - 1;
  const yrs = points.length - 1;
  const cagr = (Math.pow(b.value / a.value, 1 / yrs) - 1) * 100;
  const dir = ch > 0.005 ? "up" : ch < -0.005 ? "down" : "flat";
  const lean = help?.lean ?? "neutral";
  const tone = dir === "flat" || lean === "neutral" ? "flat" : (dir === "up") === (lean === "up-bad") ? "bad" : "good";
  const verdict = tone === "flat" || lean === "neutral" ? "" : tone === "bad" ? " — the costly direction" : " — the favorable direction";
  const text = dir === "flat" ? `About the same as ${a.label}`
    : `${dir === "up" ? "▲" : "▼"} ${Math.abs(ch * 100).toFixed(Math.abs(ch) < 0.1 ? 1 : 0)}% ${dir === "up" ? "higher" : "lower"} than ${a.label} (${cagr >= 0 ? "+" : "−"}${Math.abs(cagr).toFixed(1)}% a year)`;
  return <p className={`mt-1 text-xs font-medium ${TONE[tone]}`}>{prefix}{text}{verdict}</p>;
}

function Caption({ title, subtitle, help }: { title: string; subtitle?: string; help?: ChartHelp }) {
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

export function TableView({ rows, valueLabel, fmt, keyLabel = "Year" }: { rows: { label: string; value: number }[]; valueLabel: string; fmt: Fmt; keyLabel?: string }) {
  return (
    <details className="mt-2 text-xs text-stone-600">
      <summary className="cursor-pointer text-stone-500">Show as table</summary>
      <table className="mt-2 w-full max-w-sm tabular-nums">
        <thead><tr className="text-left text-stone-500"><th className="py-1 font-normal">{keyLabel}</th><th className="py-1 text-right font-normal">{valueLabel}</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.label} className="border-t border-stone-100"><td className="py-1">{r.label}</td><td className="py-1 text-right">{fmt(r.value)}</td></tr>)}</tbody>
      </table>
    </details>
  );
}

/** Single-series trend over fiscal years. */
export function LineChart({ title, subtitle, points, fmt, axisFmt, zeroBased = false, source, help, compare, compareName, trendPrefix }: {
  title: string; subtitle?: string; points: { label: string; value: number }[]; fmt: Fmt; axisFmt?: Fmt; zeroBased?: boolean; source?: string;
  help?: ChartHelp;
  /** A faint dashed second line over the same labels (the unadjusted dollars, when showing inflation-adjusted ones). */
  compare?: { label: string; value: number }[]; compareName?: string; trendPrefix?: string;
}) {
  const W = 400, H = 190, m = { t: 12, r: 58, b: 24, l: 46 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const vals = [...points, ...(compare ?? [])].map((p) => p.value);
  const ticks = niceTicks(zeroBased ? Math.min(0, ...vals) : Math.min(...vals), Math.max(...vals));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const x = (i: number) => m.l + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
  const y = (v: number) => m.t + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const cpath = compare?.length ? points.flatMap((p, i) => {
    const c = compare.find((q) => q.label === p.label);
    return c ? [`${i ? "L" : "M"}${x(i).toFixed(1)},${y(c.value).toFixed(1)}`] : [];
  }).join("").replace(/^L/, "M") : "";
  const last = points[points.length - 1];
  const labelEvery = Math.ceil(points.length / 8);
  const af = axisFmt ?? fmt;
  return (
    <figure className="rounded-lg border border-stone-200 bg-white p-4">
      <Caption title={title} subtitle={subtitle} help={help} />
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label={`${title}: ${points.map((p) => `${p.label} ${fmt(p.value)}`).join(", ")}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + iw} y1={y(t)} y2={y(t)} stroke={t === lo ? C.axis : C.grid} strokeWidth={1} />
            <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={C.muted} className="tabular-nums">{af(t)}</text>
          </g>
        ))}
        {points.map((p, i) => {
          const isLast = i === points.length - 1;
          // label every Nth year plus the last, skipping one that would crowd the last label
          const show = isLast || (i % labelEvery === 0 && points.length - 1 - i >= Math.max(2, labelEvery));
          return show && (
          <text key={p.label} x={x(i)} y={H - 6} textAnchor="middle" fontSize={11} fill={C.muted}>{p.label}</text>
          );
        })}
        {cpath && <path d={cpath} fill="none" stroke={C.muted} strokeWidth={1.5} strokeDasharray="4 3" strokeLinejoin="round" />}
        <path d={path} fill="none" stroke={C.series} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(points.length - 1)} cy={y(last.value)} r={4} fill={C.series} stroke={C.surface} strokeWidth={2} />
        <text x={x(points.length - 1) + 10} y={y(last.value)} dy="0.32em" fontSize={12} fontWeight={600} fill={C.ink2}>{fmt(last.value)}</text>
        {points.map((p, i) => (
          <circle key={p.label} cx={x(i)} cy={y(p.value)} r={12} fill="transparent" className="cursor-default">
            <title>{`${p.label}: ${fmt(p.value)}${compare?.find((q) => q.label === p.label) ? ` (${compareName ?? "before adjustment"}: ${fmt(compare.find((q) => q.label === p.label)!.value)})` : ""}`}</title>
          </circle>
        ))}
      </svg>
      {cpath && <p className="text-xs text-stone-500"><span className="mr-1 inline-block w-4 border-t-2 border-dashed border-stone-400 align-middle" />{compareName ?? "Before adjustment"}</p>}
      <TrendNote points={points} help={help} prefix={trendPrefix} />
      {source && <p className="text-xs text-stone-400">Source: {source}</p>}
      {help && <HowToRead help={help} />}
      <TableView rows={points} valueLabel={title} fmt={fmt} />
    </figure>
  );
}

/** Horizontal bars for one year's breakdown (e.g. spending by category). */
export function BarChart({ title, subtitle, items, fmt, source, help }: {
  title: string; subtitle?: string; items: { label: string; value: number }[]; fmt: Fmt; source?: string; help?: ChartHelp;
}) {
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const max = Math.max(...sorted.map((i) => i.value), 1);
  const total = sorted.reduce((s, i) => s + i.value, 0);
  const W = 560, row = 30, bar = 18, labelW = 170, valueW = 90;
  const iw = W - labelW - valueW;
  const H = sorted.length * row + 4;
  return (
    <figure className="rounded-lg border border-stone-200 bg-white p-4">
      <Caption title={title} subtitle={subtitle} help={help} />
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label={`${title}: ${sorted.map((i) => `${i.label} ${fmt(i.value)}`).join(", ")}`}>
        <line x1={labelW} x2={labelW} y1={0} y2={H} stroke={C.axis} strokeWidth={1} />
        {sorted.map((it, i) => {
          const w = Math.max(2, (it.value / max) * iw);
          const yy = i * row + (row - bar) / 2;
          const r = Math.min(4, w / 2);
          // square at the baseline, 4px rounded data end
          const d = `M${labelW},${yy} h${w - r} a${r},${r} 0 0 1 ${r},${r} v${bar - 2 * r} a${r},${r} 0 0 1 ${-r},${r} h${-(w - r)} z`;
          return (
            <g key={it.label}>
              <text x={labelW - 8} y={yy + bar / 2} dy="0.32em" textAnchor="end" fontSize={12} fill={C.ink2}>
                {it.label.length > 26 ? it.label.slice(0, 25) + "…" : it.label}
              </text>
              <path d={d} fill={C.series} />
              <text x={labelW + w + 6} y={yy + bar / 2} dy="0.32em" fontSize={12} fill={C.ink2} className="tabular-nums">
                {fmt(it.value)}{total ? ` · ${Math.round((it.value / total) * 100)}%` : ""}
              </text>
              <rect x={0} y={i * row} width={W} height={row} fill="transparent">
                <title>{`${it.label}: ${fmt(it.value)} (${total ? Math.round((it.value / total) * 100) : 0}% of total)`}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      {source && <p className="text-xs text-stone-400">Source: {source}</p>}
      {help && <HowToRead help={help} />}
      <TableView rows={sorted} valueLabel={title} fmt={fmt} keyLabel="Category" />
    </figure>
  );
}

export type IndexSeries = { name: string; color: string; dashed?: boolean; points: { label: string; value: number }[] };

/**
 * Several things on one chart, each rescaled so the first year = 100. Lets you compare how fast a tax bill,
 * the budget and prices each grew from the same starting line, whatever their dollar sizes.
 */
export function IndexChart({ title, subtitle, series, source, help }: {
  title: string; subtitle?: string; series: IndexSeries[]; source?: string; help?: ChartHelp;
}) {
  const W = 560, H = 230, m = { t: 14, r: 150, b: 24, l: 40 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const labels = series[0].points.map((p) => p.label);
  const all = series.flatMap((s) => s.points.map((p) => p.value));
  const ticks = niceTicks(Math.min(100, ...all), Math.max(100, ...all));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const x = (i: number) => m.l + (labels.length === 1 ? iw / 2 : (i / (labels.length - 1)) * iw);
  const y = (v: number) => m.t + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const labelEvery = Math.ceil(labels.length / 8);
  // end labels, nudged apart so they never overlap
  const ends = series.map((s) => ({ s, y: y(s.points[s.points.length - 1].value) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
  return (
    <figure className="rounded-lg border border-stone-200 bg-white p-4">
      <Caption title={title} subtitle={subtitle} help={help} />
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img"
        aria-label={`${title}: ${series.map((s) => `${s.name} ${Math.round(s.points[s.points.length - 1].value)}`).join(", ")} (first year = 100)`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + iw} y1={y(t)} y2={y(t)} stroke={t === 100 ? C.axis : C.grid} strokeWidth={1} />
            <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={C.muted} className="tabular-nums">{t}</text>
          </g>
        ))}
        {labels.map((l, i) => {
          const isLast = i === labels.length - 1;
          const show = isLast || (i % labelEvery === 0 && labels.length - 1 - i >= Math.max(2, labelEvery));
          return show && <text key={l} x={x(i)} y={H - 6} textAnchor="middle" fontSize={11} fill={C.muted}>{l}</text>;
        })}
        {series.map((s) => (
          <g key={s.name}>
            <path d={s.points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("")} fill="none"
              stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 3" : undefined} strokeLinejoin="round" strokeLinecap="round" />
            {s.points.map((p, i) => (
              <circle key={p.label} cx={x(i)} cy={y(p.value)} r={10} fill="transparent"><title>{`${s.name}, ${p.label}: ${Math.round(p.value)} (${p.value >= 100 ? "+" : "−"}${Math.abs(Math.round(p.value - 100))}% since ${labels[0]})`}</title></circle>
            ))}
          </g>
        ))}
        {ends.map(({ s, y: ey }) => {
          const v = s.points[s.points.length - 1].value;
          return (
            <text key={s.name} x={m.l + iw + 8} y={ey} dy="0.32em" fontSize={12} fill={s.color} fontWeight={600}>
              {s.name} {v >= 100 ? "+" : "−"}{Math.abs(Math.round(v - 100))}%
            </text>
          );
        })}
      </svg>
      {source && <p className="text-xs text-stone-400">Source: {source}</p>}
      {help && <HowToRead help={help} />}
    </figure>
  );
}
