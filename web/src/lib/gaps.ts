import { cache } from "react";
import { q, TOWN } from "@/lib/db";

/**
 * Questions the record doesn't answer yet (table `gaps`, worker/towndigest/gaps.py): what the record says (cited),
 * what it doesn't, who could answer and a neutral question to ask them. Design: docs/blind-spots-design.md.
 */
export type GapCite = { doc?: number; page?: number; meeting?: number; url?: string; label?: string };
export type Gap = {
  gap_key: string; what: string; missing: string | null; known: { text: string; cite: GapCite }[];
  who: string | null; who_label: string | null; ask: string | null; topic_id: string | null; page: string | null;
  status: "open" | "answered" | "dropped"; answer: { text: string; cite: GapCite } | null; decided_at: string | null;
};

export function gapCiteHref(c: GapCite): string {
  if (c.url) return c.url;
  if (c.doc) return `/documents/${c.doc}${c.page ? `?page=${c.page}` : ""}`;
  return `/meetings/${c.meeting}`;
}

export function gapCiteLabel(c: GapCite): string {
  if (c.url) return c.label ?? "Source";
  if (c.doc) return `Document ${c.doc}${c.page ? `, p. ${c.page}` : ""}`;
  return `Meeting ${c.meeting}`;
}

/** Open gaps (and those answered in the last 90 days, so a reader sees what was answered) for one topic, board or page. */
export const getGaps = cache(async (by: { topicId?: string; who?: string; page?: string }): Promise<Gap[]> => {
  const [col, val] = by.topicId ? ["topic_id", by.topicId] : by.who ? ["who", by.who] : ["page", by.page];
  if (!val) return [];
  return q<Gap>(
    `SELECT gap_key, what, missing, known, who, who_label, ask, topic_id, page, status, answer, decided_at::text
       FROM gaps WHERE town_slug=$1 AND ${col}=$2
        AND (status='open' OR (status='answered' AND decided_at > now() - interval '90 days'))
      ORDER BY status='answered', origin='editor' DESC, gap_key`, [TOWN, val]);
});
