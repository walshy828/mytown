import { cache } from "react";
import { q, TOWN } from "@/lib/db";

/**
 * "Under the radar" (table radar_picks, worker/towndigest/radar.py): this week's 1-3 cards with high stakes and little
 * attention, at most one per kind. Picked nightly by the `radar` enrichment step; editors pin or hide with
 * `towndigest radar --pin/--hide REF`. Design: docs/blind-spots-design.md (On the home page).
 */
export type RadarKind = "development" | "topic" | "capital" | "gap";
export type RadarCite = { item?: number; meeting?: number; doc?: number; page?: number; q?: string; url?: string };
export type RadarCard = {
  ref: string; kind: RadarKind; title: string; href: string; stakes: number; stakes_reasons: string[];
  attention: number; attention_line: string; radar: number; why: string; cites: RadarCite[];
  gap: { what: string; href: string } | null; ask?: string | null; who_label?: string | null;
};

export const RADAR_KIND: Record<RadarKind, { label: string; icon: "Building2" | "Map" | "Banknote" | "CircleHelp" }> = {
  development: { label: "Development", icon: "Building2" },
  topic: { label: "Plan or policy", icon: "Map" },
  capital: { label: "Capital, put off", icon: "Banknote" },
  gap: { label: "Unanswered", icon: "CircleHelp" },
};

export function radarCiteHref(c: RadarCite): string {
  if (c.url) return c.url;
  if (c.doc) return `/documents/${c.doc}${c.page ? `?page=${c.page}` : ""}${c.q ? `${c.page ? "&" : "?"}q=${encodeURIComponent(c.q.slice(0, 80))}` : ""}`;
  return `/meetings/${c.meeting}${c.item != null ? `?item=${c.item}` : ""}`;
}

/** The latest week's picks (this week's once the nightly run has made them). */
export const getRadar = cache(async (): Promise<{ week: string; items: RadarCard[]; candidates: RadarCard[] } | null> => {
  const [r] = await q<{ week: string; items: RadarCard[]; candidates: RadarCard[] }>(
    `SELECT week_start::text AS week, items, candidates FROM radar_picks WHERE town_slug=$1 ORDER BY week_start DESC LIMIT 1`, [TOWN]);
  return r ?? null;
});

export type RadarOverride = { ref: string; action: "pin" | "hide"; reason: string | null; author: string; created_at: string };

/** Live editor pins and hides (radar_overrides), newest first. */
export async function getRadarOverrides(): Promise<RadarOverride[]> {
  return q<RadarOverride>(
    `SELECT ref, action, reason, author, created_at::text FROM radar_overrides
      WHERE town_slug=$1 AND revoked_at IS NULL ORDER BY created_at DESC`, [TOWN]);
}
