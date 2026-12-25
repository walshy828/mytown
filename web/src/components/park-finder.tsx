"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { FactGroups } from "@/components/asset-list";
import { AssetMap } from "@/components/asset-map";
import { More } from "@/components/more";
import { Icon, StatusPill } from "@/components/visual";
import { acres, type Asset, type AssetMapData, LAND_SECTIONS, type LandSection, type Offer, OFFERS, OWNER_LABEL, type StreetPoint } from "@/lib/assets-shared";

export type Place = Asset & { section: LandSection };
/** The order a visitor cares about, which is not the order of size. */
const GROUPS: LandSection[] = ["parks", "fields", "school", "trails", "conservation", "open"];
const FIRST = 5, NEAREST = 10;

/** The pick lives in the address (?do=playground&near=main-st), so the map, the buttons and the list all follow it. */
function useFind() {
  const sp = useSearchParams(), want = sp.get("do") ?? "";
  const set = (next: { do?: string; near?: string }) => {
    const u = new URL(window.location.href);
    for (const [k, v] of Object.entries(next)) if (v) u.searchParams.set(k, v); else u.searchParams.delete(k);
    u.hash = "";
    window.history.replaceState(null, "", u);
  };
  return { want: want in OFFERS ? (want as Offer) : null, near: sp.get("near"), set };
}
export const offers = (p: Place, o: Offer) => !!p.offers?.includes(o) && p.access !== "closed";

function Near({ streets, id }: { streets: StreetPoint[]; id: string }) {
  const { near, set } = useFind();
  return (
    <label htmlFor={id} className="inline-flex items-center gap-1.5 text-sm text-stone-700"><Icon name="MapPin" size={14} className="text-[var(--brand)]" /><span className="whitespace-nowrap">Near</span>
      <select id={id} value={near ?? ""} onChange={(e) => set({ near: e.target.value })} className="min-h-9 w-44 min-w-0 rounded-md border border-stone-300 bg-white px-2 text-sm">
        <option value="">Pick a street</option>
        {streets.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
      </select>
    </label>
  );
}

export function ParkMap({ map, places, streets }: { map: AssetMapData; places: Place[]; streets: StreetPoint[] }) {
  const { want, near } = useFind(), from = streets.find((s) => s.key === near);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-stone-100 px-4 py-1.5">
        <h2 id="where" className="flex items-center gap-2 font-display text-lg font-semibold text-[var(--brand-ink)]"><Icon name="Map" size={18} className="text-[var(--brand)]" />Where they are</h2>
        <Near streets={streets} id="near-map" />
      </div>
      <AssetMap map={map} from={from} lit={want && new Set(places.filter((p) => offers(p, want)).map((p) => p.id))} hint="Pick a place to see what is there, or a color to see only that kind." />
    </>
  );
}

