"use client";

import { SourceTag } from "@/components/source";
import { useState } from "react";
import { C, Caption, indexAt, niceTicks, TableView, Tooltip, TrendNote, type Pt } from "@/components/chart-parts";
import { HowToRead } from "@/components/help";
import { useRange, windowed } from "@/components/range";
import type { ChartHelp } from "@/lib/budget-help";
import { FORMATS, type FmtName } from "@/lib/fmt";

const LIMIT_COLOR = "#52514e";
/** Rough width of a chart label in SVG units (digits are tabular, ~0.6em; bold runs a little wider). Errs wide so labels never clip. */
const textW = (s: string, size: number, bold = false) => s.length * size * (bold ? 0.64 : 0.6);

/** Moving the pointer, tapping, or pressing arrow keys selects a point; leaving (mouse) or Escape clears it. */
function useActive(n: number) {
  const [active, setActive] = useState<number | null>(null);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); setActive((a) => Math.max(0, (a ?? n) - 1)); }
    else if (e.key === "ArrowRight") { e.preventDefault(); setActive((a) => Math.min(n - 1, (a ?? -1) + 1)); }
    else if (e.key === "Escape") setActive(null);
  };
  return { active: active !== null && active < n ? active : null, setActive, keys };
}

/**
 * Trend over fiscal years. Shows the last 5 years by default (the reader can widen it to 10 or all time with the
 * page's range toggle), says how far the line moved over that window, and gives every point a hover/tap card with
 * the year-over-year change and any secondary figures. With `secondary` it plots a second line (e.g. the levy limit)
 * and shades the gap; with `ratio` it adds a small panel underneath for a derived percentage.
 */
