import "server-only";
import { q, TOWN } from "@/lib/db";

/**
 * Editor curation of topic pages (docs/admin-curation-design.md). Rules live in worker/towndigest/curation.py; the
 * figure key and the timeline matcher below are its twins and must stay in step with it.
 */
export type Curation = {
  id: number; target_kind: "key_number" | "timeline" | "mention" | "document"; target_key: string; action: "remove" | "hide" | "pin";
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
  const events: Curation[] = [], pins: Curation[] = [], hiddenDocs = new Map<number, Curation>();
  let headlinePin: Curation | null = null;
  for (const c of cs) {
    if (c.target_kind === "key_number" && c.action === "pin") headlinePin = headlinePin ?? c;   // newest first; one per topic
    else if (c.target_kind === "key_number") figures.set(c.target_key, c);
    else if (c.target_kind === "mention") mentions.set(c.target_key, c);
    else if (c.target_kind === "document") {
      if (c.action === "pin") pins.push(c); else hiddenDocs.set(Number(c.target_key), c);
    } else events.push(c);
  }
  // cs is newest first; the shelf wants pins in the order they were made (curation.documents in the worker).
  pins.reverse();
  return {
    /** Document ids pinned to the shelf, oldest pin first, and the decision for each (for Unpin). */
    pinned: pins.map((c) => Number(c.target_key)),
    pin: (docId: number) => pins.find((c) => Number(c.target_key) === docId) ?? null,
    /** The dollar figure an editor pinned as the topic's headline number (key `usd:<value>`), if any. */
    headlinePin,
    /** Document ids hidden from the shelf. */
    hiddenDocs: [...hiddenDocs.keys()],
    figure: (unit: string, v: number) => figures.get(figureKey(unit, v)) ?? null,
    mention: (ref: string | undefined) => (ref ? mentions.get(ref) ?? null : null),
    event: (date: string, meetingId: number | null | undefined, entry: string) => {
      const k = eventKey(date, meetingId);
      return events.find((c) => c.target_key === k && (!c.payload.entry || similar(entry, c.payload.entry) >= SIMILAR)) ?? null;
    },
  };
}

// ---------------- what editors add (worker/towndigest/editor_content.py) ----------------

export type Cite = { doc: number; page: number } | { meeting: number };

import type { ChartData } from "@/components/editor-chart";

export type Slide = { page: number; caption: string; width?: number; height?: number };

export type EditorItem = {
  id: number; kind: "summary" | "note" | "key_number" | "timeline_event" | "slides" | "chart" | "image"; title: string | null; body: string | null;
  data: {
    label?: string; value?: number; unit?: string; as_of?: string | null; is_estimate?: boolean; date?: string; body?: string | null;
    doc?: number; pages?: Slide[];
    form?: ChartData["form"]; series?: string[]; rows?: ChartData["rows"];
    upload_id?: number; alt?: string; caption?: string; credit?: string; width?: number; height?: number;
  };
  citations: Cite[]; feeds_ai: boolean; also_on: string[]; author: string; updated_at: string;
  /** Set when listed on another page (schools, money): the topic it belongs to. */ topic_id?: string; topic_title?: string;
};

/** Uploaded pictures get their size too. */
async function withImageSizes(items: EditorItem[]): Promise<EditorItem[]> {
  const ids = items.filter((i) => i.kind === "image").map((i) => i.data.upload_id!);
  if (!ids.length) return items;
  const rows = await q<{ id: number; width: number; height: number }>(
    "SELECT id::int, width, height FROM uploads WHERE town_slug=$1 AND id = ANY($2)", [TOWN, ids]);
  const m = new Map(rows.map((r) => [r.id, r]));
  return items.map((i) => i.kind !== "image" ? i : { ...i, data: { ...i.data, width: m.get(i.data.upload_id!)?.width, height: m.get(i.data.upload_id!)?.height } });
}

/** Pages a slides block shows get their stored picture size (for layout without jumps). */
async function withSlideSizes(items: EditorItem[]): Promise<EditorItem[]> {
  items = await withImageSizes(items);
  const docs = [...new Set(items.filter((i) => i.kind === "slides").map((i) => i.data.doc!))];
  if (!docs.length) return items;
  const sizes = await q<{ document_id: number; page: number; width: number; height: number }>(
    "SELECT document_id::int, page, width, height FROM page_images WHERE document_id = ANY($1)", [docs]);
  const key = (d: number, p: number) => `${d}:${p}`;
  const m = new Map(sizes.map((r) => [key(r.document_id, r.page), r]));
  return items.map((i) => i.kind !== "slides" ? i : {
    ...i, data: { ...i.data, pages: i.data.pages!.map((p) => ({ ...p, width: m.get(key(i.data.doc!, p.page))?.width, height: m.get(key(i.data.doc!, p.page))?.height })) },
  });
}

export async function getEditorContent(topicId: string): Promise<EditorItem[]> {
  return withSlideSizes(await q<EditorItem>(
    `SELECT id::int, kind, title, body, data, citations, feeds_ai, also_on, author, to_char(updated_at,'YYYY-MM-DD') AS updated_at
       FROM editor_content WHERE town_slug=$1 AND topic_id=$2 AND archived_at IS NULL ORDER BY position, id`, [TOWN, topicId]));
}

/** Editor items placed on another page ('page:schools', 'page:budget'), newest first, with their topic. */
export async function getEditorContentOn(place: "page:schools" | "page:budget"): Promise<EditorItem[]> {
  return withSlideSizes(await q<EditorItem>(
    `SELECT x.id::int, x.kind, x.title, x.body, x.data, x.citations, x.feeds_ai, x.also_on, x.author,
            to_char(x.updated_at,'YYYY-MM-DD') AS updated_at, x.topic_id, t.title AS topic_title
       FROM editor_content x JOIN topics t ON t.town_slug=x.town_slug AND t.topic_id=x.topic_id
      WHERE x.town_slug=$1 AND $2 = ANY(x.also_on) AND x.archived_at IS NULL AND NOT t.hidden
      ORDER BY x.updated_at DESC`, [TOWN, place]));
}

/** Cites as the form writes them, one per line ("doc 12 p 4", "meeting 45"). */
export const citeLines = (cs: Cite[]) => cs.map((c) => ("doc" in c ? `doc ${c.doc} p ${c.page}` : `meeting ${c.meeting}`)).join("\n");

/** Titles for the sources editor items cite: documents by id, meetings as "Board, date". */
export async function getCiteTitles(items: EditorItem[]) {
  const docs = [...new Set(items.flatMap((i) => i.citations.flatMap((c) => ("doc" in c ? [c.doc] : []))))];
  const meetings = [...new Set(items.flatMap((i) => i.citations.flatMap((c) => ("meeting" in c ? [c.meeting] : []))))];
  const [d, m] = await Promise.all([
    docs.length ? q<{ id: number; title: string | null }>("SELECT id::int, title FROM documents WHERE id = ANY($1)", [docs]) : [],
    meetings.length ? q<{ id: number; label: string }>(
      `SELECT m.id, b.name || ', ' || to_char(m.meeting_date,'Mon FMDD, YYYY') AS label FROM meetings m JOIN boards b ON b.id=m.board_id
        WHERE m.id = ANY($1)`, [meetings]) : [],
  ]);
  return { docs: new Map(d.map((r) => [r.id, r.title ?? `Document ${r.id}`])), meetings: new Map(m.map((r) => [r.id, r.label])) };
}
