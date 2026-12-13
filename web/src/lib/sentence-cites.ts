import { q } from "./db";
import { citeHref, type CiteTo } from "./source";

/**
 * Where each sentence of a topic page comes from (worker/towndigest/ai/topic_passes.py `resolve_sources`):
 * the writer lists the evidence behind every sentence, import turns it into meeting items and document pages.
 */
export type SentenceCite = { meeting: number; item?: number | null } | { doc: number; page: number | null; q?: string | null };
export type TopicSource = { field: string; index: number | null; text: string; cites: SentenceCite[] };

/** Field order on the page, so source numbers count up as you read. */
const ORDER = ["what_it_is", "why_it_matters", "who_decides", "next_deadline", "risks", "opportunities", "open_questions"];

const key = (c: SentenceCite) => ("doc" in c ? `d${c.doc}:${c.page ?? ""}` : `m${c.meeting}:${c.item ?? ""}`);

export type SourceCtx = {
  sources: TopicSource[];
  /** cite key → its number on the page, and the label and link for it */
  notes: Map<string, { n: number; label: string; href: string }>;
};

export async function sourceCtx(sources: TopicSource[] | undefined, from: string): Promise<SourceCtx> {
  const list = [...(sources ?? [])].sort((a, b) =>
    ORDER.indexOf(a.field) - ORDER.indexOf(b.field) || (a.index ?? 0) - (b.index ?? 0));
  const docs = [...new Set(list.flatMap((s) => s.cites.flatMap((c) => ("doc" in c ? [c.doc] : []))))];
  const meetings = [...new Set(list.flatMap((s) => s.cites.flatMap((c) => ("meeting" in c ? [c.meeting] : []))))];
  const [d, m] = await Promise.all([
    docs.length ? q<{ id: number; title: string | null }>("SELECT id::int, title FROM documents WHERE id = ANY($1)", [docs]) : [],
    meetings.length ? q<{ id: number; label: string }>(
      `SELECT m.id, b.name || ', ' || to_char(m.meeting_date,'Mon FMDD, YYYY') AS label FROM meetings m JOIN boards b ON b.id=m.board_id
        WHERE m.id = ANY($1)`, [meetings]) : [],
  ]);
  const dt = new Map(d.map((r) => [r.id, r.title ?? `Document ${r.id}`]));
  const mt = new Map(m.map((r) => [r.id, r.label]));
  const notes: SourceCtx["notes"] = new Map();
  for (const s of list) for (const c of s.cites) {
    if (notes.has(key(c))) continue;
    const to: CiteTo = "doc" in c ? { doc: c.doc, page: c.page } : { meeting: c.meeting, item: c.item ?? null };
    const label = "doc" in c ? `${dt.get(c.doc) ?? `Document ${c.doc}`}${c.page ? `, page ${c.page}` : ""}` : mt.get(c.meeting) ?? `Meeting ${c.meeting}`;
    notes.set(key(c), { n: notes.size + 1, label, href: citeHref(to, { q: "doc" in c ? c.q ?? null : null, from }) });
  }
  return { sources: list, notes };
}

const norm = (s: string) => s.replace(/[’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/**
 * Split a field's text into runs, each with the source numbers that go after it. A sentence the writer listed gets its
 * marks right after it; text no source names is left plain. Matching is exact first, then whitespace/quote-insensitive.
 */
export function runs(text: string, field: string, index: number | null, ctx: SourceCtx):
  { text: string; marks: { n: number; label: string; href: string }[] }[] {
  const mine = ctx.sources.filter((s) => s.field === field && (s.index ?? null) === index);
  if (!mine.length) return [{ text, marks: [] }];
  const flat = norm(text);
  // Positions in the normalised text; we render the normalised text (only whitespace and quote marks differ).
  const spots = mine.map((s) => ({ s, at: flat.indexOf(norm(s.text)) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at);
  const out: ReturnType<typeof runs> = [];
  let pos = 0;
  for (const { s, at } of spots) {
    const end = at + norm(s.text).length;
    if (at < pos) continue; // overlapping sentence: keep the first
    const marks = s.cites.map((c) => ctx.notes.get(key(c))!).filter(Boolean).sort((a, b) => a.n - b.n);
    out.push({ text: flat.slice(pos, end), marks });
    pos = end;
  }
  if (pos < flat.length) out.push({ text: flat.slice(pos), marks: [] });
  return out;
}

/** The source numbers used in some fields, in order (for the "Sources" line under a block). */
export function notesFor(ctx: SourceCtx, fields: string[]) {
  const seen = new Map<number, { n: number; label: string; href: string }>();
  for (const s of ctx.sources) if (fields.includes(s.field)) for (const c of s.cites) {
    const note = ctx.notes.get(key(c));
    if (note) seen.set(note.n, note);
  }
  return [...seen.values()].sort((a, b) => a.n - b.n);
}
