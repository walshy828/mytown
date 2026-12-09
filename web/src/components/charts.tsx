/**
 * Chart components. Trend lines (LineChart, IndexChart) live in line-chart.tsx because they are interactive
 * (range window, hover/tap cards). BarChart stays server-rendered SVG. Shared rules across all of them: one
 * series per chart in the chart blue, 2px lines, bars <= 24px with a 4px rounded data end and square baseline,
 * hairline gridlines, a value at the line end / bar tip, a hover tooltip on every mark, and a table view.
 */

import { C, Caption, TableView } from "@/components/chart-parts";
import { HowToRead } from "@/components/help";
import type { ChartHelp } from "@/lib/budget-help";
import type { Fmt } from "@/lib/fmt";

export { IndexChart, LineChart, type IndexSeries } from "@/components/line-chart";
export type { Fmt } from "@/lib/fmt";

/** Horizontal bars for one year's breakdown (e.g. spending by category). */
export function BarChart({ title, subtitle, items, fmt, source, help }: {
  title: string; subtitle?: string; items: { label: string; value: number }[]; fmt: Fmt; source?: string; help?: ChartHelp;
}) {
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const max = Math.max(...sorted.map((i) => i.value), 1);
  const total = sorted.reduce((s, i) => s + i.value, 0);
  const valueText = (v: number) => `${fmt(v)}${total ? ` · ${Math.round((v / total) * 100)}%` : ""}`;
  // room after the longest bar for its value label (~0.6em per character at 12px), so it never runs off the edge
  const W = 560, row = 30, bar = 18, labelW = 170, valueW = Math.max(90, (sorted[0] ? valueText(sorted[0].value).length : 0) * 7.2 + 10);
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
                {valueText(it.value)}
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
