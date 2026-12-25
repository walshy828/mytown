import "server-only";
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { type Asset, type AssetMapData, type Department, type Link, MAP_GROUPS, type MapGroup, type MapPlace, type StreetPoint, type TownBase } from "@/lib/assets-shared";

/**
 * Town-owned assets, built by `python -m towndigest.assets` from towns/<slug>/assets.yaml into
 * web/content/assets/assets.json (design: docs/assets-design.md). Gaps are computed by the builder: an expected kind
 * with nothing listed is an "empty" gap, a kind with a hand-written gap note beside listed rows is "partial".
 */
export type AssetsData = {
  town: string; as_of: string;
  ledger: { cite: Link; note: string; lines: { label: string; amount: number }[] } | null;
  departments: Department[];
  totals: { assets: number; gaps: number; details_needed: number };
};
/** A parcel the assessor lists under the town (parcels.json, `python -m towndigest.assets --map`). */
export type Parcel = { id: string; address: string; acres: number; fy: number | null; rings: [number, number][][] };

const read = <T,>(...file: string[]): T | null => {
  try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), "content", ...file), "utf8")) as T; } catch { return null; }
};

export const getAssets = cache((): AssetsData | null => read<AssetsData>("assets", "assets.json"));
const getParcels = cache(() => read<{ source: string; fetched: string; parcels: Parcel[] }>("assets", "parcels.json"));

/** One parcel by its assessor number, for a page about a single place. */
export const getParcel = (id: string): Parcel | null => getParcels()?.parcels.find((p) => p.id === id) ?? null;

/** Town-owned parcels no listed asset claims, biggest first: land the town holds that nothing here explains. */
export const getUnexplained = cache((): Parcel[] => {
  const claimed = new Set((getAssets()?.departments ?? []).flatMap((d) => d.assets.flatMap((a) => a.parcels ?? [])));
  return (getParcels()?.parcels ?? []).filter((p) => !claimed.has(p.id));
});

type Pt = [number, number];
type Streets = { source: string; boundary: Pt[][]; streets: Record<string, { name: string; lines: Pt[][] }> };
const WIDTH = 1000, M_LAT = 111_000, M_LON = 82_000;
/** Drawn heavier and named, so a reader can find their way. */
const MAIN_ROADS = ["Turnpike Road", "Cordaville Road", "Main Street", "Marlboro Road", "Southville Road", "Parkerville Road", "Massachusetts Turnpike"];
const NAMED = ["Turnpike Road", "Cordaville Road", "Main Street", "Southville Road", "Parkerville Road", "Massachusetts Turnpike"];

const groupOf = (assets: Asset[]): MapGroup => {
  const s = assets.find((a) => a.section)?.section;
  return !s ? (assets.some((a) => a.kind === "building") ? "building" : "open") : s === "parks" || s === "trails" ? "fields" : s;
};

const getGeo = cache(() => read<Streets>("police", "streets.json"));

/** Longitude and latitude to map units: the town fills WIDTH, north up. */
function projection(geo: Streets) {
  const edge = geo.boundary.flat();
  const lons = edge.map((p) => p[0]), lats = edge.map((p) => p[1]);
  const west = Math.min(...lons), north = Math.max(...lats);
  const k = WIDTH / ((Math.max(...lons) - west) * M_LON);
  const h = Math.ceil((north - Math.min(...lats)) * M_LAT * k);
  return { h, perMile: 1609.34 * k, xy: ([lon, lat]: Pt): Pt => [(lon - west) * M_LON * k, (north - lat) * M_LAT * k] };
}

/** Every street by name with its middle point, to measure from, and how many map units make a mile. */
export const getStreetPoints = cache((): { perMile: number; streets: StreetPoint[] } | null => {
  const geo = getGeo();
  if (!geo) return null;
  const { xy, perMile } = projection(geo);
  const streets = Object.entries(geo.streets).filter(([, s]) => s.name && !/trail|turnpike$|interstate|ramp|route \d/i.test(s.name)).map(([id, s]) => {
    const pts = s.lines.flat().map(xy), cx = pts.reduce((t, p) => t + p[0], 0) / pts.length, cy = pts.reduce((t, p) => t + p[1], 0) / pts.length;
    // The point on the street nearest its center, so a street that bends is still measured from itself.
    const mid = pts.reduce((a, b) => (Math.hypot(b[0] - cx, b[1] - cy) < Math.hypot(a[0] - cx, a[1] - cy) ? b : a));
    return { key: id.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name: s.name, x: Math.round(mid[0]), y: Math.round(mid[1]) };
  });
  return { perMile, streets: streets.sort((a, b) => a.name.localeCompare(b.name)) };
});

