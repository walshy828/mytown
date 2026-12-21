"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PoliceEvents } from "@/components/police-events";
import { CATEGORY, type CallRow, cornerKey, GROUPS, type MapData, num, type PoliceData } from "@/lib/police-shared";

type Mode = "heat" | "streets";
type Pick = { title: string; note: string; total: number; byType: [string, number][] };

/** Light-to-dark single hue (magnitude). */
const RAMP = ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#2a78d6", "#1c5cab", "#104281", "#0d366b"];
const HEAT = ["#fde9a8", "#f8c04e", "#f08a2c", "#d9541f", "#a92a1c", "#6f1212"];
/** Sensitive calls are counted on the page but not placed on the map. */
const NOT_MAPPED = new Set(["welfare"]);
const M_LAT = 111_000, M_LON = 82_000;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Points every `gap` metres along a street, to spread calls the log places only by street name. */
function samples(lines: [number, number][][], gap = 70): [number, number][] {
  const out: [number, number][] = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const n = Math.max(1, Math.round(Math.hypot((b[0] - a[0]) * M_LON, (b[1] - a[1]) * M_LAT) / gap));
      for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
  }
  return out;
}

/** Even-odd test against the town line's segments, in any order: long roads run on into the next towns. */
function inTown(p: [number, number], boundary: MapData["boundary"]) {
  if (!boundary.length) return true;
  let inside = false;
  for (const line of boundary) {
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1], [bx, by] = line[i];
      if ((ay > p[1]) !== (by > p[1]) && p[0] < ax + ((bx - ax) * (p[1] - ay)) / (by - ay)) inside = !inside;
    }
  }
  return inside;
}

/**
 * `calls` are the ones in the chosen period, day and time, of every type: the map has its own type buttons. They start
 * from the page's type filter (`type`: "all", a category, or "group:<key>") and follow it again whenever that changes.
 */
