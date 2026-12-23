/**
 * Every Town Meeting article as one flat list (docs/town-record-design.md, step 1): the filters and the CSV, shared by
 * the page and the download. No database here.
 */
import { ACTION, KIND_LABEL, POSITION, type Position, type TmAction } from "./town-meeting";

export type RecordRow = {
  tm_key: string; meeting_title: string; meeting_kind: "annual" | "special"; meeting_date: string; meeting_id: number | null;
  num: number; title: string; kind: string; amount_usd: number | null; funding: string | null; petition: boolean;
  proposed_by: string | null; proposed_by_body: string | null; topic_id: string | null; select_board: Position | null; advisory: Position | null;
  /** The boards' counts, for-against-abstaining ("4-1-0"), when printed. */
  sb_votes: string | null; adv_votes: string | null;
  /** The plain-words card (worker/towndigest/tm_cards.py): what it is about, and one sentence on what it comes down to. */
  area_id: string | null; bottom_line: string | null; what: string | null;
  threshold: string | null; action: TmAction | null; yes: number | null; no: number | null;
  doc_id: number | null; page: number | null;
  /** What the voted motion names (worker/towndigest/tm_money.py). money_by null = the article hasn't been read for money. */
  money: MoneyLine[]; money_by: "rules" | "agent" | "human" | null; recurring: boolean | null;
};
export type MoneyUse = "spend" | "save" | "limit" | "rescind";
export type MoneyLine = { use: MoneyUse; source: string; amount: number };

export const SOURCE_NAME: Record<string, string> = {
  levy: "taxes", free_cash: "free cash", borrowing: "borrowing", cpa: "Community Preservation funds",
  enterprise: "water or sewer funds", stabilization: "a stabilization fund", other: "other funds", unstated: "",
};
const USES: MoneyUse[] = ["spend", "save", "limit", "rescind"];
const USE_WORDS: Record<MoneyUse, [passed: string, not: string]> = {
  spend: ["approved", "asked"], save: ["put into savings", "asked for savings"],
  limit: ["spending cap", "spending cap asked"], rescind: ["earlier approval cancelled", "cancellation asked"],
};

/** Sources, biggest first. Three or more, or an unnamed one among them, read as "mostly taxes" when one is over 80%. */
function fromText(lines: MoneyLine[]): string {
  const by = new Map<string, number>();
  for (const l of lines) by.set(l.source, (by.get(l.source) ?? 0) + l.amount);
  const sorted = [...by].sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((t, [, v]) => t + v, 0);
  if (sorted.length > 2) {
    const [top, v] = sorted[0];
    return v > total * 0.8 && SOURCE_NAME[top] ? `mostly ${SOURCE_NAME[top]}` : "several sources";
  }
  const names = sorted.map(([s]) => SOURCE_NAME[s]).filter(Boolean);
  return names.length < sorted.length && names.length ? `partly ${names[0]}` : names.join(" and ");
}

/** One entry per use: the total, its sources and words that say whether it was voted or only asked. */
export function moneyText(r: RecordRow): { use: MoneyUse; amount: number; words: string; from: string }[] {
  const passed = resultOf(r) === "passed";
  return USES.flatMap((use) => {
    const mine = r.money.filter((l) => l.use === use);
    if (!mine.length) return [];
    return [{ use, amount: mine.reduce((t, l) => t + l.amount, 0), words: USE_WORDS[use][passed ? 0 : 1], from: fromText(mine) }];
  });
}

export type Result = "passed" | "failed" | "postponed" | "unknown";
export const RESULT_LABEL: Record<Result, string> = { passed: "Passed", failed: "Failed", postponed: "Set aside", unknown: "No result" };
export const BOARD_FILTERS = ["support", "not_support", "at_town_meeting"] as const;

export type RecordFilter = {
  q: string | null; meeting: string | null; year: string | null; area: string | null; kind: string | null; result: Result | null;
  sb: Position | null; adv: Position | null; differed: boolean; petition: boolean; noroutine: boolean;
};

export const resultOf = (r: RecordRow): Result => (r.action ? ACTION[r.action].result : "unknown");

/** Housekeeping articles and ones passed together in a consent motion: counted apart. */
export const isRoutine = (r: RecordRow): boolean => r.kind === "routine" || r.action === "consent";

/** Passed although a board said not support, or failed although it said support. */
export function differed(r: RecordRow): boolean {
  const res = resultOf(r);
  if (res !== "passed" && res !== "failed") return false;
  return [r.select_board, r.advisory].some((p) => (p === "support" && res === "failed") || (p === "not_support" && res === "passed"));
}

