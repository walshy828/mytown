/**
 * Every Town Meeting article as one flat list (docs/town-record-design.md, step 1): the filters and the CSV, shared by
 * the page and the download. No database here.
 */
import { ACTION, KIND_LABEL, POSITION, type Position, type TmAction } from "./town-meeting";

export type RecordRow = {
  tm_key: string; meeting_title: string; meeting_kind: "annual" | "special"; meeting_date: string; meeting_id: number | null;
  num: number; title: string; kind: string; amount_usd: number | null; funding: string | null; petition: boolean;
  proposed_by: string | null; select_board: Position | null; advisory: Position | null;
  action: TmAction | null; yes: number | null; no: number | null;
  doc_id: number | null; page: number | null;
};

export type Result = "passed" | "failed" | "postponed" | "unknown";
export const RESULT_LABEL: Record<Result, string> = { passed: "Passed", failed: "Failed", postponed: "Set aside", unknown: "No result" };
export const BOARD_FILTERS = ["support", "not_support", "at_town_meeting"] as const;

export type RecordFilter = {
  q: string | null; year: string | null; kind: string | null; result: Result | null;
  sb: Position | null; adv: Position | null; differed: boolean; petition: boolean;
};

export const resultOf = (r: RecordRow): Result => (r.action ? ACTION[r.action].result : "unknown");

/** Passed although a board said not support, or failed although it said support. */
export function differed(r: RecordRow): boolean {
  const res = resultOf(r);
  if (res !== "passed" && res !== "failed") return false;
  return [r.select_board, r.advisory].some((p) => (p === "support" && res === "failed") || (p === "not_support" && res === "passed"));
}

export function readFilter(get: (k: string) => string | undefined): RecordFilter {
  const one = <T extends string>(k: string, ok: readonly T[]): T | null => (ok.includes(get(k) as T) ? (get(k) as T) : null);
  const year = get("year") ?? "";
  const kind = get("kind") ?? "";
  return {
    q: get("q")?.trim() || null,
    year: /^\d{4}$/.test(year) ? year : null,
    kind: kind in KIND_LABEL ? kind : null,
    result: one("result", Object.keys(RESULT_LABEL) as Result[]),
    sb: one("sb", BOARD_FILTERS),
    adv: one("adv", BOARD_FILTERS),
    differed: get("differed") === "1",
    petition: get("petition") === "1",
  };
}

export function filterRows(rows: RecordRow[], f: RecordFilter): RecordRow[] {
  const words = (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => (!f.year || r.meeting_date.startsWith(f.year)) && (!f.kind || r.kind === f.kind)
    && (!f.result || resultOf(r) === f.result) && (!f.sb || r.select_board === f.sb) && (!f.adv || r.advisory === f.adv)
    && (!f.differed || differed(r)) && (!f.petition || r.petition)
    && words.every((w) => `${r.title} ${r.proposed_by ?? ""}`.toLowerCase().includes(w)));
}

export function filterQuery(f: RecordFilter, extra: Record<string, string> = {}): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) u.set(k, v === true ? "1" : v);
  for (const [k, v] of Object.entries(extra)) u.set(k, v);
  return u.size ? `?${u}` : "";
}

/** One CSV cell. A leading = + - @ would run as a formula in a spreadsheet, so it is quoted off with an apostrophe. */
function cell(v: string | number | null): string {
  if (v === null) return "";
  const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function toCsv(rows: RecordRow[], origin: string): string {
  const head = ["meeting_date", "meeting", "article", "title", "kind", "citizen_petition", "proposed_by", "first_amount_printed",
    "select_board", "advisory_committee", "result", "votes_yes", "votes_no", "source_page"];
  const pos = (p: Position | null) => (p ? POSITION[p].label : null);
  const lines = rows.map((r) => [r.meeting_date, r.meeting_title, r.num, r.title, KIND_LABEL[r.kind]?.label ?? r.kind,
    r.petition ? "yes" : "no", r.proposed_by, r.amount_usd, pos(r.select_board), pos(r.advisory),
    r.action ? ACTION[r.action].label : null, r.yes, r.no,
    r.doc_id ? `${origin}/documents/${r.doc_id}${r.page ? `?page=${r.page}` : ""}` : null].map(cell).join(","));
  return `\ufeff${[head.join(","), ...lines].join("\r\n")}\r\n`;
}
