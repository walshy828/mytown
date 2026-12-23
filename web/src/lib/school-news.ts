import "server-only";
import { q, TOWN } from "./db";

/**
 * School newsletters (docs/school-updates-design.md): each school's weekly Five (school_fives, picked by rules in
 * worker/towndigest/school_posts.py) and the summarized items of every post (school_post_items).
 */

export type FiveSource =
  | { item_id: number; document_id: number; quote: string; url: string; parentsquare_url: string | null; title: string;
      posted_on: string; school: string; link: string | null }
  | { topic_id: string; title: string };

export type FiveItem = { slot: "do" | "coming" | "decided" | "well" | "working"; kind: string; text: string; date: string; why: string; source: FiveSource };
export type SchoolFive = { school_id: string; week_start: string; items: FiveItem[]; notes: string[]; built_at: string };

/** The latest Five built for a school (this week's, or the last one there is). */
export async function getSchoolFive(schoolId: string): Promise<SchoolFive | null> {
  const rows = await q<SchoolFive>(
    `SELECT school_id, to_char(week_start,'YYYY-MM-DD') AS week_start, items, notes, to_char(built_at,'YYYY-MM-DD') AS built_at
       FROM school_fives WHERE town_slug=$1 AND school_id=$2 ORDER BY week_start DESC LIMIT 1`,
    [TOWN, schoolId],
  ).catch(() => []);
  return rows[0] ?? null;
}

/** Every school's latest Five (for /schools). */
export async function getAllFives(): Promise<Map<string, SchoolFive>> {
  const rows = await q<SchoolFive>(
    `SELECT DISTINCT ON (school_id) school_id, to_char(week_start,'YYYY-MM-DD') AS week_start, items, notes,
            to_char(built_at,'YYYY-MM-DD') AS built_at
       FROM school_fives WHERE town_slug=$1 ORDER BY school_id, week_start DESC`,
    [TOWN],
  ).catch(() => []);
  return new Map(rows.map((r) => [r.school_id, r]));
}

export type PostItem = {
  id: number; document_id: number; idx: number; posted_on: string; kind: string; text: string; quote: string; scope: string;
  action_needed: boolean; due_date: string | null; event_date: string | null; link: string | null; topic_ids: string[];
  school_ids: string[];
};
export type SchoolPost = {
  document_id: number; school: string; title: string; posted_on: string; url: string; parentsquare_url: string | null;
  headline: string | null; pictures: number; items: PostItem[];
};

/** A school's posts (its own and the district letters that mention it), newest first, with their items. */
export async function getSchoolPosts(schoolId: string, days = 75): Promise<SchoolPost[]> {
  const posts = await q<Omit<SchoolPost, "items">>(
    `SELECT d.id AS document_id, d.meta->>'school' AS school, d.title, to_char(d.published_at,'YYYY-MM-DD') AS posted_on, d.url,
            d.meta->>'parentsquare_url' AS parentsquare_url, c.headline, coalesce((d.meta->>'pictures')::int, 0) AS pictures
       FROM documents d LEFT JOIN school_post_cards c ON c.document_id=d.id
      WHERE d.town_slug=$1 AND d.kind='school_post' AND d.published_at >= current_date - $3::int
        AND (d.meta->>'school' = $2 OR (d.meta->>'school' = 'district'
             AND EXISTS (SELECT 1 FROM school_post_items i WHERE i.document_id=d.id AND $2 = ANY(i.school_ids))))
      ORDER BY d.published_at DESC`,
    [TOWN, schoolId, days],
  ).catch(() => []);
  if (!posts.length) return [];
  const items = await q<PostItem>(
    `SELECT id, document_id, idx, to_char(posted_on,'YYYY-MM-DD') AS posted_on, kind, text, quote, scope, action_needed,
            to_char(due_date,'YYYY-MM-DD') AS due_date, to_char(event_date,'YYYY-MM-DD') AS event_date, link, topic_ids, school_ids
       FROM school_post_items WHERE document_id = ANY($1::bigint[]) ORDER BY document_id, idx`,
    [posts.map((p) => p.document_id)],
  ).catch(() => []);
  return posts.map((p) => ({
    ...p,
    // a district letter shows only the items about this school or every school
    items: items.filter((i) => i.document_id === p.document_id && (p.school === schoolId || i.school_ids.includes(schoolId) || i.school_ids.includes("district"))),
  }));
}

