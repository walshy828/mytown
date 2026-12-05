"use client";

import { useMemo, useState } from "react";
import type { Node } from "@/lib/budget-tree";
import { usd } from "@/components/ui";

const COLORS = ["#2a78d6", "#e07b1a", "#1b9e77", "#b5459c", "#c9a000", "#3b8fb5", "#c8423c", "#7a8f2b", "#7a5cc2"];
const OTHER = "#a8a6a0";
const MAX_SLICES = 9;

type Slice = { node: Node; color: string; cells: number; share: number; path: number | "rest" };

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
  const items: { node: Node; path: number | "rest"; v: number }[] = shown.map((x) => ({ node: x.c, path: x.i, v: x.c.v }));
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

type Step = { view: number; child: number | "rest" };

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

/**
 * A 10 × 10 waffle: each square is 1% of whatever you are looking at. Pick a slice to see it as its own waffle,
 * and keep going down to individual accounts.
 */
export function WaffleDrill({ tree, prevLabel }: { tree: Node; prevLabel: string }) {
  const [path, setPath] = useState<Step[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const trail = useMemo(() => resolve(tree, path), [tree, path]);
  const node = trail[trail.length - 1].node;
  const [viewOf, setViewOf] = useState<Record<string, number>>({});
  const key = path.map((p) => `${p.view}.${p.child}`).join("/");
  const view = Math.min(viewOf[key] ?? 0, (node.w?.length ?? 1) - 1);
  const kids = node.w ? node.w[view].c : node.c ?? [];
  const { slices } = useMemo(() => slicesFor(kids), [kids]);
  const grid: number[] = slices.flatMap((s, i) => Array(s.cells).fill(i));
  const unit = node.v / 100;

  const go = (s: Slice) => { if (s.node.c || s.node.w) { setPath([...path, { view, child: s.path }]); setHover(null); } };
  const up = (to: number) => { setPath(path.slice(0, to)); setHover(null); };
  const parent = trail.length > 1 ? trail[trail.length - 2].node : null;

  return (
    <div>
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
        <p className="text-2xl font-semibold text-stone-900">{usd(node.v)}
          {parent && <span className="ml-2 text-sm font-normal text-stone-500">{pct(node.v / parent.v)} of {parent.l}</span>}
          {node.p ? <span className="ml-2 text-sm font-normal">{<Change now={node.v} prev={node.p} />} <span className="text-stone-400">vs {prevLabel}</span></span> : null}
        </p>
        {node.n && <p className="mt-1 max-w-2xl text-sm text-stone-600">{node.n}</p>}
      </div>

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
                    <title>{`${s.node.l}: ${usd(s.node.v)} (${pct(s.share)})${drill ? ". Click to see what's inside." : ""}`}</title>
                  </rect>
                );
              })}
            </svg>
            <p className="mt-2 text-xs text-stone-500">Each square is 1% of {usd(node.v)}, about {usd(unit)}.</p>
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
                    {usd(s.node.v)} <span className="text-stone-400">· {pct(s.share)}</span>
                    <span className="block text-xs"><Change now={s.node.v} prev={s.node.p} /></span>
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

      {node.f?.map((t) => <p key={t} className="mt-3 max-w-2xl border-t border-stone-100 pt-2 text-xs leading-relaxed text-stone-600">{t}</p>)}
    </div>
  );
}