export function LineChart({ title, subtitle, points, fmt, axisFmt, zeroBased = false, source, help, compare, compareName, trendPrefix, secondary, ratio, details, wide }: {
  title: string; subtitle?: string; points: Pt[]; fmt: FmtName; axisFmt?: FmtName; zeroBased?: boolean; source?: string; help?: ChartHelp;
  /** A faint dashed second line over the same labels (the unadjusted dollars, when showing inflation-adjusted ones). */
  compare?: Pt[]; compareName?: string; trendPrefix?: string;
  /** A second series on the same scale; the area between it and the main line is shaded. */
  secondary?: { name: string; points: Pt[]; /** What the shaded gap between the lines means (default: the levy-limit reading). */ gap?: string };
  /** A derived series drawn in its own small panel under the chart, e.g. the levy as a percent of the limit. */
  ratio?: { name: string; points: Pt[]; fmt: FmtName };
  /** Extra figures per label to show in the tooltip (already formatted). */
  details?: Record<string, { k: string; v: string }[]>;
  wide?: boolean;
}) {
  const range = useRange();
  // "Property tax levy vs. levy limit" -> "Levy": the name of the main line when a second one is drawn
  const primaryName = title.split(" vs.")[0].replace("Property tax ", "").replace(/^\w/, (c) => c.toUpperCase());
  const pts = windowed(points, range);
  const shown = new Set(pts.map((p) => p.label));
  const sec = secondary?.points.filter((p) => shown.has(p.label));
  const cmp = compare?.filter((p) => shown.has(p.label));
  const rat = ratio?.points.filter((p) => shown.has(p.label));
  const f = FORMATS[fmt], af = FORMATS[axisFmt ?? fmt];
  const rf = ratio ? FORMATS[ratio.fmt] : f;
  const { active, setActive, keys } = useActive(pts.length);

  const vals = [...pts, ...(sec ?? []), ...(cmp ?? [])].map((p) => p.value);
  const ticks = niceTicks(zeroBased ? Math.min(0, ...vals) : Math.min(...vals), Math.max(...vals));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  // ratio panel ticks (needed here so the left margin fits their labels too)
  const rticks = rat?.length ? niceTicks(Math.min(...rat.map((p) => p.value)), Math.max(...rat.map((p) => p.value)), 2) : [];
  // Margins grow to fit the widest axis label (left) and end label (right), so long values like "$150,000" are never clipped.
  const axisW = Math.max(...ticks.map((t) => textW(af(t), 11)), ...rticks.map((t) => textW(rf(t), 10)));
  const endTexts = [`${secondary ? `${primaryName} ` : ""}${pts.length ? f(pts[pts.length - 1].value) : ""}`, ...(sec?.length ? [`${secondary!.name} ${f(sec[sec.length - 1].value)}`] : [])];
  const endW = Math.max(...endTexts.map((t) => textW(t, 12, true)));
  const W = wide ? 640 : 400, H0 = 190;
  const m = { t: 12, r: Math.max(secondary ? 104 : 58, endW + 14), b: 24, l: Math.max(46, axisW + 12) };
  const panel = rat?.length ? { top: H0 + 26, h: 46 } : null;
  const H = panel ? panel.top + panel.h + 8 : H0;
  const iw = W - m.l - m.r, ih = H0 - m.t - m.b;
  const x = (i: number) => m.l + (pts.length === 1 ? iw / 2 : (i / (pts.length - 1)) * iw);
  const y = (v: number) => m.t + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const line = (arr: Pt[]) => pts.flatMap((p, i) => { const q = arr.find((r) => r.label === p.label); return q ? [`${i ? "L" : "M"}${x(i).toFixed(1)},${y(q.value).toFixed(1)}`] : []; }).join("").replace(/^L/, "M");
  const path = line(pts), cpath = cmp?.length ? line(cmp) : "", spath = sec?.length ? line(sec) : "";
  const gap = sec?.length ? pts.flatMap((p, i) => (sec.find((r) => r.label === p.label) ? [[x(i), y(p.value), y(sec.find((r) => r.label === p.label)!.value)]] : [])) : [];
  const gapPath = gap.length > 1 ? `M${gap.map(([gx, , sy]) => `${gx.toFixed(1)},${sy.toFixed(1)}`).join("L")}L${[...gap].reverse().map(([gx, py]) => `${gx.toFixed(1)},${py.toFixed(1)}`).join("L")}Z` : "";
  const last = pts[pts.length - 1];
  // Every Nth label, N large enough that labels this wide ("2021-22") never touch at this chart's width.
  const labelW = Math.max(...pts.map((p) => textW(p.label, 11))) + 10;
  const labelEvery = Math.max(Math.ceil(pts.length / 8), pts.length > 1 ? Math.ceil(labelW / (iw / (pts.length - 1))) : 1);

  // ratio panel scale
  const rlo = rticks[0] ?? 0, rhi = rticks[rticks.length - 1] ?? 1;
  const ry = (v: number) => (panel ? panel.top + panel.h - ((v - rlo) / (rhi - rlo || 1)) * panel.h : 0);
  const rpath = rat?.length ? pts.flatMap((p, i) => { const q = rat.find((r) => r.label === p.label); return q ? [`${i ? "L" : "M"}${x(i).toFixed(1)},${ry(q.value).toFixed(1)}`] : []; }).join("").replace(/^L/, "M") : "";

  // end labels; with two lines the names are shown and nudged apart so they never overlap
  const ends = [{ name: secondary ? primaryName : "", color: C.ink2, y: y(last.value), v: f(last.value) },
    ...(sec?.length ? [{ name: secondary!.name, color: LIMIT_COLOR, y: y(sec.at(-1)!.value), v: f(sec.at(-1)!.value) }] : [])].sort((a, b) => a.y - b.y);
  if (ends.length > 1 && ends[1].y - ends[0].y < 14) ends[1].y = ends[0].y + 14;

  const tip = active !== null ? (() => {
    const p = pts[active];
    const idx = points.length - pts.length + active;
    const prev = idx > 0 ? points[idx - 1] : null;
    const rows: React.ComponentProps<typeof Tooltip>["rows"] = [{ name: secondary ? primaryName : "Value", value: f(p.value), strong: true, color: C.series }];
    const s = sec?.find((q) => q.label === p.label);
    if (s && secondary) rows.push({ name: secondary.name, value: f(s.value), color: LIMIT_COLOR });
    const r = rat?.find((q) => q.label === p.label);
    if (r && ratio) rows.push({ name: ratio.name, value: rf(r.value), strong: true });
    const c = cmp?.find((q) => q.label === p.label);
    if (c) rows.push({ name: compareName ?? "As reported", value: f(c.value) });
    if (prev && prev.value > 0) { const ch = (p.value / prev.value - 1) * 100; rows.push({ name: `vs ${prev.label}`, value: `${ch >= 0 ? "+" : "−"}${Math.abs(ch).toFixed(1)}%`, sub: true }); }
    for (const d of details?.[p.label] ?? []) rows.push({ name: d.k, value: d.v, sub: true });
    return { leftPct: (x(active) / W) * 100, title: p.label, rows };
  })() : null;

  return (
    <figure className={`rounded-lg border border-stone-200 bg-white p-4 ${wide ? "md:col-span-2" : ""}`}>
      <Caption title={title} subtitle={subtitle} help={help} />
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]" role="img" tabIndex={0}
          aria-label={`${title}: ${pts.map((p) => `${p.label} ${f(p.value)}`).join(", ")}. Use the left and right arrow keys to step through the years.`}
          onPointerMove={(e) => setActive(indexAt(e, W, m.l, iw, pts.length))} onPointerDown={(e) => setActive(indexAt(e, W, m.l, iw, pts.length))}
          onPointerLeave={(e) => { if (e.pointerType === "mouse") setActive(null); }} onKeyDown={keys} onBlur={() => setActive(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={m.l + iw} y1={y(t)} y2={y(t)} stroke={t === lo ? C.axis : C.grid} strokeWidth={1} />
              <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={C.muted} className="tabular-nums">{af(t)}</text>
            </g>
          ))}
          {pts.map((p, i) => {
            const isLast = i === pts.length - 1;
            // label every Nth year plus the last, skipping one that would crowd the last label
            const show = isLast || (i % labelEvery === 0 && pts.length - 1 - i >= Math.max(2, labelEvery));
            return show && <text key={p.label} x={x(i)} y={H0 - 6} textAnchor="middle" fontSize={11} fill={C.muted}>{p.label}</text>;
          })}
          {gapPath && <path d={gapPath} fill={C.series} opacity={0.1} />}
          {active !== null && <line x1={x(active)} x2={x(active)} y1={m.t} y2={panel ? panel.top + panel.h : H0 - m.b} stroke={C.axis} strokeWidth={1} strokeDasharray="3 3" />}
          {cpath && <path d={cpath} fill="none" stroke={C.muted} strokeWidth={1.5} strokeDasharray="4 3" strokeLinejoin="round" />}
          {spath && <path d={spath} fill="none" stroke={LIMIT_COLOR} strokeWidth={2} strokeDasharray="5 3" strokeLinejoin="round" />}
          <path d={path} fill="none" stroke={C.series} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(pts.length - 1)} cy={y(last.value)} r={4} fill={C.series} stroke={C.surface} strokeWidth={2} />
          {ends.map((e, i) => (
            <text key={i} x={x(pts.length - 1) + 10} y={e.y} dy="0.32em" fontSize={12} fontWeight={600} fill={e.color}>{e.name ? `${e.name} ` : ""}{e.v}</text>
          ))}
          {active !== null && (
            <>
              <circle cx={x(active)} cy={y(pts[active].value)} r={5} fill={C.series} stroke={C.surface} strokeWidth={2} />
              {sec?.find((q) => q.label === pts[active].label) && <circle cx={x(active)} cy={y(sec.find((q) => q.label === pts[active].label)!.value)} r={4} fill={LIMIT_COLOR} stroke={C.surface} strokeWidth={2} />}
            </>
          )}
          {panel && rat && (
            <g>
              <text x={m.l} y={panel.top - 10} fontSize={11} fontWeight={600} fill={C.ink2}>{ratio!.name}</text>
              {rticks.map((t) => (
                <g key={t}>
                  <line x1={m.l} x2={m.l + iw} y1={ry(t)} y2={ry(t)} stroke={C.grid} strokeWidth={1} />
                  <text x={m.l - 8} y={ry(t)} dy="0.32em" textAnchor="end" fontSize={10} fill={C.muted} className="tabular-nums">{rf(t)}</text>
                </g>
              ))}
              <path d={rpath} fill="none" stroke={C.ink2} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={x(pts.length - 1)} cy={ry(rat.at(-1)!.value)} r={3.5} fill={C.ink2} stroke={C.surface} strokeWidth={2} />
              <text x={x(pts.length - 1) + 10} y={ry(rat.at(-1)!.value)} dy="0.32em" fontSize={12} fontWeight={600} fill={C.ink2}>{rf(rat.at(-1)!.value)}</text>
              {active !== null && rat.find((q) => q.label === pts[active].label) && <circle cx={x(active)} cy={ry(rat.find((q) => q.label === pts[active].label)!.value)} r={4.5} fill={C.ink2} stroke={C.surface} strokeWidth={2} />}
            </g>
          )}
        </svg>
        {tip && <Tooltip {...tip} />}
      </div>
      {cpath && <p className="text-xs text-stone-500"><span className="mr-1 inline-block w-4 border-t-2 border-dashed border-stone-400 align-middle" />{compareName ?? "Before adjustment"}</p>}
      {secondary && <p className="text-xs text-stone-500"><span className="mr-1 inline-block h-2.5 w-4 rounded-sm bg-[#2a78d6]/10 align-middle" />Shaded gap = {secondary.gap ?? "room left under the limit"}</p>}
      <TrendNote points={pts} help={help} prefix={trendPrefix} />
      {source && <p className="mt-2"><SourceTag>{source}</SourceTag></p>}
      {help && <HowToRead help={help} />}
      <TableView rows={pts} valueLabel={secondary ? primaryName : title} fmt={f}
        more={[...(secondary && sec ? [{ name: secondary.name, fmt: f, points: sec }] : []), ...(ratio && rat ? [{ name: ratio.name, fmt: rf, points: rat }] : [])]} />
    </figure>
  );
}