/** What do you want to do? Each button lights the places on the map and filters the list. */
export function ParkPicks({ places, list = false }: { places: Place[]; /** Already beside the list: no link down to it. */ list?: boolean }) {
  const { want, set } = useFind(), n = want ? places.filter((p) => offers(p, want)).length : 0;
  return (
    <div>
      <div role="group" aria-label="What do you want to do?" className="flex flex-wrap gap-1.5">
        {(Object.keys(OFFERS) as Offer[]).map((o) => {
          const count = places.filter((p) => offers(p, o)).length, on = want === o;
          return count > 0 && (
            <button key={o} type="button" aria-pressed={on} onClick={() => set({ do: on ? "" : o })}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2 text-[13px] ${on ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`}>
              <Icon name={OFFERS[o].icon} size={14} />{OFFERS[o].label}<span className={`text-xs tabular-nums ${on ? "text-white/80" : "text-stone-500"}`}>{count}</span>
            </button>
          );
        })}
      </div>
      {!list && <p aria-live="polite" className="mt-2 text-sm">{want
        ? <a href="#places" className="font-medium text-[var(--brand)] hover:underline">See the {n === 1 ? "one place" : `${n} places`} in the list ↓</a>
        : <span className="text-stone-600">Pick one to light it up on the map.</span>}</p>}
    </div>
  );
}

function PlaceRow({ p, miles, research }: { p: Place; miles?: number | null; research: boolean }) {
  const external = /^https?:/.test(p.cite.href);
  return (
    <details id={p.id} className="group/line scroll-mt-32 border-t border-stone-100 first:border-0">
      <summary className="flex cursor-pointer list-none items-start gap-2 px-3 py-2 hover:bg-stone-50 [&::-webkit-details-marker]:hidden">
        <Icon name="ChevronRight" size={16} className="mt-0.5 text-[var(--brand)] transition-transform group-open/line:rotate-90" />
        <span className="min-w-0 flex-1 text-sm">
          <span className="font-medium text-[var(--brand)]">{p.name}</span>
          {p.owner && <span className="ml-1.5 whitespace-nowrap rounded border border-stone-300 px-1 text-[11px] text-stone-600">{OWNER_LABEL[p.owner]}</span>}
          {p.access === "closed" && <span className="ml-1.5 whitespace-nowrap rounded border border-stone-300 px-1 text-[11px] text-stone-600">No public access</span>}
          <span className="block text-stone-600">{p.what}</span>
          {!!p.offers?.length && p.access !== "closed" && (
            <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-stone-600">
              {p.offers.map((o) => <span key={o} className="inline-flex items-center gap-1"><Icon name={OFFERS[o].icon} size={12} className="text-[var(--brand)]" />{OFFERS[o].label}</span>)}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right text-sm tabular-nums text-stone-700">
          {miles !== undefined && <span className="block font-medium">{miles === null ? <span className="font-normal text-stone-500">not on the map</span> : `${miles < 0.1 ? "under 0.1" : miles.toFixed(1)} mi`}</span>}
          {p.acres ? <span className={miles === undefined ? "" : "text-xs text-stone-500"}>{acres(p.acres)}</span> : p.missing.includes("acres") && <StatusPill kind="open">Size needed</StatusPill>}
        </span>
      </summary>
      <div className="bg-stone-50/70 px-4 pb-4 pt-2 sm:pl-9">
        <p className="mb-2 text-sm text-stone-700">{[p.address, p.notes].filter(Boolean).join(". ") || (p.facts?.length ? "" : "Nothing more is on record here.")}</p>
        {!!p.facts?.length && <FactGroups facts={p.facts} research={research} />}
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm empty:hidden">
          {p.page && <Link href={p.page.href} className="font-medium text-[var(--brand)] hover:underline">{p.page.label} →</Link>}
          {research && <span className="text-xs text-stone-500">Source: {external ? <a href={p.cite.href} rel="noreferrer" className="text-[var(--brand)] hover:underline">{p.cite.label}</a> : <Link href={p.cite.href} className="text-[var(--brand)] hover:underline">{p.cite.label}</Link>}</span>}
        </p>
      </div>
    </details>
  );
}

const Box = ({ children }: { children: React.ReactNode }) => <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">{children}</div>;

/** The places by use, or nearest first once a street is picked. A link to #<place id> opens its row, clearing a pick that hides it. */
export function ParkList({ places, map, streets, perMile, research }: { places: Place[]; map: AssetMapData; streets: StreetPoint[]; perMile: number; research: boolean }) {
  const { want, near, set } = useFind(), from = streets.find((s) => s.key === near);
  const at = new Map(map.places.flatMap((m) => m.assets.map((a) => [a.id, m] as const)));
  const milesTo = (p: Place) => { const m = at.get(p.id); return from && m ? Math.hypot(m.x - from.x, m.y - from.y) / perMile : null; };
  const shown = places.filter((p) => !want || offers(p, want));

  useEffect(() => {
    const go = (id: string) => {
      if (!places.some((p) => p.id === id) || document.getElementById(id)) return;
      set({ do: "", near: "" });
      setTimeout(() => {
        window.history.replaceState(null, "", `#${id}`);
        const el = document.getElementById(id);
        for (let d = el?.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
        el?.scrollIntoView({ block: "start" });
      }, 200);
    };
    const hash = () => go(decodeURIComponent(window.location.hash.slice(1)));
    hash();
    window.addEventListener("hashchange", hash);
    return () => window.removeEventListener("hashchange", hash);
  });

  // Land with no stated use, or closed, is not somewhere to send a neighbor.
  const nearest = from && shown.filter((p) => p.section !== "open" && p.access !== "closed").map((p) => ({ p, miles: milesTo(p) }))
    .sort((a, b) => (a.miles ?? 99) - (b.miles ?? 99) || a.p.name.localeCompare(b.p.name));
  const row = (p: Place, miles?: number | null) => <PlaceRow key={p.id} p={p} miles={miles} research={research} />;
  const groups = GROUPS.map((s) => ({ s, items: shown.filter((p) => p.section === s) })).filter((g) => g.items.length);
  return (
    <div>
      <ParkPicks places={places} list />
      <div className="mb-3 mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Near streets={streets} id="near-list" />
        {(want || from) && <button type="button" onClick={() => set({ do: "", near: "" })} className="text-sm font-medium text-[var(--brand)] hover:underline">Clear</button>}
      </div>
      {nearest ? (
        <>
          <p className="mb-2 text-sm text-stone-600">{nearest.length === 1 ? "1 place" : `${nearest.length} places`}, nearest first. Miles are in a straight line from the middle of {from.name}, so the drive or walk is longer.</p>
          <Box>{nearest.slice(0, NEAREST).map((x) => row(x.p, x.miles))}</Box>
          <More count={nearest.length - NEAREST} noun="places"><Box>{nearest.slice(NEAREST).map((x) => row(x.p, x.miles))}</Box></More>
        </>
      ) : (
        <div className="space-y-6">
          {groups.map(({ s, items }) => {
            const first = want || research ? items.length : FIRST;
            return (
              <section key={s} id={`use-${s}`} className="scroll-mt-32">
                <h3 className="mb-2 flex items-baseline justify-between gap-3 font-semibold text-stone-900">{LAND_SECTIONS[s].title}<span className="text-sm font-normal text-stone-500">{items.length === 1 ? "1 place" : `${items.length} places`}</span></h3>
                <Box>{items.slice(0, first).map((p) => row(p))}</Box>
                <More count={items.length - first} noun="places"><Box>{items.slice(first).map((p) => row(p))}</Box></More>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