/** The summary lines of one post, in the order the post has them (the reader shows the line a passage backs up). */
export async function getPostItems(documentId: number): Promise<PostItem[]> {
  return q<PostItem>(
    `SELECT id, document_id, idx, to_char(posted_on,'YYYY-MM-DD') AS posted_on, kind, text, quote, scope, action_needed,
            to_char(due_date,'YYYY-MM-DD') AS due_date, to_char(event_date,'YYYY-MM-DD') AS event_date, link, topic_ids, school_ids
       FROM school_post_items WHERE document_id = $1 ORDER BY idx`, [documentId],
  ).catch(() => []);
}

/** Where a summary line's quote is marked in our reader. */
export const quoteHref = (documentId: number, quote: string, from?: string) => {
  const u = new URLSearchParams({ q: quote.slice(0, 300) });
  if (from) u.set("from", from);
  return `/documents/${documentId}?${u}#hl`;
};

export type YourFiveItem = FiveItem & { schools: string[] };
const SLOT_ORDER: Record<FiveItem["slot"], number> = { do: 0, coming: 1, decided: 2, well: 3, working: 4 };
const SLOT_CAP: Record<FiveItem["slot"], number> = { do: 3, coming: 2, decided: 2, well: 2, working: 1 };

/** The key that makes two Five lines the same thing (a district item shows in every school's Five). */
const lineKey = (it: FiveItem) => ("topic_id" in it.source ? `t:${it.source.topic_id}` : `i:${it.source.item_id}`);
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length >= 5));

/**
 * "Your Five" for a family following several schools: each picked school's Five merged, a shared line shown once with
 * every school it applies to, in slot order, schools taking turns within a slot, at most `max` lines.
 */
export function mergeFives(fives: Map<string, SchoolFive>, schools: string[], max = 7): YourFiveItem[] {
  const merged = new Map<string, YourFiveItem>();
  const order: string[] = [];
  // round-robin across schools so one busy school doesn't fill the list
  const lists = schools.map((s) => (fives.get(s)?.items ?? []).map((it) => ({ s, it })));
  for (let k = 0; lists.some((l) => k < l.length); k++) {
    for (const l of lists) {
      if (k >= l.length) continue;
      const { s, it } = l[k];
      let key = lineKey(it);
      // the same item retold in two schools' newsletters: same slot and date, mostly the same words
      if (!merged.has(key)) {
        const w = words(it.text);
        const twin = order.find((o) => {
          const m = merged.get(o)!;
          if (m.slot !== it.slot || m.date !== it.date) return false;
          const mw = words(m.text);
          const shared = [...w].filter((x) => mw.has(x)).length;
          return shared / Math.max(1, Math.min(w.size, mw.size)) >= 0.6;
        });
        if (twin) key = twin;
      }
      const have = merged.get(key);
      if (have) {
        if (!have.schools.includes(s)) have.schools.push(s);
      } else {
        merged.set(key, { ...it, schools: [s] });
        order.push(key);
      }
    }
  }
  const all = order.map((k) => merged.get(k)!).sort((a, b) => SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot]);
  const used: Partial<Record<FiveItem["slot"], number>> = {};
  const out: YourFiveItem[] = [];
  for (const it of all) {
    if (out.length >= max) break;
    if ((used[it.slot] ?? 0) >= SLOT_CAP[it.slot]) continue;
    used[it.slot] = (used[it.slot] ?? 0) + 1;
    out.push(it);
  }
  return out;
}