export type IndexSeries = { name: string; color: string; dashed?: boolean; points: Pt[] };

/**
 * Several things on one chart, each rescaled so the first year = 100. Lets you compare how fast a tax bill,
 * the budget and prices each grew from the same starting line, whatever their dollar sizes. Hover or tap a year
 * to see every line's value and growth at once.
 */
export function IndexChart({ title, subtitle, series, source, help }: {
  title: string; subtitle?: string; series: IndexSeries[]; source?: string; help?: ChartHelp;
}) {
  const labels = series[0].points.map((p) => p.label);
  const { active, setActive, keys } = useActive(labels.length);
  const W = 560, H = 230, m = { t: 14, r: 150, b: 24, l: 40 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const all = series.flatMap((s) => s.points.map((p) => p.value));
  const ticks = niceTicks(Math.min(100, ...all), Math.max(100, ...all));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const x = (i: number) => m.l + (labels.length === 1 ? iw / 2 : (i / (labels.length - 1)) * iw);
  const y = (v: number) => m.t + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const labelEvery = Math.ceil(labels.length / 8);
  const signed = (v: number) => `${v >= 100 ? "+" : "−"}${Math.abs(Math.round(v - 100))}%`;
  // end labels, nudged apart so they never overlap
  const ends = series.map((s) => ({ s, y: y(s.points[s.points.length - 1].value) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
  const tip = active !== null ? {
    leftPct: (x(active) / W) * 100, title: `${labels[active]} · vs ${labels[0]}`,
    rows: [...series].sort((a, b) => b.points[active].value - a.points[active].value).map((s) => ({ name: s.name, value: signed(s.points[active].value), color: s.color, strong: true })),
  } : null;
  return (
    <figure className="rounded-lg border border-stone-200 bg-white p-4">
      <Caption title={title} subtitle={subtitle} help={help} />
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]" role="img" tabIndex={0}
          aria-label={`${title}: ${series.map((s) => `${s.name} ${signed(s.points[s.points.length - 1].value)}`).join(", ")} since ${labels[0]}. Use the left and right arrow keys to step through the years.`}
          onPointerMove={(e) => setActive(indexAt(e, W, m.l, iw, labels.length))} onPointerDown={(e) => setActive(indexAt(e, W, m.l, iw, labels.length))}
          onPointerLeave={(e) => { if (e.pointerType === "mouse") setActive(null); }} onKeyDown={keys} onBlur={() => setActive(null)}>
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
          {active !== null && <line x1={x(active)} x2={x(active)} y1={m.t} y2={H - m.b} stroke={C.axis} strokeWidth={1} strokeDasharray="3 3" />}
          {series.map((s) => (
            <g key={s.name}>
              <path d={s.points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("")} fill="none"
                stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 3" : undefined} strokeLinejoin="round" strokeLinecap="round" />
              {active !== null && <circle cx={x(active)} cy={y(s.points[active].value)} r={4.5} fill={s.color} stroke={C.surface} strokeWidth={2} />}
            </g>
          ))}
          {ends.map(({ s, y: ey }) => (
            <text key={s.name} x={m.l + iw + 8} y={ey} dy="0.32em" fontSize={12} fill={s.color} fontWeight={600}>
              {s.name} {signed(s.points[s.points.length - 1].value)}
            </text>
          ))}
        </svg>
        {tip && <Tooltip {...tip} />}
      </div>
      {source && <p className="mt-2"><SourceTag>{source}</SourceTag></p>}
      {help && <HowToRead help={help} />}
    </figure>
  );
}
