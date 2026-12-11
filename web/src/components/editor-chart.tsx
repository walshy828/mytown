/**
 * Chart blocks an editor builds from pasted rows (editor_content kind 'chart', docs/admin-curation-design.md §13).
 * Server-rendered SVG on the site's chart rules (chart-parts): the chart blue, hairline grid, the number beside every
 * shape, a hover title on every mark and a table view. Unlike LineChart it ignores the page's year-range toggle: an
 * editor's chart shows exactly the rows they picked, in their order.
 */
import { C, Caption, niceTicks, TableView, type Pt } from "@/components/chart-parts";
import { FORMATS, type Fmt } from "@/lib/fmt";

export type ChartData = {
  form: "bars" | "compare" | "line"; unit: "usd" | "pct" | "count";
  series: string[]; rows: { label: string; values: number[] }[];
};

const FMT: Record<ChartData["unit"], { short: Fmt; full: Fmt }> = {
  usd: { short: FORMATS.usd, full: FORMATS.fullUsd },
  pct: { short: FORMATS.pct, full: FORMATS.pct },
  count: { short: FORMATS.num, full: FORMATS.num },
};
const BEFORE = "#b9b8b0";   // the earlier column of a before/after pair: neutral grey, the later one is the chart blue
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
/** Percent change from the first to the second number, only when that means something (same sign, not zero). */
const pctChange = ([a, b]: number[]) => (a && b && Math.sign(a) === Math.sign(b) ? ((b - a) / Math.abs(a)) * 100 : null);

/** A bar from x0 to x1 (either direction) with a 4px rounded data end and a square baseline. */
function bar(x0: number, x1: number, y: number, h: number) {
  const w = Math.max(2, Math.abs(x1 - x0)), r = Math.min(4, w / 2, h / 2), dir = x1 >= x0 ? 1 : -1;
  return `M${x0},${y} h${dir * (w - r)} a${r},${r} 0 0 ${dir > 0 ? 1 : 0} ${dir * r},${r} v${h - 2 * r} a${r},${r} 0 0 ${dir > 0 ? 1 : 0} ${-dir * r},${r} h${-dir * (w - r)} z`;
}

export function EditorChart({ title, data, subtitle }: { title: string; data: ChartData; subtitle?: string }) {
  const f = FMT[data.unit];
  const first: Pt[] = data.rows.map((r) => ({ label: r.label, value: r.values[0] }));
  const name = (i: number) => data.series[i] || title;
  return (
    <figure className="mt-3 rounded-lg border border-stone-200 bg-white p-4">
      <Caption title={title} subtitle={subtitle} />
      {data.form === "line" ? <Line data={data} f={f} title={title} /> : <Bars data={data} f={f} title={title} />}
      {data.form === "compare" && (
        <p className="mt-1 flex flex-wrap gap-4 text-xs text-stone-600">
          {[BEFORE, C.series].map((c, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{name(i)}
            </span>
          ))}
          {data.rows.some((r) => pctChange(r.values) !== null) && <span>Percent change from {name(0)} to {name(1)}, worked out by this site</span>}
        </p>
      )}
      <TableView rows={first} valueLabel={name(0)} fmt={f.full} keyLabel={data.form === "line" ? "" : "Item"}
        more={data.form === "compare" ? [{ name: name(1), fmt: f.full, points: data.rows.map((r) => ({ label: r.label, value: r.values[1] })) }] : undefined} />
    </figure>
  );
}

