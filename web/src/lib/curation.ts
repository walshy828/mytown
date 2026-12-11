import "server-only";
import { q, TOWN } from "@/lib/db";

/**
 * Editor curation of topic pages (docs/admin-curation-design.md). Rules live in worker/towndigest/curation.py; the
 * figure key and the timeline matcher below are its twins and must stay in step with it.
 */
export type Curation = {
  id: number; target_kind: "key_number" | "timeline" | "mention"; target_key: string; action: "remove" | "hide";
  label: string | null; payload: { entry?: string; value?: number; unit?: string }; reason: string | null;
  author: string; created_at: string;
};

export async function getCurations(topicId: string): Promise<Curation[]> {
  return q<Curation>(
    `SELECT id::int, target_kind, target_key, action, label, payload, reason, author,
            to_char(created_at,'YYYY-MM-DD') AS created_at
       FROM curations WHERE town_slug=$1 AND topic_id=$2 AND revoked_at IS NULL ORDER BY created_at DESC`, [TOWN, topicId]);
}

/** 4200000 -> "4200000", 12.5 -> "12.5" (curation.figure). */
export function figure(v: number): string {
  const r = Math.round(v * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, "");
}

export const figureKey = (unit: string, v: number) => `${unit}:${figure(v)}`;
export const eventKey = (date: string, meetingId: number | null | undefined) => `${date}:${meetingId ?? "-"}`;

const STOP = new Set(("the and for with that this from was were are has have had its into onto over under about after " +
  "before their there then than will would could should been being also not but per via").split(" "));
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 3 && !STOP.has(w)));

export function similar(a: string, b: string): number {
  const wa = words(a), wb = words(b);
  if (!wa.size || !wb.size) return 0;
  let n = 0;
  for (const w of wa) if (wb.has(w)) n++;
  return n / (wa.size + wb.size - n);
}

const SIMILAR = 0.4;

/** Lookups for one topic page: which items are off the page, and the decision for each (for Undo). */
export function curationIndex(cs: Curation[]) {
  const figures = new Map<string, Curation>(), mentions = new Map<string, Curation>();
  const events: Curation[] = [];
  for (const c of cs) {
    if (c.target_kind === "key_number") figures.set(c.target_key, c);
    else if (c.target_kind === "mention") mentions.set(c.target_key, c);
    else events.push(c);
  }
  return {
    figure: (unit: string, v: number) => figures.get(figureKey(unit, v)) ?? null,
    mention: (ref: string | undefined) => (ref ? mentions.get(ref) ?? null : null),
    event: (date: string, meetingId: number | null | undefined, entry: string) => {
      const k = eventKey(date, meetingId);
      return events.find((c) => c.target_key === k && (!c.payload.entry || similar(entry, c.payload.entry) >= SIMILAR)) ?? null;
    },
  };
}
