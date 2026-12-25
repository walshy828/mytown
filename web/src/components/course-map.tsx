"use client";

import { useEffect, useRef, useState } from "react";
import type { CourseHole, Hazard, TeeName } from "@/lib/golf";
import { Icon } from "./visual";

const TEES: { id: TeeName; label: string; dot: string }[] = [
  { id: "blue", label: "Blue", dot: "#1d4ed8" }, { id: "white", label: "White", dot: "#ffffff" }, { id: "gold", label: "Gold", dot: "#d9a520" },
];
const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const nth = (n: number) => `${n}${["th", "st", "nd", "rd"][n] ?? "th"}`;

/**
 * The course from the air, one hole at a time: pick a number on the photo or a column beside it and the photo moves in on
 * that hole, a ball runs from tee to green, and the panel says how long and hard it is and what the town has done there.
 * Everything is in the photo's own pixels (`w` by `h`), worked out on the server (aerialMarks, lib/golf.ts). The columns
 * are the real controls; the numbers on the photo repeat them for a pointer.
 */
export function CourseMap({ photo, outline, labels, holes, hazards, alt }: {
  photo: { src: string; width: number; height: number }; outline: string; labels: { text: string; x: number; y: number }[]; holes: CourseHole[]; hazards: Hazard[]; alt: string;
}) {
  const [at, setAt] = useState<number | null>(null), [tee, setTee] = useState<TeeName>("blue"), [run, setRun] = useState(0);
  const ball = useRef<SVGCircleElement>(null);
  const { width: w, height: h } = photo, hole = holes.find((x) => x.n === at) ?? null;
  const pick = (n: number | null) => { setAt(n); setRun((r) => r + 1); };
  const step = (by: number) => { const i = holes.findIndex((x) => x.n === at); pick(holes[(i + by + holes.length) % holes.length].n); };

  useEffect(() => {
    if (!hole || !ball.current?.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const a = ball.current.animate([{ offsetDistance: "0%" }, { offsetDistance: "100%" }], { duration: 900 + hole.yards.blue * 3, delay: 650, easing: "cubic-bezier(.3,.1,.3,1)", fill: "both" });
    return () => a.cancel();
  }, [hole, run]);

  // Fill the frame with the hole, never showing past the photo's edge.
  let z = 1, tx = 0, ty = 0;
  if (hole) {
    const xs = hole.line.map((p) => p[0]), ys = hole.line.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    z = Math.min(w / (x1 - x0 + w * 0.16), h / (y1 - y0 + h * 0.2), 2.4);
    const keep = (mid: number, size: number) => Math.min(0, Math.max(100 - 100 * z, 50 - (mid / size) * 100 * z));
    tx = keep((x0 + x1) / 2, w); ty = keep((y0 + y1) / 2, h);
  }
  const px = w / 700 / z;   // about one screen pixel on a desktop, whatever the zoom
  const path = (l: [number, number][]) => `M${l.map((p) => p.join(",")).join(" L")}`;
  const still = { transform: `translate(-50%, -50%) scale(${1 / z})` };
  const max = Math.max(...holes.map((x) => x.yards.blue)), sum = (t: TeeName) => holes.reduce((a, x) => a + x.yards[t], 0);

  const count = (k: Hazard["kind"]) => hazards.filter((x) => x.kind === k && (!hole || x.holes.includes(hole.n))).length;
  const inPlay = [count("bunker") ? some(count("bunker"), "bunker") : "No bunkers", count("tree") ? `${some(count("tree"), "tree")} standing in or beside the fairway` : ""];
  const most = (of: (x: CourseHole) => number) => holes.reduce((a, b) => (of(b) > of(a) ? b : a));
  const starts = [
    { label: "Longest", hole: most((x) => x.yards[tee]) }, { label: "Shortest", hole: most((x) => -x.yards[tee]) },
    { label: "Hardest", hole: most((x) => -x.rank) }, { label: "Most in the town's records", hole: most((x) => x.notes.length) },
  ];

  return (
    <div className="grid lg:grid-cols-12 [&>*]:min-w-0">
      <div role="group" aria-label={alt} className="relative w-full self-start overflow-hidden bg-stone-200 lg:col-span-7" style={{ aspectRatio: `${w} / ${h}` }}>
        <div className="absolute inset-0 origin-top-left transition-transform duration-700 ease-in-out motion-reduce:transition-none" style={{ transform: `translate(${tx}%, ${ty}%) scale(${z})` }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- one fixed photo, already sized; no image server needed */}
          <img src={photo.src} alt="" width={w} height={h} fetchPriority="high" className="absolute inset-0 h-full w-full" />
          <svg viewBox={`0 0 ${w} ${h}`} aria-hidden className="absolute inset-0 h-full w-full">
            <path d={outline} fill="none" stroke="#ffffff" strokeWidth={2.5 * px} strokeLinejoin="round" opacity={hole ? 0.5 : 1} />
            {holes.map((x) => {
              const on = x.n === at, tip = x.line.at(-1)!, start = x.line[0], s = 5 * px;
              return (
                <g key={x.n} opacity={hole && !on ? 0.25 : 1} onClick={() => pick(x.n)} className="cursor-pointer">
                  <path d={path(x.line)} fill="none" stroke="transparent" strokeWidth={26 * px} />
                  <path d={path(x.line)} fill="none" stroke="#1c1917" strokeOpacity={0.45} strokeWidth={(on ? 7 : 5) * px} strokeLinejoin="round" strokeLinecap="round" />
                  <path d={path(x.line)} fill="none" stroke={on ? "#facc15" : "#ffffff"} strokeWidth={(on ? 3.5 : 2.25) * px} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={on ? undefined : `${7 * px} ${5 * px}`} />
                  <rect x={start[0] - s} y={start[1] - s} width={2 * s} height={2 * s} rx={px} fill="#ffffff" stroke="#1c1917" strokeWidth={px} />
                  <path d="M0,0 V-24 L13,-18.5 L0,-13" transform={`translate(${tip[0]} ${tip[1]}) scale(${(on ? 1 : 0.65) * px})`} fill="#dc2626" stroke="#ffffff" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
                </g>
              );
            })}
            {hazards.map((z) => {
              const [x, y] = z.at, on = !hole || z.holes.includes(hole.n), s = (hole ? 1.4 : 0.85) * px;
              return (
                <g key={`${x},${y}`} opacity={on ? 1 : 0.15} pointerEvents="none">
                  {z.kind === "bunker" ? <circle cx={x} cy={y} r={hole ? 9 * px : 2.75 * px} fill={hole ? "none" : "#fdf0cd"} stroke={hole ? "#fde68a" : "#44403c"} strokeWidth={(hole ? 1.75 : 0.75) * px} />
                    : <g transform={`translate(${x} ${y}) scale(${s})`}><circle r={8} fill="#14532d" stroke="#ffffff" strokeWidth={1} /><path d="M0,-6 L3.2,-1.8 H1.7 L4.4,2.4 H0.9 V5 H-0.9 V2.4 H-4.4 L-1.7,-1.8 H-3.2 Z" fill="#ffffff" /></g>}
                </g>
              );
            })}
            {hole && <circle ref={ball} r={5 * px} fill="#ffffff" stroke="#1c1917" strokeWidth={px} style={{ offsetPath: `path("${path(hole.line)}")`, offsetDistance: "100%", offsetRotate: "0deg" }} />}
          </svg>
          {labels.map((l) => (
            <span key={l.text} aria-hidden className={`pointer-events-none absolute whitespace-nowrap rounded bg-stone-900/75 px-1.5 py-0.5 text-[10px] font-medium leading-tight text-white transition-opacity sm:text-xs ${hole ? "opacity-0" : ""}`}
              style={{ left: `${(l.x / w) * 100}%`, top: `${(l.y / h) * 100}%`, ...still }}>{l.text}</span>
          ))}
          {holes.map((x) => (
            <button key={x.n} type="button" tabIndex={-1} aria-hidden onClick={() => pick(x.n)} title={`Hole ${x.n}`}
              className={`absolute grid h-6 w-6 place-items-center rounded-full border-2 text-xs font-bold tabular-nums shadow transition-opacity sm:h-7 sm:w-7 sm:text-sm ${x.n === at ? "border-white bg-[var(--brand)] text-white" : "border-[var(--brand)] bg-white text-[var(--brand-ink)] hover:bg-yellow-100"} ${hole && x.n !== at ? "opacity-60" : ""}`}
              style={{ left: `${(x.mid[0] / w) * 100}%`, top: `${(x.mid[1] / h) * 100}%`, ...still }}>{x.n}</button>
          ))}
        </div>
        {hole && (
          <button type="button" onClick={() => pick(null)} className="absolute right-2 top-2 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-white/95 px-3 text-sm font-medium text-stone-900 shadow hover:bg-white">
            <Icon name="Map" size={14} className="text-[var(--brand)]" />Whole course
          </button>
        )}
      </div>

      <div className="space-y-3 px-4 py-3 lg:col-span-5 lg:py-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-sm font-medium text-stone-900">Pick a hole <span className="font-normal text-stone-500">Taller is longer</span></p>
          <div role="group" aria-label="Which tees" className="flex gap-1">
            {TEES.map((t) => (
              <button key={t.id} type="button" aria-pressed={tee === t.id} onClick={() => setTee(t.id)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs ${tee === t.id ? "border-[var(--brand)] bg-[var(--brand)]/5 font-semibold text-stone-900" : "border-stone-200 text-stone-600 hover:border-stone-300"}`}>
                <span aria-hidden className="h-2.5 w-2.5 rounded-full border border-stone-400" style={{ background: t.dot }} />{t.label}
              </button>
            ))}
          </div>
        </div>
        <div role="group" aria-label="Holes" className="grid grid-cols-9 gap-1 sm:gap-1.5">
          {holes.map((x) => {
            const on = x.n === at;
            return (
              <button key={x.n} type="button" aria-pressed={on} aria-label={`Hole ${x.n}, par ${x.par}, ${x.yards[tee]} yards`} onClick={() => pick(on ? null : x.n)}
                className={`flex flex-col items-center rounded-md border px-0.5 pb-1 pt-1 ${on ? "border-[var(--brand)] bg-[var(--brand)]/5" : "border-transparent hover:bg-stone-100"}`}>
                <span className="flex h-10 w-full items-end justify-center"><span className={`w-3/5 rounded-t-sm transition-[height] duration-300 ${on ? "bg-[var(--brand)]" : "bg-[var(--brand)]/35"}`} style={{ height: `${(x.yards[tee] / max) * 100}%` }} /></span>
                <span className="mt-0.5 text-sm font-semibold tabular-nums text-stone-900">{x.n}</span>
                <span className="text-[11px] leading-none tabular-nums text-stone-600">{x.yards[tee]}</span>
              </button>
            );
          })}
        </div>
        <div aria-live="polite" className="min-h-[6.5rem] rounded-lg bg-stone-50 px-3 py-2.5 text-sm">
          {hole ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-semibold leading-tight text-[var(--brand-ink)]">Hole {hole.n}</h3>
                <span className="flex gap-1">
                  {([["Previous hole", -1], ["Next hole", 1]] as const).map(([label, by]) => (
                    <button key={by} type="button" aria-label={label} onClick={() => step(by)} className="grid h-8 w-8 place-items-center rounded-full border border-stone-300 bg-white text-[var(--brand)] hover:border-stone-400">
                      <Icon name="ArrowRight" size={15} className={by < 0 ? "rotate-180" : ""} />
                    </button>
                  ))}
                </span>
              </div>
              <p className="text-stone-700"><strong className="font-semibold text-stone-900">Par {hole.par}</strong>, {hole.yards[tee]} yards from the {tee} tees. {hole.rank === 1 ? "Rated the hardest" : hole.rank === holes.length ? "Rated the easiest" : `Rated ${nth(hole.rank)} hardest`} of the nine.</p>
              <p className="text-stone-700">{[...inPlay, hole.water].filter(Boolean).join(". ")}.</p>
              <ul className="mt-1.5 space-y-1 text-stone-700">
                {hole.notes.map((n) => <li key={n.text} className="flex gap-2"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand)]" /><span>{n.text}{n.cite && <> <a href={n.cite.href} className="text-xs text-[var(--brand)] hover:underline">{n.cite.label}</a></>}</span></li>)}
              </ul>
            </>
          ) : (
            <>
            <p className="text-stone-700"><strong className="font-semibold text-stone-900">Nine holes, par {holes.reduce((a, x) => a + x.par, 0)}</strong>, {sum(tee).toLocaleString("en-US")} yards from the {tee} tees. Pick a hole to move in on it and see what the town has changed or plans there.</p>
            <ul className="mt-2 divide-y divide-stone-200">
              {starts.map((s) => (
                <li key={s.label}><button type="button" onClick={() => pick(s.hole.n)} className="flex min-h-9 w-full items-center justify-between gap-3 text-left hover:text-[var(--brand)]">
                  <span className="text-stone-600">{s.label}</span><span className="inline-flex items-center gap-1.5 font-medium text-[var(--brand)]">Hole {s.hole.n}<Icon name="ArrowRight" size={14} /></span>
                </button></li>
              ))}
            </ul>
            </>
          )}
        </div>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
          <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm border border-stone-800 bg-white" />Tee</span>
          <span className="inline-flex items-center gap-1.5"><svg aria-hidden viewBox="-2 -26 18 28" className="h-3.5 w-3"><path d="M0,0 V-24 L13,-18.5 L0,-13" fill="#dc2626" stroke="#57534e" strokeWidth={2} strokeLinejoin="round" /></svg>Green</span>
          <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full border border-stone-600 bg-amber-100" />Bunker (sand)</span>
          <span className="inline-flex items-center gap-1.5"><span aria-hidden className="grid h-3.5 w-3.5 place-items-center rounded-full bg-green-900 text-white"><svg viewBox="-7 -7 14 14" className="h-3 w-3"><path d="M0,-6 L3.2,-1.8 H1.7 L4.4,2.4 H0.9 V5 H-0.9 V2.4 H-4.4 L-1.7,-1.8 H-3.2 Z" fill="currentColor" /></svg></span>Tree in play</span>
        </p>
      </div>
    </div>
  );
}
