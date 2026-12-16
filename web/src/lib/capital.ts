import { cache } from "react";
import { q, TOWN } from "@/lib/db";
import type { StatusKind } from "@/lib/visual";

/**
 * Capital ledger (table capital_requests, worker/towndigest/capital.py): every capital item the records show, one row
 * per item per stage per source page. Rows of one item in one fiscal year are folded into an Entry with its outcome;
 * entries sharing an item_key across years show what was put off and what came back. Design: docs/blind-spots-design.md (C).
 */
export type Stage = "planned" | "requested" | "recommended" | "warrant" | "voted" | "not_funded" | "deferred" | "removed"
  | "reduced" | "reassigned";
export type CapRow = {
  id: number; fiscal_year: number; department: string; item: string; amount: number | null; stage: Stage;
  funding: string | null; article: string | null; tm_date: string | null; asset_unit: string | null;
  asset_year: number | null; note: string | null; quote: string; document_id: number; page: number | null;
  item_key: string | null; doc_title: string; priority: "priority" | "discussion" | null;
};
export type Entry = {
  key: string; fy: number; department: string; item: string; outcome: Stage; amount: number | null;
  asked: number | null; rows: CapRow[]; itemKey: string | null;
  /** The capital committee's mark, when its list marks one: P (priority) or PD (priority with discussion). */
  priority: CapRow["priority"];
};

export const PRIORITY_LABEL = {
  priority: { short: "P", label: "Priority", note: "The capital committee backs it." },
  discussion: { short: "PD", label: "Priority with discussion", note: "A second tier the committee wants talked through: the first place to look if the list has to shrink (our reading)." },
} as const;

export const STAGE_LABEL: Record<Stage, { label: string; kind: StatusKind }> = {
  voted: { label: "Voted", kind: "done" },
  warrant: { label: "On the warrant", kind: "active" },
  recommended: { label: "Recommended", kind: "active" },
  requested: { label: "Requested", kind: "active" },
  planned: { label: "In the plan", kind: "active" },
  reassigned: { label: "Other funding", kind: "active" },
  reduced: { label: "Cut", kind: "attention" },
  deferred: { label: "Put off", kind: "attention" },
  removed: { label: "Taken out", kind: "quiet" },
  not_funded: { label: "Not funded", kind: "quiet" },
};
export const PUT_OFF: Stage[] = ["deferred", "removed", "not_funded"];
const PROGRESS: Stage[] = ["planned", "requested", "recommended", "warrant", "reassigned", "voted"];

const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export function citeHref(r: CapRow): string {
  const n = r.amount != null ? `&n=${Math.round(r.amount)}` : "";
  return `/documents/${r.document_id}${r.page ? `?page=${r.page}${n}` : ""}`;
}

/** What happened to an item in one year: a put-off or cut beats the stages before a vote, a vote beats everything. */
function outcomeOf(rows: CapRow[]): Stage {
  if (rows.some((r) => r.stage === "voted")) return "voted";
  for (const s of ["not_funded", "removed", "deferred", "reduced"] as Stage[]) if (rows.some((r) => r.stage === s)) return s;
  return rows.map((r) => r.stage).sort((a, b) => PROGRESS.indexOf(b) - PROGRESS.indexOf(a))[0];
}

export function toEntries(rows: CapRow[]): Entry[] {
  const groups = new Map<string, CapRow[]>();
  for (const r of rows) {
    const key = `${r.fiscal_year}|${r.item_key ?? `${norm(r.department)}:${norm(r.item)}`}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.entries()].map(([key, rs]) => {
    const outcome = outcomeOf(rs);
    const at = (s: Stage[]) => rs.filter((r) => s.includes(r.stage) && r.amount != null).map((r) => r.amount as number);
    const voted = at(["voted"]);
    const final = outcome === "voted" ? voted : at([outcome]);
    const asked = at(["requested", "planned", "recommended", "warrant"]);
    const first = rs.find((r) => r.stage === outcome) ?? rs[0];
    return {
      key, fy: rs[0].fiscal_year, department: first.department, item: first.item, outcome,
      amount: final.length ? Math.max(...final) : asked.length ? Math.max(...asked) : null,
      asked: asked.length ? Math.max(...asked) : null, rows: rs, itemKey: rs.find((r) => r.item_key)?.item_key ?? null,
      priority: rs.find((r) => r.priority)?.priority ?? null,
    };
  }).sort((a, b) => a.department.localeCompare(b.department) || (b.amount ?? 0) - (a.amount ?? 0));
}

export type Year = { fy: number; voted: number; votedItems: number; putOff: number; items: number };
export type Comeback = { itemKey: string; item: string; department: string; first: Entry; last: Entry; years: number[] };

export const getCapital = cache(async () => {
  const rows = await q<CapRow>(
    `SELECT c.id, c.fiscal_year, c.department, c.item, c.amount::float8 AS amount, c.stage, c.funding, c.article,
            c.tm_date::text, c.asset_unit, c.asset_year, c.note, c.quote, c.document_id, c.page, c.item_key, c.priority, d.title AS doc_title
       FROM capital_requests c JOIN documents d ON d.id = c.document_id
      WHERE c.town_slug=$1 ORDER BY c.fiscal_year DESC, c.department, c.item`, [TOWN]);
  const entries = toEntries(rows);
  const byYear = new Map<number, Entry[]>();
  for (const e of entries) byYear.set(e.fy, [...(byYear.get(e.fy) ?? []), e]);
  const years: Year[] = [...byYear.entries()].map(([fy, es]) => ({
    fy, items: es.length,
    voted: es.filter((e) => e.outcome === "voted").reduce((s, e) => s + (e.amount ?? 0), 0),
    votedItems: es.filter((e) => e.outcome === "voted").length,
    putOff: es.filter((e) => PUT_OFF.includes(e.outcome) || e.outcome === "reduced").length,
  })).sort((a, b) => b.fy - a.fy);

  // the same need across years (item_key): what was put off, and whether it came back and at what cost
  const byKey = new Map<string, Entry[]>();
  for (const e of entries) if (e.itemKey) byKey.set(e.itemKey, [...(byKey.get(e.itemKey) ?? []), e]);
  const later = (e: Entry) => (byKey.get(e.itemKey ?? "") ?? []).filter((x) => x.fy > e.fy).sort((a, b) => a.fy - b.fy);
  const putOff = entries.filter((e) => PUT_OFF.includes(e.outcome) || e.outcome === "reduced")
    .sort((a, b) => b.fy - a.fy || (b.amount ?? 0) - (a.amount ?? 0))
    .map((e) => ({ entry: e, cameBack: later(e)[0] ?? null }));
  // Kicking the can: an item put off or cut whose next appearance costs more. Recurring lines that were never put off
  // (yearly body work, cruisers) don't count, however their amounts move.
  const comebacks: Comeback[] = putOff.flatMap(({ entry: first }) => {
    const next = later(first).find((x) => x.amount != null);
    const before = first.asked ?? first.amount;
    if (!next || before == null || (next.amount ?? 0) <= before) return [];
    return [{ itemKey: first.itemKey as string, item: next.item, department: next.department,
      first: { ...first, amount: before }, last: next, years: [first.fy, next.fy] }];
  }).sort((a, b) => ((b.last.amount ?? 0) - (b.first.amount ?? 0)) - ((a.last.amount ?? 0) - (a.first.amount ?? 0)));
  return { rows, entries, years, byYear, putOff, comebacks };
});