function Bars({ data, f, title }: { data: ChartData; f: { short: Fmt; full: Fmt }; title: string }) {
  const pair = data.form === "compare";
  const all = data.rows.flatMap((r) => r.values);
  const lo = Math.min(0, ...all), hi = Math.max(0, ...all, 1e-9);
  const change = (r: ChartData["rows"][number]) => {
    const pct = pair ? pctChange(r.values) : null;
    if (pct === null) return "";
    return ` (${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%)`;
  };
  const text = (r: ChartData["rows"][number], i: number) => f.short(r.values[i]) + (i === 1 ? change(r) : "");
  const longest = Math.max(...data.rows.flatMap((r) => r.values.map((_, i) => text(r, i).length)));
  const W = 560, labelW = 170, valueW = Math.max(70, longest * 7.2 + 10), h = 16, gap = pair ? 3 : 0;
  const rowH = pair ? 2 * h + gap + 14 : 30;
  const iw = W - labelW - valueW - (lo < 0 ? valueW : 0);
  const x = (v: number) => labelW + (lo < 0 ? valueW : 0) + ((v - lo) / (hi - lo)) * iw;
  const H = data.rows.length * rowH + 4;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img"
      aria-label={`${title}: ${data.rows.map((r) => `${r.label} ${r.values.map((v) => f.full(v)).join(" to ")}`).join(", ")}`}>
      <line x1={x(0)} x2={x(0)} y1={0} y2={H} stroke={C.axis} strokeWidth={1} />
      {data.rows.map((r, i) => {
        const top = i * rowH + (rowH - (pair ? 2 * h + gap : h)) / 2;
        return (
          <g key={r.label}>
            <text x={labelW - 8} y={top + (pair ? h + gap / 2 : h / 2)} dy="0.32em" textAnchor="end" fontSize={12} fill={C.ink2}>{cut(r.label, 26)}</text>
            {r.values.map((v, j) => {
              const y = top + j * (h + gap);
              const end = x(v);
              return (
                <g key={j}>
                  <path d={bar(x(0), end, y, h)} fill={pair && j === 0 ? BEFORE : C.series} />
                  <text x={v >= 0 ? end + 6 : end - 6} y={y + h / 2} dy="0.32em" textAnchor={v >= 0 ? "start" : "end"} fontSize={12}
                    fill={C.ink2} className="tabular-nums">{text(r, j)}</text>
                </g>
              );
            })}
            <rect x={0} y={i * rowH} width={W} height={rowH} fill="transparent">
              <title>{`${r.label}: ${r.values.map((v, j) => `${data.series[j] ? data.series[j] + " " : ""}${f.full(v)}`).join(", ")}${change(r)}`}</title>
            </rect>
          </g>
        );
      })}
    </svg>
  );
}

function Line({ data, f, title }: { data: ChartData; f: { short: Fmt; full: Fmt }; title: string }) {
  const vals = data.rows.map((r) => r.values[0]);
  const vMin = Math.min(...vals), vMax = Math.max(...vals), pad = (vMax - vMin || Math.abs(vMax) || 1) * 0.12;
  const ticks = niceTicks(vMin - pad, vMax + pad);
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const W = 560, H = 230, ml = 56, mr = 24, mt = 18, mb = 26, inset = 24;
  const iw = W - ml - mr, ih = H - mt - mb, n = data.rows.length;
  const x = (i: number) => ml + inset + (n === 1 ? (iw - 2 * inset) / 2 : (i / (n - 1)) * (iw - 2 * inset));
  // A point lower than its neighbours (a dip, or an end that the line climbs away from) gets its number below it.
  const below = (i: number) => (i === 0 || vals[i - 1] > vals[i]) && (i === n - 1 || vals[i + 1] > vals[i]);
  const y = (v: number) => mt + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const every = n <= 8 ? 1 : Math.ceil(n / 8);   // label every point when few, else every k-th and the last
  const shown = (i: number) => i % every === 0 || i === n - 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img"
      aria-label={`${title}: ${data.rows.map((r) => `${r.label} ${f.full(r.values[0])}`).join(", ")}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={ml} x2={W - mr} y1={y(t)} y2={y(t)} stroke={C.grid} strokeWidth={1} />
          <text x={ml - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={C.muted} className="tabular-nums">{f.short(t)}</text>
        </g>
      ))}
      <polyline points={vals.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={C.series} strokeWidth={2} strokeLinejoin="round" />
      {data.rows.map((r, i) => (
        <g key={r.label}>
          <circle cx={x(i)} cy={y(r.values[0])} r={3.5} fill={C.surface} stroke={C.series} strokeWidth={2} />
          {shown(i) && <text x={x(i)} y={y(r.values[0]) + (below(i) ? 18 : -9)} textAnchor="middle" fontSize={11} fill={C.ink2} className="tabular-nums">{f.short(r.values[0])}</text>}
          {shown(i) && <text x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill={C.muted}>{cut(r.label, 12)}</text>}
          <rect x={x(i) - (iw - 2 * inset) / (2 * Math.max(1, n - 1))} y={0} width={(iw - 2 * inset) / Math.max(1, n - 1)} height={H} fill="transparent">
            <title>{`${r.label}: ${f.full(r.values[0])}`}</title>
          </rect>
        </g>
      ))}
    </svg>
  );
}
