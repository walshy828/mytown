"use client";

import { useMemo, useState } from "react";
import type { Den, Node, StaffTable } from "@/lib/budget-tree";
import { usd as usdFull } from "@/components/ui";

const COLORS = ["#2a78d6", "#e07b1a", "#1b9e77", "#b5459c", "#c9a000", "#3b8fb5", "#c8423c", "#7a8f2b", "#7a5cc2"];
const OTHER = "#a8a6a0";
const MAX_SLICES = 9;

type Slice = { node: Node; color: string; cells: number; share: number; path: string };

/** A stable name for each child (its label, numbered if two siblings share one) so a path can be followed in other years. */
function keysOf(kids: Node[]): string[] {
  const n = new Map<string, number>();
  return kids.map((k) => { const i = n.get(k.l) ?? 0; n.set(k.l, i + 1); return i ? `${k.l}#${i}` : k.l; });
}

/** Largest-remainder allocation of 100 squares, giving every slice at least one. */
function allocate(shares: number[]): number[] {
  const raw = shares.map((s) => s * 100);
  const cells = raw.map((r) => Math.max(1, Math.floor(r)));
  let diff = 100 - cells.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; diff > 0; k = (k + 1) % order.length, diff--) cells[order[k].i]++;
  const big = cells.map((c, i) => ({ c, i })).sort((a, b) => b.c - a.c);
  for (let k = 0; diff < 0; k = (k + 1) % big.length) { if (cells[big[k].i] > 1) { cells[big[k].i]--; diff++; } }
  return cells;
}

/** The nodes shown for a parent: the biggest few, with the long tail gathered into one "smaller items" slice. */
function slicesFor(children: Node[]): { slices: Slice[]; rest: Node[] } {
  const total = children.reduce((a, c) => a + c.v, 0);
  if (!total) return { slices: [], rest: [] };
  const idx = children.map((c, i) => ({ c, i })).sort((a, b) => b.c.v - a.c.v);
  let shown = idx.filter((x, k) => k < MAX_SLICES && x.c.v / total >= 0.015);
  let tail = idx.filter((x) => !shown.includes(x));
  if (tail.length === 1) { shown = [...shown, tail[0]]; tail = []; }
  const keys = keysOf(children);
  const items: { node: Node; path: string; v: number }[] = shown.map((x) => ({ node: x.c, path: keys[x.i], v: x.c.v }));
  if (tail.length) {
    const tv = tail.reduce((a, x) => a + x.c.v, 0);
    const prevs = tail.map((x) => x.c.p);
    items.push({
      node: { l: `${tail.length} smaller items`, v: tv, p: prevs.every((p) => p === undefined) ? undefined : prevs.reduce<number>((a, p) => a + (p ?? 0), 0), c: tail.map((x) => x.c).sort((a, b) => b.v - a.v) },
      path: "rest", v: tv,
    });
  }
  const cells = allocate(items.map((x) => x.v / total));
  return {
    slices: items.map((x, k) => ({ node: x.node, path: x.path, cells: cells[k], share: x.v / total, color: x.path === "rest" ? OTHER : COLORS[k % COLORS.length] })),
    rest: tail.map((x) => x.c),
  };
}

type Step = { view: number; child: string; vn?: string };

/** Walk the path from the root; "rest" steps go into the synthetic smaller-items node. */
function resolve(root: Node, path: Step[]) {
  const trail: { node: Node; view: number; restOf?: Node[] }[] = [{ node: root, view: 0 }];
  let node = root;
  for (const step of path) {
    const kids = node.w ? node.w[step.view]?.c : node.c;
    if (!kids) break;
    const { slices } = slicesFor(kids);
    const hit = slices.find((s) => s.path === step.child);
    if (!hit) break;
    node = hit.node;
    trail.push({ node, view: 0 });
  }
  return trail;
}

const pct = (x: number) => `${x >= 0.1 ? Math.round(x * 100) : (x * 100).toFixed(1)}%`;

function Change({ now, prev }: { now: number; prev?: number }) {
  if (!prev) return null;
  const ch = now / prev - 1;
  if (Math.abs(ch) < 0.0005) return <span className="text-stone-500">flat</span>;
  return <span className={ch > 0 ? "text-amber-800" : "text-emerald-700"}>{ch > 0 ? "▲" : "▼"} {Math.abs(ch * 100).toFixed(1)}%</span>;
}