/** The town outline and its streets as SVG paths, projected once on the server, with what a page needs to draw its own shapes on them. */
export const getTownBase = cache(() => {
  const geo = getGeo();
  if (!geo) return null;
  const { xy, h } = projection(geo);
  /** Points closer than `gap` units are dropped: they'd be under a pixel apart. */
  const line = (pts: Pt[], gap: number, digits = 0) => {
    const out: Pt[] = [];
    for (const p of pts.map(xy)) {
      const last = out.at(-1);
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= gap) out.push(p);
    }
    return out.length > 1 ? `M${out.map((p) => p.map((v) => v.toFixed(digits)).join(",")).join(" ")}` : "";
  };
  const all = Object.values(geo.streets).filter((s) => !/trail/i.test(s.name));
  const roads = all.filter((s) => MAIN_ROADS.includes(s.name)).map((s) => {
    const pts = s.lines.flat().map(xy).filter(([x, y]) => x > 60 && x < WIDTH - 60 && y > 30 && y < h - 30).sort((a, b) => a[0] - b[0]);
    const mid = pts[Math.floor(pts.length / 2)] ?? [0, 0];
    return { name: NAMED.includes(s.name) ? s.name : "", d: s.lines.map((l) => line(l, 3)).join(""), x: Math.round(mid[0]), y: Math.round(mid[1]) };
  });
  const base: TownBase = {
    w: WIDTH, h, boundary: geo.boundary.map((l) => line(l, 2)).join(""), roads,
    streets: all.filter((s) => !MAIN_ROADS.includes(s.name)).flatMap((s) => s.lines.map((l) => line(l, 5))).join(""),
  };
  return { base, xy, line, source: geo.source };
});

/** Every town parcel on the town's streets. */
export const getAssetMap = cache((): AssetMapData | null => {
  const file = getParcels(), town = getTownBase(), data = getAssets();
  if (!file || !town || !data) return null;
  const { xy, line } = town;

  const shape = (parcels: Parcel[]) => {
    const pts = parcels.flatMap((p) => p.rings.flat()).map(xy);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    // The dot sits on the biggest parcel, so a place in several pieces is marked on one of them.
    const big = [...parcels].sort((a, b) => b.acres - a.acres)[0].rings[0].map(xy);
    const mean = (i: 0 | 1) => big.reduce((t, p) => t + p[i], 0) / big.length;
    return {
      d: parcels.flatMap((p) => p.rings.map((r) => line(r, 0.8, 1) + "Z")).join(""), x: Math.round(mean(0)), y: Math.round(mean(1)),
      small: Math.max(...xs) - Math.min(...xs) < 16 && Math.max(...ys) - Math.min(...ys) < 16,
    };
  };
  const byId = new Map(file.parcels.map((p) => [p.id, p]));
  // One shape per parcel (or set of parcels), with everything that stands on it.
  const sites = new Map<string, Asset[]>();
  for (const a of data.departments.flatMap((d) => d.assets)) if (a.parcels?.length) sites.set(a.parcels.join(" "), [...(sites.get(a.parcels.join(" ")) ?? []), a]);
  const places: MapPlace[] = [...sites].flatMap(([key, assets]) => {
    const found = assets[0].parcels!.map((id) => byId.get(id)).filter((p): p is Parcel => !!p);
    if (!found.length) return [];
    const total = found.reduce((t, p) => t + p.acres, 0);
    return [{ key, group: groupOf(assets), title: assets[0].name, acres: Math.round(total * 100) / 100, ...shape(found),
      assets: assets.map((a) => ({ id: a.id, name: a.name, what: a.what ?? null })) }];
  });
  const unknown = getUnexplained().map((p): MapPlace => ({ key: p.id, group: "unknown", title: p.address, acres: p.acres, ...shape([p]), assets: [] }));
  const order = Object.keys(MAP_GROUPS);
  return {
    ...town.base, places: [...places, ...unknown].sort((a, b) => (b.acres ?? 0) - (a.acres ?? 0) || order.indexOf(a.group) - order.indexOf(b.group)),
    source: `Parcel outlines: ${file.source}, fetched ${file.fetched}. Streets ${town.source}.`,
  };
});

/** The same map with only land on it: parks, fields, school grounds, conservation and open land. */
export const getParkMap = cache((): AssetMapData | null => {
  const map = getAssetMap(), land = new Set((getAssets()?.departments ?? []).flatMap((d) => d.assets.filter((a) => a.section).map((a) => a.id)));
  return map && { ...map, places: map.places.flatMap((p) => { const assets = p.assets.filter((a) => land.has(a.id)); return assets.length ? [{ ...p, title: assets[0].name, assets }] : []; }) };
});
