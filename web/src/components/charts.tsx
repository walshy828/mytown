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
import { SourceTag } from "@/components/source";

export { IndexChart, LineChart, type IndexSeries } from "@/components/line-chart";
export type { Fmt } from "@/lib/fmt";

/** Horizontal bars for one year's breakdown (e.g. spending by category). */
/** Wrap a label onto at most two lines at word breaks (the second ends in … only if it still doesn't fit). */
function wrapLabel(label: string, max = 24): string[] {
  if (label.length <= max) return [label];
  const words = label.split(" ");
  let a = "";
  while (words.length && (a + " " + words[0]).trim().length <= max) a = (a + " " + words.shift()).trim();
  if (!a) a = words.shift()!.slice(0, max);
  const b = words.join(" ");
  return [a, b.length > max + 4 ? b.slice(0, max + 3) + "…" : b].filter(Boolean);
}

/** `ink`: brand ink for plain amounts. The default chart blue is kept for the charts that already use it. */
export function BarChart({ title, subtitle, items, fmt, source, help, ink = false }: {
  title: string; subtitle?: string; items: { label: string; value: number }[]; fmt: Fmt; source?: string; help?: ChartHelp; ink?: boolean;
}) {
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const max = Math.max(...sorted.map((i) => i.value), 1);
  const total = sorted.reduce((s, i) => s + i.value, 0);
  const valueText = (v: number) => `${fmt(v)}${total ? ` · ${Math.round((v / total) * 100)}%` : ""}`;
  // room after the longest bar for its value label (~0.6em per character at 12px), so it never runs off the edge
  const W = 560, bar = 18, labelW = 170, valueW = Math.max(90, (sorted[0] ? valueText(sorted[0].value).length : 0) * 7.2 + 10);
  const iw = W - labelW - valueW;
  const lines = sorted.map((i) => wrapLabel(i.label));
  const rowH = lines.map((l) => (l.length > 1 ? 38 : 30));
  const rowY = rowH.map((_, i) => rowH.slice(0, i).reduce((a, b) => a + b, 0));
  const H = rowH.reduce((a, b) => a + b, 0) + 4;
  return (
    <figure className="rounded-lg border border-stone-200 bg-white p-4">
      <Caption title={title} subtitle={subtitle} help={help} />
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label={`${title}: ${sorted.map((i) => `${i.label} ${fmt(i.value)}`).join(", ")}`}>
        <line x1={labelW} x2={labelW} y1={0} y2={H} stroke={C.axis} strokeWidth={1} />
        {sorted.map((it, i) => {
          const w = Math.max(2, (it.value / max) * iw);
          const row = rowH[i], yy = rowY[i] + (row - bar) / 2;
          const r = Math.min(4, w / 2);
          // square at the baseline, 4px rounded data end
          const d = `M${labelW},${yy} h${w - r} a${r},${r} 0 0 1 ${r},${r} v${bar - 2 * r} a${r},${r} 0 0 1 ${-r},${r} h${-(w - r)} z`;
          return (
            <g key={it.label}>
              <text x={labelW - 8} y={yy + bar / 2 - (lines[i].length - 1) * 7} textAnchor="end" fontSize={12} fill={C.ink2}>
                {lines[i].map((ln, j) => <tspan key={j} x={labelW - 8} dy={j ? 14 : "0.32em"}>{ln}</tspan>)}
              </text>
              <path d={d} fill={ink ? undefined : C.series} style={ink ? { fill: "var(--brand-ink)" } : undefined} />
              <text x={labelW + w + 6} y={yy + bar / 2} dy="0.32em" fontSize={12} fill={C.ink2} className="tabular-nums">
                {valueText(it.value)}
              </text>
              <rect x={0} y={rowY[i]} width={W} height={row} fill="transparent">
                <title>{`${it.label}: ${fmt(it.value)} (${total ? Math.round((it.value / total) * 100) : 0}% of total)`}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      {source && <p className="mt-2"><SourceTag>{source}</SourceTag></p>}
      {help && <HowToRead help={help} />}
      <TableView rows={sorted} valueLabel={title} fmt={fmt} keyLabel="Category" />
    </figure>
  );
}