/** The node at the end of a path in one year's tree, using the same ways of splitting. Null if that year lacks it. */
function nodeAt(root: Node, path: Step[]): (Node & { den?: Den }) | null {
  let node = root;
  let den = root.d;
  for (let i = 0; i < path.length; i++) {
    const kids = node.w ? (node.w.find((w) => w.name === path[i].vn) ?? node.w[0]).c : node.c;
    if (!kids) return null;
    const hit = slicesFor(kids).slices.find((s) => s.path === path[i].child);
    if (!hit) return null;
    node = hit.node;
    den = node.d ?? den;
  }
  return { ...node, den };
}

type Unit = "total" | "s" | "f" | "h";
const UNITS: { id: Unit; label: string; per: string }[] = [
  { id: "total", label: "Total", per: "" }, { id: "s", label: "Per student", per: "per student" },
  { id: "f", label: "Per staff (FTE)", per: "per full-time-equivalent staff member" }, { id: "h", label: "Per employee", per: "per employee (headcount)" },
];
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

type Trend = { mixed?: boolean; years: number[]; buckets: { label: string; color: string; vals: (number | null)[] }[]; totals: number[] };

const fy = (y: number) => `FY${String(y).slice(2)}`;
const usdShortTotal = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}M` : n >= 1e3 ? `$${Math.round(n / 1e3).toLocaleString("en-US")}K` : `$${Math.round(n)}`;

/** The shown node's buckets across every year that has them. Buckets are matched by name; the long tail is summed. */
function trendFor(trees: Record<number, Node>, years: number[], path: Step[], viewName: string | undefined, slices: Slice[], unit: Unit): Trend | null {
  const bucketKeys = slices.map((s) => s.path);
  const out: Trend = { mixed: unit !== "total" && slices.some((s) => s.node.d?.[unit]), years: [], buckets: slices.map((s) => ({ label: s.node.l, color: s.color, vals: [] })), totals: [] };
  for (const y of years) {
    const t = trees[y];
    const n = t ? nodeAt(t, path) : null;
    const kids = n ? (n.w ? (n.w.find((w) => w.name === viewName) ?? n.w[0]).c : n.c) : null;
    if (!kids) continue;
    const div = unit === "total" ? 1 : n?.den?.[unit];
    if (!div) continue;
    const keys = keysOf(kids);
    const vals = slices.map((s) => {
      if (s.path === "rest") { const r = kids.reduce((a, k, j) => a + (bucketKeys.includes(keys[j]) ? 0 : k.v / ((unit !== "total" && k.d?.[unit]) || div)), 0); return r || null; }
      const j = keys.indexOf(s.path);
      return j >= 0 && kids[j].v > 0 ? kids[j].v / ((unit !== "total" && kids[j].d?.[unit]) || div) : null;
    });
    if (vals.every((v) => v === null)) continue;
    out.years.push(y);
    vals.forEach((v, i) => out.buckets[i].vals.push(v));
    out.totals.push(vals.reduce<number>((a, v) => a + (v ?? 0), 0));
  }
  return out.years.length >= 2 ? out : null;
}

function pctChange(vals: (number | null)[]): number | null {
  const present = vals.filter((v): v is number => v !== null);
  return present.length >= 2 && present[0] > 0 ? present[present.length - 1] / present[0] - 1 : null;
}

function StaffPanel({ t, selected }: { t: StaffTable; selected: number }) {
  const total = (kind: "fte" | "heads") => t.years.map((_, i) => t.rows.reduce<number | null>((x, r) => (r[kind][i] === null ? x : (x ?? 0) + r[kind][i]!), null));
  const fte = total("fte"), heads = total("heads");
  const teachers = t.years.map((_, i) => ((t.rows[0].fte[i] ?? 0) + (t.rows[1].fte[i] ?? 0)) || null);
  const n1 = (v: number | null) => (v === null ? "–" : v.toFixed(1));
  return (
    <div className="mt-5 border-t border-stone-100 pt-4">
      <h3 className="text-sm font-semibold text-stone-900">Staff by role: {t.who}</h3>
      <p className="mb-2 max-w-2xl text-xs text-stone-500">Positions the district reports as Southborough-funded. “FTE” counts a half-time job as 0.5; “people” counts every person on the payroll once. Substitutes and instructional aides are not counted here (their pay shows up as dollar lines).</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[26rem] text-xs tabular-nums">
          <thead>
            <tr className="text-stone-500">
              <th className="py-1 pr-2 text-left font-normal" rowSpan={2}>Role</th>
              {t.years.map((y) => <th key={y} colSpan={2} className={`px-2 py-1 text-center font-medium ${y === selected ? "text-stone-900" : ""}`}>{fy(y)}</th>)}
            </tr>
            <tr className="text-stone-400">
              {t.years.flatMap((y) => [<th key={`${y}f`} className="px-2 text-right font-normal">FTE</th>, <th key={`${y}p`} className="px-2 text-right font-normal">people</th>])}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r) => (
              <tr key={r.role} className="border-t border-stone-100">
                <td className="py-1 pr-2 text-left text-stone-800">{r.role}</td>
                {t.years.flatMap((y, i) => [<td key={`${y}f`} className="px-2 py-1 text-right text-stone-700">{n1(r.fte[i])}</td>, <td key={`${y}p`} className="px-2 py-1 text-right text-stone-700">{r.heads[i] ?? "–"}</td>])}
              </tr>
            ))}
            <tr className="border-t border-stone-300 font-medium">
              <td className="py-1 pr-2 text-left text-stone-900">All staff</td>
              {t.years.flatMap((y, i) => [<td key={`${y}f`} className="px-2 py-1 text-right">{n1(fte[i])}</td>, <td key={`${y}p`} className="px-2 py-1 text-right">{heads[i] ?? "–"}</td>])}
            </tr>
            <tr className="border-t border-stone-100 text-stone-700">
              <td className="py-1 pr-2 text-left">Students</td>
              {t.years.map((y, i) => <td key={y} colSpan={2} className="px-2 py-1 text-right">{t.students[i] ? t.students[i]!.toLocaleString("en-US") : "–"}</td>)}
            </tr>
            <tr className="text-stone-700">
              <td className="py-1 pr-2 text-left">Students per teacher (FTE)</td>
              {t.years.map((y, i) => <td key={y} colSpan={2} className="px-2 py-1 text-right">{t.students[i] && teachers[i] ? (t.students[i]! / teachers[i]!).toFixed(1) : "–"}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-stone-500">Teachers here are K-5 and grade 6–8 academic teachers. Specialists (art, music, PE, library and similar) and special education staff are listed on their own lines, so students per teacher is not the same as class size. A dash means the district book for that year does not list the figure.</p>
    </div>
  );
}

function TrendView({ trend, selected, unit }: { trend: Trend; selected: number; unit: Unit }) {
  const usd = unit === "total" ? usdFull : dollars;
  const usdShort = unit === "total" ? usdShortTotal : dollars;
  const W = 420, H = 150, pad = 8, n = trend.years.length;
  const max = Math.max(...trend.totals);
  const bw = Math.min(46, (W - pad * 2) / n - 10);
  return (
    <div className="mt-5 border-t border-stone-100 pt-4">
      <h3 className="text-sm font-semibold text-stone-900">How this changed by year</h3>
      <p className="mb-2 max-w-2xl text-xs text-stone-500">{unit !== "total" && <strong>Shown {UNITS.find((u) => u.id === unit)?.per}, using each year&apos;s own count. </strong>}Each bar is everything you are looking at, split into the same colors as the waffle. Only years with this level of detail are shown.</p>
      {!trend.mixed && <svg viewBox={`0 0 ${W} ${H + 18}`} role="img" className="w-full max-w-md"
        aria-label={`Totals by year: ${trend.years.map((y, i) => `${fy(y)} ${usd(trend.totals[i])}`).join(", ")}`}>
        {trend.years.map((y, i) => {
          const x = pad + (i + 0.5) * ((W - pad * 2) / n) - bw / 2;
          let top = H;
          return (
            <g key={y} opacity={y === selected ? 1 : 0.8}>
              {trend.buckets.map((b) => {
                const v = b.vals[i]; if (!v) return null;
                const h = (v / max) * (H - 14); top -= h;
                return <rect key={b.label} x={x} y={top} width={bw} height={Math.max(h, 0.5)} fill={b.color}><title>{`${fy(y)} ${b.label}: ${usd(v)}`}</title></rect>;
              })}
              <text x={x + bw / 2} y={H + 13} textAnchor="middle" fontSize="10" fill="#57534e" fontWeight={y === selected ? 700 : 400}>{fy(y)}</text>
              <text x={x + bw / 2} y={top - 3} textAnchor="middle" fontSize="9" fill="#44403c">{usdShort(trend.totals[i])}</text>
            </g>
          );
        })}
      </svg>}
      {trend.mixed && <p className="mb-2 max-w-2xl text-xs text-stone-500">Each row uses its own count of students, so the rows are not added together.</p>}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[28rem] text-xs tabular-nums">
          <thead><tr className="text-stone-500">
            <th className="py-1 pr-2 text-left font-normal"><span className="sr-only">Bucket</span></th>
            {trend.years.map((y) => <th key={y} className={`px-2 py-1 text-right font-medium ${y === selected ? "text-stone-900" : ""}`}>{fy(y)}</th>)}
            <th className="px-2 py-1 text-right font-normal">Change</th>
          </tr></thead>
          <tbody>
            {trend.buckets.map((b) => {
              const ch = pctChange(b.vals);
              return (
                <tr key={b.label} className="border-t border-stone-100">
                  <td className="py-1 pr-2 text-left text-stone-800"><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: b.color }} aria-hidden />{b.label}</td>
                  {b.vals.map((v, i) => <td key={i} className="px-2 py-1 text-right text-stone-700">{v === null ? "–" : usdShort(v)}</td>)}
                  <td className="px-2 py-1 text-right">{ch === null ? "" : <span className={ch > 0.0005 ? "text-amber-800" : ch < -0.0005 ? "text-emerald-700" : "text-stone-500"}>{ch > 0 ? "+" : ""}{(ch * 100).toFixed(0)}%</span>}</td>
                </tr>
              );
            })}
            {!trend.mixed && <tr className="border-t border-stone-300 font-medium">
              <td className="py-1 pr-2 text-left text-stone-900">Total</td>
              {trend.totals.map((v, i) => <td key={i} className="px-2 py-1 text-right text-stone-900">{usdShort(v)}</td>)}
              <td className="px-2 py-1 text-right text-stone-500">{(() => { const c = pctChange(trend.totals); return c === null ? "" : `${c > 0 ? "+" : ""}${(c * 100).toFixed(0)}%`; })()}</td>
            </tr>}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-stone-500">Change is from {fy(trend.years[0])} to {fy(trend.years[n - 1])}; a dash means that year has no figure for the item. Dollars are not adjusted for inflation.</p>
    </div>
  );
}

/**
 * A 10 × 10 waffle: each square is 1% of whatever you are looking at. Pick a slice to see it as its own waffle,
 * and keep going down to individual accounts.
 */
export function WaffleDrill({ trees, years, initialYear, requestedYears = [] }: {
  trees: Record<number, Node>; years: number[]; initialYear: number; requestedYears?: number[];
}) {
  const [year, setYear] = useState(initialYear);
  const tree = trees[year];
  const prevLabel = fy(year - 1);
  const [path, setPath] = useState<Step[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const trail = useMemo(() => resolve(tree, path), [tree, path]);
  const node = trail[trail.length - 1].node;
  const [viewOf, setViewOf] = useState<Record<string, number>>({});
  const key = `${year}/` + path.map((p) => `${p.view}.${p.child}`).join("/");
  const view = Math.min(viewOf[key] ?? 0, (node.w?.length ?? 1) - 1);
  const kids = node.w ? node.w[view].c : node.c ?? [];
  const { slices } = useMemo(() => slicesFor(kids), [kids]);
  const grid: number[] = slices.flatMap((s, i) => Array(s.cells).fill(i));
  const den = [...trail].reverse().find((t) => t.node.d)?.node.d;
  const [wantUnit, setUnit] = useState<Unit>("total");
  const mode: Unit = wantUnit !== "total" && den?.[wantUnit] ? wantUnit : "total";
  const div = mode === "total" ? 1 : den![mode]!;
  const fmt = (v: number, n?: Node) => mode === "total" ? usdFull(v) : dollars(v / ((n?.d?.[mode]) || div));
  const unit = node.v / 100;
  const trend = useMemo(() => trendFor(trees, years, path.slice(0, trail.length - 1), node.w?.[view]?.name, slices, mode), [trees, years, path, trail.length, node, view, slices, mode]);

  const go = (s: Slice) => { if (s.node.c || s.node.w) { setPath([...path, { view, child: s.path, vn: node.w?.[view]?.name }]); setHover(null); } };
  const up = (to: number) => { setPath(path.slice(0, to)); setHover(null); };
  const parent = trail.length > 1 ? trail[trail.length - 2].node : null;

  const pickYear = (y: number) => { setPath(path.slice(0, resolve(trees[y], path).length - 1)); setYear(y); setHover(null); };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-stone-700" id="waffle-year-label">Fiscal year</span>
        <div role="group" aria-labelledby="waffle-year-label" className="inline-flex flex-wrap rounded-md border border-stone-300 bg-white p-0.5 text-sm">
          {years.map((y) => (
            <button key={y} type="button" aria-pressed={y === year} onClick={() => pickYear(y)}
              className={`rounded px-3 py-1 ${y === year ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>{fy(y)}</button>
          ))}
        </div>
        <span className="text-xs text-stone-500">July {year - 1} to June {year}</span>
      </div>
      {requestedYears.includes(year) && (
        <p className="mb-3 max-w-2xl rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Town department figures for {fy(year)} are the amounts requested in the Town Meeting warrant book; the final vote may differ. School figures are from the district&apos;s approved budget books.
        </p>
      )}
      <nav aria-label="Where you are in the budget" className="mb-3 flex flex-wrap items-center gap-1 text-sm">
        {trail.map((t, i) => (
          <span key={i} className="flex items-center gap-1">
            {i > 0 && <span className="text-stone-400" aria-hidden>/</span>}
            {i < trail.length - 1
              ? <button type="button" onClick={() => up(i)} className="rounded px-1 text-[var(--brand)] hover:underline">{t.node.l}</button>
              : <span className="px-1 font-medium text-stone-900" aria-current="page">{t.node.l}</span>}
          </span>
        ))}
        {path.length > 0 && <button type="button" onClick={() => up(path.length - 1)} className="ml-auto rounded border border-stone-300 px-2 py-0.5 text-xs text-stone-600 hover:bg-stone-50">← Back</button>}
      </nav>

      <div className="mb-3">
        <p className="text-2xl font-semibold text-stone-900">{fmt(node.v)}{mode !== "total" && <span className="ml-1 text-sm font-normal text-stone-500">{UNITS.find((u) => u.id === mode)?.per}</span>}
          {parent && <span className="ml-2 text-sm font-normal text-stone-500">{pct(node.v / parent.v)} of {parent.l}</span>}
          {node.p && mode === "total" ? <span className="ml-2 text-sm font-normal">{<Change now={node.v} prev={node.p} />} <span className="text-stone-400">vs {prevLabel}</span></span> : null}
        </p>
        {node.n && <p className="mt-1 max-w-2xl text-sm text-stone-600">{node.n}</p>}
        {node.k && (
          <dl className="mt-2 flex flex-wrap gap-2">
            {node.k.map((x) => (
              <div key={x.label} className="rounded-md border border-stone-200 bg-stone-50 px-3 py-1.5">
                <dt className="text-xs text-stone-500">{x.label}</dt>
                <dd className="text-sm font-semibold tabular-nums text-stone-900">{x.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {den && (den.s || den.f || den.h) && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-stone-700" id="waffle-unit-label">Show dollars</span>
          <div role="group" aria-labelledby="waffle-unit-label" className="inline-flex flex-wrap rounded-md border border-stone-300 bg-white p-0.5 text-sm">
            {UNITS.filter((u) => u.id === "total" || den[u.id]).map((u) => (
              <button key={u.id} type="button" aria-pressed={mode === u.id} onClick={() => setUnit(u.id)}
                className={`rounded px-3 py-1 ${mode === u.id ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>{u.label}</button>
            ))}
          </div>
          {mode !== "total" && <span className="text-xs text-stone-500">Divided by {den[mode]!.toLocaleString("en-US", { maximumFractionDigits: 1 })} {mode === "s" ? "students" : mode === "f" ? "full-time-equivalent staff" : "employees"} ({den.who}).</span>}
        </div>
      )}

      {node.w && node.w.length > 1 && (
        <div role="group" aria-label="Ways to split this budget" className="mb-3 inline-flex flex-wrap rounded-md border border-stone-300 bg-white p-0.5 text-sm">
          {node.w.map((w, i) => (
            <button key={w.name} type="button" aria-pressed={view === i} onClick={() => setViewOf({ ...viewOf, [key]: i })}
              className={`rounded px-3 py-1 ${view === i ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>{w.name}</button>
          ))}
        </div>
      )}

      {slices.length === 0 ? (
        <p className="rounded-lg border border-dashed border-stone-300 px-4 py-3 text-sm text-stone-500">This is the most detailed level available for this item.</p>
      ) : (
        <div className="grid items-start gap-6 md:grid-cols-[minmax(0,17rem)_1fr]">
          <div>
            <svg viewBox="0 0 110 110" role="img" className="w-full max-w-[17rem]"
              aria-label={`${node.l}: ${slices.map((s) => `${s.node.l} ${pct(s.share)}`).join(", ")}. Each square is 1%.`}>
              {grid.map((si, n) => {
                const s = slices[si];
                // fill row by row from the top-left so the biggest slice reads first
                const col = n % 10, row = Math.floor(n / 10);
                const drill = !!(s.node.c || s.node.w);
                return (
                  <rect key={n} x={col * 11} y={row * 11} width={10} height={10} rx={1.5} fill={s.color}
                    opacity={hover === null || hover === si ? 1 : 0.25} className={drill ? "cursor-pointer" : ""}
                    onMouseEnter={() => setHover(si)} onMouseLeave={() => setHover(null)} onClick={() => go(s)}>
                    <title>{`${s.node.l}: ${fmt(s.node.v, s.node)} (${pct(s.share)})${drill ? ". Click to see what's inside." : ""}`}</title>
                  </rect>
                );
              })}
            </svg>
            <p className="mt-2 text-xs text-stone-500">Each square is 1% of {fmt(node.v)}, about {mode === "total" ? usdFull(unit) : dollars(unit / div)}.</p>
          </div>

          <ul className="divide-y divide-stone-100 text-sm" onMouseLeave={() => setHover(null)}>
            {slices.map((s, i) => {
              const drill = !!(s.node.c || s.node.w);
              const body = (
                <span className="grid w-full grid-cols-[1rem_1fr_auto] items-baseline gap-x-2">
                  <span className="mt-1 inline-block h-3 w-3 self-center rounded-sm" style={{ background: s.color }} aria-hidden />
                  <span className="text-left">
                    <span className="font-medium text-stone-800">{s.node.l}</span>
                    {s.node.n && <span className="block text-xs text-stone-500">{s.node.n}</span>}
                  </span>
                  <span className="text-right tabular-nums text-stone-700">
                    {fmt(s.node.v, s.node)} <span className="text-stone-400">· {pct(s.share)}</span>
                    {mode === "total" && <span className="block text-xs"><Change now={s.node.v} prev={s.node.p} /></span>}
                  </span>
                </span>
              );
              return (
                <li key={i} onMouseEnter={() => setHover(i)} className={hover === i ? "bg-stone-50" : ""}>
                  {drill
                    ? <button type="button" onClick={() => go(s)} className="flex w-full items-center gap-2 py-2 pr-1 text-left hover:bg-stone-50">{body}<span className="text-stone-400" aria-hidden>›</span></button>
                    : <div className="flex w-full items-center gap-2 py-2 pr-1">{body}<span className="w-2" aria-hidden /></div>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {trend && <TrendView trend={trend} selected={year} unit={mode} />}
      {node.t && <StaffPanel t={node.t} selected={year} />}

      {node.f?.map((t) => <p key={t} className="mt-3 max-w-2xl border-t border-stone-100 pt-2 text-xs leading-relaxed text-stone-600">{t}</p>)}
    </div>
  );
}