export function PoliceMap({ data, map, calls: inPeriod, type }: { data: PoliceData; map: MapData; calls: CallRow[]; type: string }) {
  const [own, setOwn] = useState<{ type: string; set: string[] } | null>(null);
  const mappable = Object.keys(CATEGORY).filter((c) => !NOT_MAPPED.has(c) && data.categories.includes(c));
  const fromPage = mappable.filter((c) => type === "all" || type === c || type === `group:${CATEGORY[c].group}`);
  const chosen = own?.type === type ? own.set : fromPage;
  const everything = chosen.length === mappable.length;
  const chosenKey = chosen.join(",");
  const calls = useMemo(() => {
    const keys = new Set(chosenKey.split(","));
    return inPeriod.filter((c) => keys.has(data.categories[c[2]]));
  }, [inPeriod, data, chosenKey]);
  const counts = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of inPeriod) n.set(data.categories[c[2]], (n.get(data.categories[c[2]]) ?? 0) + 1);
    return n;
  }, [inPeriod, data]);
  const choose = (set: string[]) => setOwn({ type, set: set.length ? set : mappable });
  // From "everything", a tap shows just that type; after that, taps add and remove types.
  const toggle = (c: string) => choose(everything ? [c] : chosen.includes(c) ? chosen.filter((x) => x !== c) : mappable.filter((x) => x === c || chosen.includes(x)));
  const [mode, setMode] = useState<Mode>("heat");
  const [spread, setSpread] = useState(true);
  const [width, setWidth] = useState(800);
  const [view, setView] = useState({ zoom: 1, cx: 0, cy: 0 }); // centre offset in metres from the town's middle
  const [sel, setSel] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const height = Math.round(Math.min(620, Math.max(340, width * 0.72)));

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bounds = useMemo(() => {
    const pts = map.boundary.length ? map.boundary.flat() : Object.values(map.streets).flatMap((s) => s.lines.flat());
    const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
    const lon = (Math.min(...lons) + Math.max(...lons)) / 2, lat = (Math.min(...lats) + Math.max(...lats)) / 2;
    return { lon, lat, w: (Math.max(...lons) - Math.min(...lons)) * M_LON, h: (Math.max(...lats) - Math.min(...lats)) * M_LAT };
  }, [map]);

  const scale = Math.min(width / bounds.w, height / bounds.h) * 0.96 * view.zoom;
  const project = (p: [number, number]): [number, number] => [
    width / 2 + ((p[0] - bounds.lon) * M_LON - view.cx) * scale,
    height / 2 - ((p[1] - bounds.lat) * M_LAT - view.cy) * scale,
  ];

  // Counts for the filtered calls: exact corners, calls known only by street, and every call by its first street.
  const places = useMemo(() => {
    const corners = new Map<string, number>(), streetOnly = new Map<number, number>(), streets = new Map<number, number>();
    let mapped = 0, exact = 0, unplaced = 0;
    for (const [, , cat, , s, x] of calls) {
      if (NOT_MAPPED.has(data.categories[cat])) continue;
      if (s < 0 || !map.streets[data.streets[s]]) { unplaced++; continue; }
      mapped++;
      streets.set(s, (streets.get(s) ?? 0) + 1);
      const key = x >= 0 ? cornerKey(s, x) : "";
      if (x >= 0 && map.corners[key]) { corners.set(key, (corners.get(key) ?? 0) + 1); exact++; }
      else streetOnly.set(s, (streetOnly.get(s) ?? 0) + 1);
    }
    return { corners, streetOnly, streets, mapped, exact, unplaced };
  }, [calls, data, map]);

  const sampled = useMemo(() => new Map(data.streets.map((name, i) => {
    const all = map.streets[name] ? samples(map.streets[name].lines) : [];
    const inside = all.filter((p) => inTown(p, map.boundary));
    return [i, inside.length ? inside : all];
  })), [data, map]);
  const maxStreet = Math.max(1, ...places.streets.values());
  const streetName = (i: number) => map.streets[data.streets[i]]?.name ?? data.streets[i];
  const cornerName = (key: string) => key.split("|").map((i) => streetName(Number(i))).join(" at ");

  const topCorners = [...places.corners].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const topStreets = [...places.streets].sort((a, b) => b[1] - a[1]).slice(0, 8);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = width * dpr;
    el.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = ctx.lineJoin = "round";
    const stroke = (line: [number, number][]) => {
      ctx.beginPath();
      line.forEach((p, i) => { const [x, y] = project(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.stroke();
    };
    ctx.strokeStyle = "#a8a29e"; ctx.lineWidth = 1.2; ctx.setLineDash([5, 4]);
    map.boundary.forEach(stroke);
    ctx.setLineDash([]);
    ctx.strokeStyle = "#d6d3d1"; ctx.lineWidth = Math.max(0.6, view.zoom * 0.5);
    Object.values(map.streets).forEach((s) => s.lines.forEach(stroke));

    if (mode === "streets") {
      // Square-root steps: one very busy road would otherwise flatten everything else.
      [...places.streets].sort((a, b) => a[1] - b[1]).forEach(([s, n]) => {
        const t = Math.sqrt(n / maxStreet);
        ctx.strokeStyle = RAMP[Math.min(RAMP.length - 1, Math.floor(t * RAMP.length))];
        ctx.lineWidth = 1.5 + t * 6;
        map.streets[data.streets[s]].lines.forEach(stroke);
      });
    } else {
      const heat = document.createElement("canvas");
      heat.width = width; heat.height = height;
      const h = heat.getContext("2d")!;
      const radius = Math.min(60, Math.max(9, 190 * scale));
      const points: [number, number, number][] = []; // x, y, weight
      places.corners.forEach((n, key) => points.push([...project(map.corners[key]), n]));
      if (spread) places.streetOnly.forEach((n, s) => {
        const pts = sampled.get(s) ?? [];
        pts.forEach((p) => points.push([...project(p), n / pts.length]));
      });
      // Add weights onto a grid, then blur it with a soft brush; the scale tops out at a high percentile.
      const cell = Math.max(3, Math.round(radius / 3));
      const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell);
      const grid = new Float32Array(cols * rows);
      const reach = Math.ceil(radius / cell);
      for (const [x, y, w] of points) {
        const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
        for (let j = Math.max(0, gy - reach); j <= Math.min(rows - 1, gy + reach); j++) {
          for (let i = Math.max(0, gx - reach); i <= Math.min(cols - 1, gx + reach); i++) {
            const d = Math.hypot((i + 0.5) * cell - x, (j + 0.5) * cell - y) / radius;
            if (d < 1) grid[j * cols + i] += w * (1 - d * d) ** 2;
          }
        }
      }
      const filled = Array.from(grid).filter((v) => v > 0).sort((a, b) => a - b);
      const top = filled[Math.floor(filled.length * 0.985)] || 1;
      const img = h.createImageData(cols, rows);
      const stops = HEAT.map(rgb);
      grid.forEach((v, i) => {
        if (v <= 0) return;
        const t = Math.min(1, Math.sqrt(v / top));
        const [r, g, b] = stops[Math.min(stops.length - 1, Math.floor(t * stops.length))];
        img.data.set([r, g, b, Math.round(Math.min(1, t * 2.2) * 205)], i * 4);
      });
      h.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(heat, 0, 0, cols, rows, 0, 0, cols * cell, rows * cell);
    }

    if (sel) {
      ctx.strokeStyle = "#14263f";
      if (sel.includes("|")) {
        const [x, y] = project(map.corners[sel]);
        ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.lineWidth = 3;
        map.streets[data.streets[Number(sel)]]?.lines.forEach(stroke);
      }
    }
  });

  const atPlace = (c: CallRow, key: string) => (key.includes("|") ? c[5] >= 0 && cornerKey(c[4], c[5]) === key : c[4] === Number(key));
  const selected = useMemo(() => (sel ? calls.filter((c) => atPlace(c, sel)) : calls), [sel, calls]); // eslint-disable-line react-hooks/exhaustive-deps

  const picked: Pick | null = useMemo(() => {
    if (!sel) return null;
    const at = sel.includes("|");
    const here = calls.filter((c) => !NOT_MAPPED.has(data.categories[c[2]]) && atPlace(c, sel));
    const byType = new Map<string, number>();
    for (const c of here) byType.set(data.categories[c[2]], (byType.get(data.categories[c[2]]) ?? 0) + 1);
    return { title: at ? cornerName(sel) : streetName(Number(sel)), note: at ? "At this corner" : "Anywhere on this street",
      total: here.length, byType: [...byType].sort((a, b) => b[1] - a[1]) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, calls]);

  const clickAt = (x: number, y: number) => {
    let best: [string, number] | null = null;
    for (const key of places.corners.keys()) {
      const [px, py] = project(map.corners[key]);
      const d = Math.hypot(px - x, py - y);
      if (d < 14 && (!best || d < best[1])) best = [key, d];
    }
    if (!best) {
      for (const s of places.streets.keys()) {
        for (const p of sampled.get(s) ?? []) {
          const [px, py] = project(p);
          const d = Math.hypot(px - x, py - y);
          if (d < 12 && (!best || d < best[1])) best = [String(s), d];
        }
      }
    }
    setSel(best?.[0] ?? null);
  };

  const focus = (key: string) => {
    setSel(key);
    const p = key.includes("|") ? map.corners[key] : sampled.get(Number(key))?.[Math.floor((sampled.get(Number(key))?.length ?? 0) / 2)];
    if (p) setView({ zoom: 2.5, cx: (p[0] - bounds.lon) * M_LON, cy: (p[1] - bounds.lat) * M_LAT });
  };
  const zoom = (by: number) => setView((v) => ({ ...v, zoom: Math.min(12, Math.max(1, v.zoom * by)), ...(v.zoom * by <= 1 ? { cx: 0, cy: 0 } : {}) }));

  const btn = "min-h-9 rounded-md border px-3 py-1 text-sm";
  const chip = "min-h-8 rounded-full border px-2.5 py-0.5 text-xs";
  const on = "border-[var(--brand)] bg-[var(--brand)] text-white";
  const off = "border-stone-300 bg-white text-stone-700 hover:bg-stone-50";

  return (
    <div>
      <fieldset className="mb-3 space-y-1.5">
        <legend className="sr-only">Types of call shown on the map</legend>
        <button type="button" aria-pressed={everything} className={`${chip} ${everything ? on : off}`} onClick={() => choose(mappable)}>All types</button>
        {GROUPS.map((g) => {
          const types = mappable.filter((c) => CATEGORY[c].group === g.key);
          const whole = !everything && chosen.length === types.length && types.every((c) => chosen.includes(c));
          return (
            <div key={g.key} className="flex flex-wrap items-center gap-1.5">
              <button type="button" aria-pressed={whole} title={`Show only ${g.label.toLowerCase()}`} onClick={() => choose(types)}
                className={`flex w-full items-center gap-1.5 text-left text-xs font-semibold text-stone-700 hover:underline sm:w-52 ${whole ? "underline" : ""}`}>
                <span aria-hidden className="size-2.5 rounded-sm" style={{ background: g.color }} />{g.label}
              </button>
              {types.map((c) => {
                const active = !everything && chosen.includes(c);
                return (
                  <button key={c} type="button" aria-pressed={active} className={`${chip} ${active ? on : off}`} onClick={() => toggle(c)}>
                    {CATEGORY[c].label} <span className={active ? "text-white/80" : "text-stone-500"}>{num(counts.get(c) ?? 0)}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </fieldset>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Map style" className="flex gap-1">
          <button type="button" aria-pressed={mode === "heat"} className={`${btn} ${mode === "heat" ? on : off}`} onClick={() => setMode("heat")}>Hot spots</button>
          <button type="button" aria-pressed={mode === "streets"} className={`${btn} ${mode === "streets" ? on : off}`} onClick={() => setMode("streets")}>Busiest streets</button>
        </div>
        {mode === "heat" && (
          <label className="flex items-center gap-1.5 text-sm text-stone-700">
            <input type="checkbox" checked={spread} onChange={(e) => setSpread(e.target.checked)} />
            Include calls known only by street
          </label>
        )}
        <div className="ml-auto flex gap-1">
          <button type="button" aria-label="Zoom in" className={`${btn} ${off}`} onClick={() => zoom(1.6)}>+</button>
          <button type="button" aria-label="Zoom out" className={`${btn} ${off}`} onClick={() => zoom(1 / 1.6)}>−</button>
          <button type="button" className={`${btn} ${off}`} onClick={() => { setView({ zoom: 1, cx: 0, cy: 0 }); setSel(null); }}>Whole town</button>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div ref={box} className="min-w-0 overflow-hidden rounded-lg border border-stone-200 bg-white">
          <canvas ref={canvas} style={{ width, height, touchAction: "none", cursor: "grab" }} role="img"
            aria-label={`Map of Southborough shading where ${num(places.mapped)} calls happened. The busiest places are listed beside it.`}
            onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              const dx = e.clientX - d.x, dy = e.clientY - d.y;
              if (!d.moved && Math.hypot(dx, dy) < 4) return;
              drag.current = { x: e.clientX, y: e.clientY, moved: true };
              setView((v) => ({ ...v, cx: v.cx - dx / scale, cy: v.cy + dy / scale }));
            }}
            onPointerUp={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              if (drag.current && !drag.current.moved) clickAt(e.clientX - r.left, e.clientY - r.top);
              drag.current = null;
            }} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-stone-200 px-3 py-2 text-xs text-stone-600">
            <span className="flex items-center gap-1.5">Fewer
              <span aria-hidden className="h-2.5 w-28 rounded" style={{ background: `linear-gradient(90deg, ${(mode === "heat" ? HEAT : RAMP).join(",")})` }} />
              More calls</span>
            <span>Drag to move; tap a spot for its calls.</span>
            <span className="ml-auto">{map.source}</span>
          </div>
        </div>
        <div className="space-y-4 text-sm">
          {picked && (
            <div className="rounded-lg border-2 border-[var(--brand)] bg-white p-3" aria-live="polite">
              <p className="font-semibold text-stone-900">{picked.title}</p>
              <p className="text-xs text-stone-500">{picked.note} · {num(picked.total)} calls</p>
              <ul className="mt-2 space-y-0.5">
                {picked.byType.slice(0, 8).map(([t, n]) => (
                  <li key={t} className="flex justify-between gap-3"><span>{CATEGORY[t]?.label ?? t}</span><span className="tabular-nums">{num(n)}</span></li>
                ))}
              </ul>
              <a href="#calls" className="mt-2 inline-block text-[var(--brand)] underline">See these calls in the table ↓</a>
            </div>
          )}
          {[{ title: "Busiest corners", items: topCorners.map(([k, n]) => [k, cornerName(k), n] as const) },
            { title: "Busiest streets", items: topStreets.map(([s, n]) => [String(s), streetName(s), n] as const) }].map((list) => (
            <div key={list.title}>
              <p className="mb-1 font-semibold text-stone-900">{list.title}</p>
              <ol>
                {list.items.map(([key, name, n]) => (
                  <li key={key}>
                    <button type="button" onClick={() => focus(key)} aria-pressed={sel === key}
                      className="flex w-full justify-between gap-3 rounded px-1 py-0.5 text-left hover:bg-stone-100 aria-pressed:bg-stone-100">
                      <span>{name}</span><span className="tabular-nums text-stone-600">{num(n)}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs text-stone-500">
        The public log gives a corner or a street name, never an exact spot. Of {num(places.mapped)} mapped calls here,
        {" "}{num(places.exact)} are at a corner; the rest are spread evenly along their street, so a long road such as
        Turnpike Road (Route 9) shows as a band. {num(places.unplaced)} have no street the map knows.
        Well-being and missing-person calls are left off the map.
      </p>
      <PoliceEvents key={sel ?? "all"} data={data} map={map} calls={selected} place={picked?.title ?? null} onClear={() => setSel(null)} />
    </div>
  );
}
