"use client";

import { useState } from "react";
import { acres, type AssetMapData, MAP_GROUPS, type MapGroup, type MapPlace } from "@/lib/assets-shared";

/**
 * Where the town's property is: every parcel the assessor lists under the town, colored by what it is for. Pick a shape
 * for its name and a link to its row in the list; the key beside it shows one group at a time. The list below holds the
 * same places in words, so the drawing itself is one image to a screen reader.
 */
export function AssetMap({ map, lit, from, hint = "Pick a place on the map to see what it is, or a color to see only that kind." }: {
  map: AssetMapData; /** Only these assets stand out (a filter elsewhere on the page). */ lit?: Set<string> | null;
  /** Where the reader is measuring from. */ from?: { name: string; x: number; y: number } | null; hint?: string;
}) {
  const [only, setOnly] = useState<MapGroup | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const place = map.places.find((p) => p.key === picked);
  const groups = (Object.keys(MAP_GROUPS) as MapGroup[]).map((g) => ({ g, n: map.places.filter((p) => p.group === g).length })).filter((x) => x.n);
  const dim = (p: MapPlace) => ((only && only !== p.group) || (lit && !p.assets.some((a) => lit.has(a.id))) ? 0.12 : 1);
  return (
    <div className="grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_11.5rem] md:p-4">
      <svg viewBox={`-8 -8 ${map.w + 16} ${map.h + 16}`} role="img" aria-label={`Map of Southborough with ${map.places.length} places the town owns`}
        className="mx-auto block max-h-[28rem] w-full select-none" onClick={() => setPicked(null)}>
        <path d={map.streets} fill="none" stroke="#e7e5e4" strokeWidth={2} />
        {map.roads.map((r, i) => <path key={i} d={r.d} fill="none" stroke="#c4bfb9" strokeWidth={r.name === "Massachusetts Turnpike" ? 6 : 4} strokeLinejoin="round" />)}
        <path d={map.boundary} fill="none" stroke="#78716c" strokeWidth={2.5} strokeDasharray="10 7" />
        {map.places.map((p) => {
          const s = MAP_GROUPS[p.group], on = p.key === picked, unknown = p.group === "unknown";
          return (
            <g key={p.key} opacity={dim(p)} className="cursor-pointer" onClick={(e) => { e.stopPropagation(); setPicked(on ? null : p.key); if (only && only !== p.group) setOnly(null); }}>
              <title>{p.title}</title>
              <path d={p.d} fill={s.fill} fillOpacity={on ? 1 : 0.85} stroke={on ? "#b4442c" : s.stroke} strokeWidth={on ? 6 : 2} strokeDasharray={unknown && !on ? "5 3" : undefined} />
              {(p.small || p.group === "building") && <circle cx={p.x} cy={p.y} r={on ? 13 : 9} fill={s.fill} stroke={on ? "#b4442c" : unknown ? s.stroke : "#ffffff"} strokeWidth={on ? 5 : 2.5} strokeDasharray={unknown && !on ? "4 3" : undefined} />}
              {/* A bigger target than the shape for a fingertip. */}
              {p.small && <circle cx={p.x} cy={p.y} r={22} fill="transparent" />}
            </g>
          );
        })}
        {from && (
          <g className="pointer-events-none">
            <circle cx={from.x} cy={from.y} r={15} fill="#b4442c" stroke="#ffffff" strokeWidth={5} />
            <text x={from.x} y={from.y - 24} textAnchor="middle" fontSize={26} fontWeight={600} fill="#7c2d1c" stroke="#ffffff" strokeWidth={6} paintOrder="stroke">{from.name}</text>
          </g>
        )}
        {map.roads.filter((r) => r.name).map((r) => (
          <text key={r.name} x={r.x} y={r.y - 8} textAnchor="middle" fontSize={21} fill="#57534e" stroke="#ffffff" strokeWidth={5} paintOrder="stroke" className="pointer-events-none max-sm:hidden">
            {r.name === "Massachusetts Turnpike" ? "Mass Pike" : r.name.replace("Road", "Rd").replace("Street", "St")}
          </text>
        ))}
      </svg>
      <div className="flex min-w-0 flex-col gap-2">
        <div role="group" aria-label="Show on the map" className="flex flex-wrap gap-1 sm:flex-col">
          {groups.map(({ g, n }) => {
            const s = MAP_GROUPS[g], on = only === g;
            return (
              <button key={g} type="button" aria-pressed={on} onClick={() => { setOnly(on ? null : g); setPicked(null); }}
                className={`flex min-h-8 items-center gap-2 rounded-md border px-2 py-1 text-left text-xs leading-tight ${on ? "border-[var(--brand)] bg-[var(--brand)]/5 font-medium text-stone-900" : "border-transparent text-stone-700 hover:bg-stone-100"}`}>
                <span aria-hidden className={`h-3 w-3 shrink-0 ${g === "building" ? "rounded-full" : "rounded-[3px]"} ${g === "unknown" ? "border border-dashed" : ""}`} style={{ background: s.fill, borderColor: s.stroke }} />
                <span className="min-w-0 flex-1">{s.label}</span><span className="tabular-nums text-stone-500">{n}</span>
              </button>
            );
          })}
        </div>
        <div aria-live="polite" className="rounded-lg bg-stone-50 px-3 py-2 text-sm sm:mt-auto">
          {!place ? <p className="text-xs leading-snug text-stone-600">{hint}</p> : place.assets.length ? (
            <ul className="space-y-1.5">
              {place.assets.map((a) => (
                <li key={a.id}><a href={`#${a.id}`} className="font-medium text-[var(--brand)] hover:underline">{a.name}</a>
                  {a.what && <span className="line-clamp-2 text-xs text-stone-600">{a.what}</span>}</li>
              ))}
              {place.acres && <li className="text-xs text-stone-500">{acres(place.acres)} on the assessor&apos;s record</li>}
            </ul>
          ) : (
            <p><span className="font-medium text-stone-900">{place.title}</span>
              <span className="block text-xs text-stone-600">{place.acres ? `${acres(place.acres)}. ` : ""}The town owns it; <a href="#parcels" className="text-[var(--brand)] hover:underline">what it is for isn&apos;t on record here</a>.</span></p>
          )}
        </div>
      </div>
    </div>
  );
}