export const articleHref = (r: { tm_key: string; num: number }) => `/town-meeting/${r.tm_key}/${r.num}`;

const SHARE: Record<string, number> = { two_thirds: 2 / 3, four_fifths: 4 / 5, nine_tenths: 9 / 10 };
/** Votes the article needed out of those cast, and where that line falls on a bar. */
export const threshold = (r: { yes: number | null; no: number | null; threshold: string | null }) => {
  const share = SHARE[r.threshold ?? ""] ?? 0.5, cast = (r.yes ?? 0) + (r.no ?? 0);
  return { share, need: share === 0.5 ? Math.floor(cast / 2) + 1 : Math.ceil(cast * share - 1e-9) };
};

/** A counted vote within 5% of the line (or 5 votes), either way. */
export function close(r: RecordRow): boolean {
  if (r.yes == null || r.no == null) return false;
  return Math.abs(r.yes - threshold(r).need) <= Math.max(5, (r.yes + r.no) * 0.05);
}

/** How an article is grouped under its meeting: anything turned down, set aside, opposed by a board or close leads;
 *  routine and consent articles fold. */
export type Tier = "disputed" | "approved" | "routine";
export function tierOf(r: RecordRow): Tier {
  const res = resultOf(r);
  if (res === "failed" || r.select_board === "not_support" || r.advisory === "not_support" || close(r)) return "disputed";
  if (isRoutine(r)) return "routine";
  return res === "postponed" ? "disputed" : "approved";
}

export function readFilter(get: (k: string) => string | undefined): RecordFilter {
  const one = <T extends string>(k: string, ok: readonly T[]): T | null => (ok.includes(get(k) as T) ? (get(k) as T) : null);
  const year = get("year") ?? "";
  const kind = get("kind") ?? "";
  const id = (k: string) => (/^[a-z0-9-]{2,40}$/.test(get(k) ?? "") ? get(k)! : null);
  return {
    q: get("q")?.trim() || null,
    year: /^\d{4}$/.test(year) ? year : null,
    meeting: id("meeting"),
    area: id("area"),
    kind: kind in KIND_LABEL ? kind : null,
    result: one("result", Object.keys(RESULT_LABEL) as Result[]),
    sb: one("sb", BOARD_FILTERS),
    adv: one("adv", BOARD_FILTERS),
    differed: get("differed") === "1",
    petition: get("petition") === "1",
    noroutine: get("noroutine") === "1",
  };
}

export function filterRows(rows: RecordRow[], f: RecordFilter): RecordRow[] {
  const words = (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => (!f.meeting || r.tm_key === f.meeting) && (!f.area || r.area_id === f.area) && (!f.year || r.meeting_date.startsWith(f.year)) && (!f.kind || r.kind === f.kind)
    && (!f.result || resultOf(r) === f.result) && (!f.sb || r.select_board === f.sb) && (!f.adv || r.advisory === f.adv)
    && (!f.differed || differed(r)) && (!f.petition || r.petition) && (!f.noroutine || !isRoutine(r))
    && words.every((w) => `${r.title} ${r.bottom_line ?? ""} ${r.what ?? ""} ${r.proposed_by ?? ""}`.toLowerCase().includes(w)));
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
  const head = ["meeting_date", "meeting", "article", "title", "bottom_line", "kind", "citizen_petition", "proposed_by",
    "spend", "into_savings", "spending_cap", "cancelled", "money_from", "every_year", "money_read_by", "first_amount_printed",
    "select_board", "advisory_committee", "result", "votes_yes", "votes_no", "source_page"];
  const pos = (p: Position | null) => (p ? POSITION[p].label : null);
  const lines = rows.map((r) => [r.meeting_date, r.meeting_title, r.num, r.title, r.bottom_line, KIND_LABEL[r.kind]?.label ?? r.kind,
    r.petition ? "yes" : "no", r.proposed_by,
    ...USES.map((u) => moneyText(r).find((m) => m.use === u)?.amount ?? null),
    moneyText(r).map((m) => m.from).filter(Boolean).join("; ") || null, r.recurring === null ? null : r.recurring ? "yes" : "no",
    r.money_by, r.amount_usd, pos(r.select_board), pos(r.advisory),
    r.action ? ACTION[r.action].label : null, r.yes, r.no,
    r.doc_id ? `${origin}/documents/${r.doc_id}${r.page ? `?page=${r.page}` : ""}` : null].map(cell).join(","));
  return `\ufeff${[head.join(","), ...lines].join("\r\n")}\r\n`;
}
