import "server-only";
import { q, TOWN } from "./db";

/**
 * Town Meeting article by article (docs/town-meeting-design.md, migration 0046). Rows come from the worker
 * (worker/towndigest/town_meeting.py): warrants and Advisory reports read by rules, towns/<slug>/town_meetings.yaml by
 * hand; Pass T (transcripts) later. Vote counts are always members for the article – against – abstaining.
 */

export type RecSource = "warrant" | "advisory_report" | "board_minutes" | "board_meeting" | "said_at_town_meeting" | "editor";
export type Position = "support" | "not_support" | "no_position" | "at_town_meeting" | "deferred" | "other";
export type TmRec = {
  body: string; body_name: string; position: Position; position_text: string | null;
  yes: number | null; no: number | null; abstain: number | null;
  source_kind: RecSource; doc_id: number | null; page: number | null; as_of: string | null; quote: string | null; reasons: string[];
};
export type TmAction = "passed" | "passed_amended" | "failed" | "postponed_indefinitely" | "tabled" | "referred" | "passed_over"
  | "withdrawn_motion" | "consent" | "unknown";
export type TmOutcome = {
  action: TmAction; method: string | null; yes: number | null; no: number | null; abstain: number | null;
  threshold: string | null; declared: string | null; certified: boolean; note: string | null;
  next_steps: { what: string; date?: string | null }[]; doc_id: number | null; page: number | null; source_kind: string;
  motion: string | null; motion_differs: boolean;
  amendments: { what: string | null; result: "passed" | "failed" | null; method: string | null; yes: number | null; no: number | null }[];
};
/** One argument made at Town Meeting (tm_debate, worker tm_debate.py): picked from the transcript, time and speaker by rule. */
export type TmPoint = {
  time: string | null; video_id: string | null; name: string | null; role: string | null;
  speaking_as: "proponent" | "board" | "board_minority" | "staff" | "resident" | "moderator" | "other";
  as_body: string | null; body_name: string | null; stance: "for" | "against" | "question" | "neutral" | "procedural";
  point: string; quote: string | null;
  /** "for" and "against" are about this. */
  motion: "article" | "amendment" | "postpone" | "refer" | "other";
};
export type TmArticle = {
  num: number; title: string; title_by: string; warrant_text: string | null; warrant_summary: string | null;
  warrant_doc_id: number | null; warrant_page: number | null; proposed_by: string | null; proposed_by_body: string | null;
  petition: boolean; kind: string; amount_usd: number | null; funding: string | null;
  vote_required: "majority" | "two_thirds" | "four_fifths" | "nine_tenths"; vote_required_why: string | null; vote_required_by: string;
  topic_id: string | null; topic_title: string | null; goal_ids: string[]; consent: boolean;
  /** Each board's latest recommendation (the source that came last), Select Board and Advisory first. */
  recs: TmRec[];
  /** Every recommendation from every source, oldest source first (for the change history). */
  history: TmRec[];
  outcome: TmOutcome | null;
  debate: TmPoint[];
};
export type TownMeeting = {
  tm_key: string; kind: "annual" | "special"; title: string; meeting_date: string; session_dates: string[];
  warrant_doc_id: number | null; advisory_doc_ids: number[]; minutes_doc_id: number | null;
  warrant_url: string | null; results_url: string | null; quorum: number | null; attendance: number | null; notes: string | null;
  articles: TmArticle[];
};

/** Later sources win: what a board said at Town Meeting beats its report, which beats the printed warrant. */
export const SOURCE_ORDER: RecSource[] = ["warrant", "advisory_report", "board_minutes", "board_meeting", "said_at_town_meeting", "editor"];
const BODY_ORDER = ["select-board", "advisory"];
const FALLBACK_NAMES: Record<string, string> = { advisory: "Advisory Committee", "select-board": "Select Board", cipc: "CIPC" };

/** The Town Meeting a Town Meeting session (a meeting row on that date) belongs to, with its articles. */
export async function getTownMeetingOn(date: string): Promise<TownMeeting | null> {
  const tms = await q<Omit<TownMeeting, "articles">>(
    `SELECT tm_key, kind, title, to_char(meeting_date,'YYYY-MM-DD') AS meeting_date,
            ARRAY(SELECT to_char(d,'YYYY-MM-DD') FROM unnest(session_dates) d ORDER BY d) AS session_dates,
            warrant_doc_id::int, ARRAY(SELECT x::int FROM unnest(advisory_doc_ids) x) AS advisory_doc_ids, minutes_doc_id::int,
            warrant_url, results_url, quorum, attendance, notes
       FROM town_meetings
      WHERE town_slug=$1 AND ($2::date = ANY(session_dates) OR meeting_date=$2::date)
      ORDER BY meeting_date DESC LIMIT 1`, [TOWN, date]);
  const tm = tms[0];
  if (!tm) return null;
  return { ...tm, articles: await getArticles(tm.tm_key) };
}

export async function getArticles(tmKey: string): Promise<TmArticle[]> {
  const [arts, recs, outs, said] = await Promise.all([
    q<Omit<TmArticle, "recs" | "history" | "outcome" | "debate">>(
      `SELECT a.num, a.title, a.title_by, a.warrant_text, a.warrant_summary, a.warrant_doc_id::int, a.warrant_page, a.proposed_by,
              a.proposed_by_body, a.petition, a.kind, a.amount_usd::float8 AS amount_usd, a.funding, a.vote_required,
              a.vote_required_why, a.vote_required_by, a.topic_id, t.title AS topic_title, a.goal_ids, a.consent
         FROM tm_articles a LEFT JOIN topics t ON t.town_slug=a.town_slug AND t.topic_id=a.topic_id
        WHERE a.town_slug=$1 AND a.tm_key=$2 ORDER BY a.num`, [TOWN, tmKey]),
    q<TmRec & { num: number }>(
      `SELECT r.num, r.body, COALESCE(b.name, r.body_label, r.body) AS body_name, r.position, r.position_text, r.yes, r.no, r.abstain,
              r.source_kind, r.doc_id::int, r.page, to_char(r.as_of,'YYYY-MM-DD') AS as_of, r.quote, r.reasons
         FROM tm_recommendations r LEFT JOIN boards b ON b.town_slug=r.town_slug AND b.slug=r.body
        WHERE r.town_slug=$1 AND r.tm_key=$2`, [TOWN, tmKey]),
    q<TmOutcome & { num: number; seq: number }>(
      `SELECT num, seq, action, method, yes, no, abstain, threshold, declared, certified, note, next_steps, doc_id::int, page, source_kind,
              motion, motion_differs, amendments
         FROM tm_outcomes WHERE town_slug=$1 AND tm_key=$2
        ORDER BY num, certified DESC, array_position(ARRAY['transcript','editor','minutes'], source_kind) DESC, seq DESC`, [TOWN, tmKey]),
    q<TmPoint & { num: number }>(
      `SELECT x.num, x.time, v.video_id, x.name, x.role, x.speaking_as, x.as_body, b.name AS body_name, x.stance, x.motion, x.point, x.quote
         FROM tm_debate x
         LEFT JOIN boards b ON b.town_slug=x.town_slug AND b.slug=x.as_body
         LEFT JOIN LATERAL (SELECT d.meta->>'video_id' AS video_id FROM documents d
                             WHERE d.meeting_id=x.meeting_id AND d.kind='transcript' AND NOT d.meta ? 'superseded_by'
                             ORDER BY length(d.body) DESC LIMIT 1) v ON true
        WHERE x.town_slug=$1 AND x.tm_key=$2 ORDER BY x.num, x.meeting_id, x.seq`, [TOWN, tmKey]),
  ]);
  return arts.map((a) => {
    const mine = recs.filter((r) => r.num === a.num)
      .map((r) => ({ ...r, body_name: FALLBACK_NAMES[r.body] && r.body_name === r.body ? FALLBACK_NAMES[r.body] : r.body_name }))
      .sort((x, y) => SOURCE_ORDER.indexOf(x.source_kind) - SOURCE_ORDER.indexOf(y.source_kind) || (x.as_of ?? "").localeCompare(y.as_of ?? ""));
    const latest = new Map<string, TmRec>();
    for (const r of mine) latest.set(r.body, r);
    const rank = (b: string) => (BODY_ORDER.includes(b) ? BODY_ORDER.indexOf(b) : 9);
    const current = [...latest.values()].sort((x, y) => rank(x.body) - rank(y.body) || x.body_name.localeCompare(y.body_name));
    const outcome = outs.find((o) => o.num === a.num) ?? null;
    // The Moderator's ruling, as the clerk recorded it, settles which vote the article needed
    const ruled = outcome?.certified && outcome.threshold && outcome.threshold !== a.vote_required ? outcome.threshold : null;
    return {
      ...a, recs: current, history: mine, outcome,
      debate: said.filter((p) => p.num === a.num).map((p) => ({ ...p, body_name: p.body_name ?? (p.as_body ? FALLBACK_NAMES[p.as_body] ?? p.as_body : null) })),
      ...(ruled ? { vote_required: ruled as TmArticle["vote_required"],
                    vote_required_why: `The Moderator declared a ${ruled === "majority" ? "majority" : ruled.replace("_", "-")} vote (Town Clerk's minutes).` } : {}),
    };
  });
}

// ---------------- reading the rows (no database) ----------------

export const ACTION: Record<TmAction, { label: string; result: "passed" | "failed" | "postponed" | "unknown" }> = {
  passed: { label: "Passed", result: "passed" },
  passed_amended: { label: "Passed as amended", result: "passed" },
  consent: { label: "Passed on consent", result: "passed" },
  failed: { label: "Failed", result: "failed" },
  postponed_indefinitely: { label: "Postponed indefinitely", result: "postponed" },
  tabled: { label: "Tabled", result: "postponed" },
  referred: { label: "Referred back", result: "postponed" },
  passed_over: { label: "Passed over", result: "postponed" },
  withdrawn_motion: { label: "Motion withdrawn", result: "postponed" },
  unknown: { label: "Result not recorded", result: "unknown" },
};

export const POSITION: Record<Position, { label: string; glyph: "Check" | "X" | "CircleHelp" | "Minus" | "Clock" }> = {
  support: { label: "Support", glyph: "Check" },
  not_support: { label: "Not support", glyph: "X" },
  at_town_meeting: { label: "At Town Meeting", glyph: "CircleHelp" },
  no_position: { label: "No position", glyph: "Minus" },
  deferred: { label: "Deferred", glyph: "Clock" },
  other: { label: "Other", glyph: "Minus" },
};

export const SOURCE_LABEL: Record<RecSource, string> = {
  warrant: "warrant", advisory_report: "Advisory report", board_minutes: "board minutes", board_meeting: "board meeting",
  said_at_town_meeting: "at Town Meeting", editor: "editor",
};

/** Who is speaking, without a name: the role is what Simple shows. */
export function speakerRole(p: TmPoint): string {
  if (p.speaking_as === "proponent") return "Presenting the article";
  if (p.speaking_as === "board") return p.body_name ? `For the ${p.body_name}` : "Board report";
  if (p.speaking_as === "board_minority") return p.body_name ? `${p.body_name} member, own view` : "Board member, own view";
  if (p.speaking_as === "staff") return p.role ?? "Town or school staff";
  if (p.speaking_as === "resident") return "A resident";
  return p.role ?? "A speaker";
}

export const KIND_LABEL: Record<string, { label: string; icon: "Banknote" | "Construction" | "Trees" | "Landmark" | "Map" | "ScrollText" | "Scale" | "Vote" | "ListChecks" | "Users" | "FileText" }> = {
  operating_budget: { label: "Budget", icon: "Banknote" }, capital: { label: "Capital", icon: "Construction" },
  cpa: { label: "Community Preservation", icon: "Trees" }, borrowing: { label: "Borrowing", icon: "Landmark" },
  transfer: { label: "Transfer", icon: "Banknote" }, zoning_bylaw: { label: "Zoning bylaw", icon: "Map" },
  general_bylaw: { label: "Town bylaw", icon: "ScrollText" }, home_rule: { label: "Home rule petition", icon: "Scale" },
  acceptance: { label: "State law acceptance", icon: "Scale" }, ballot_question: { label: "Ballot question", icon: "Vote" },
  routine: { label: "Routine", icon: "ListChecks" }, citizen_petition: { label: "Citizen petition", icon: "Users" },
  other: { label: "Other", icon: "FileText" },
};

export const FUNDING_LABEL: Record<string, string> = {
  free_cash: "free cash", tax_levy: "taxes", borrowing: "borrowing", debt_exclusion: "borrowing outside the tax limit",
  cpa: "Community Preservation funds", stabilization: "a stabilization fund", enterprise: "the enterprise fund", other: "other funds",
};

export const NEEDS: Record<string, string> = {
  two_thirds: "Needs two thirds", four_fifths: "Needs four fifths", nine_tenths: "Needs nine tenths",
};

/** "4-1-0" from a count, or null. */
export function countText(r: { yes: number | null; no: number | null; abstain: number | null }): string | null {
  return r.yes == null || r.no == null ? null : `${r.yes}-${r.no}-${r.abstain ?? 0}`;
}

/** Did the town's vote go the way each board recommended? Only boards that said support / not support count. */
export function alignment(a: TmArticle): { body: string; body_name: string; agreed: boolean }[] {
  const res = a.outcome ? ACTION[a.outcome.action].result : "unknown";
  if (res !== "passed" && res !== "failed") return [];
  return a.recs.filter((r) => r.position === "support" || r.position === "not_support")
    .map((r) => ({ body: r.body, body_name: r.body_name, agreed: (r.position === "support") === (res === "passed") }));
}

/** Boards that split: one recommends, another recommends against. */
export function boardsSplit(a: TmArticle): boolean {
  const p = new Set(a.recs.map((r) => r.position).filter((x) => x === "support" || x === "not_support"));
  return p.size === 2;
}

/** A recommendation whose position or count changed between sources (warrant → report → floor). */
export function changes(a: TmArticle, body: string): TmRec[] {
  const rs = a.history.filter((r) => r.body === body);
  const sig = (r: TmRec) => `${r.position}|${countText(r) ?? ""}`;
  return rs.length > 1 && new Set(rs.map(sig)).size > 1 ? rs : [];
}

/** Tally for the header: how many articles passed, failed, were put off, or have no result yet. */
export function tally(articles: TmArticle[]) {
  const t = { passed: 0, failed: 0, postponed: 0, unknown: 0 };
  for (const a of articles) t[a.outcome ? ACTION[a.outcome.action].result : "unknown"]++;
  return t;
}

/** Votes needed to pass, when the count and the threshold are known: two thirds of those voting. */
export function needed(o: TmOutcome | null, required: string): number | null {
  if (!o || o.yes == null || o.no == null) return null;
  const frac = { two_thirds: 2 / 3, four_fifths: 4 / 5, nine_tenths: 9 / 10 }[(o.threshold ?? required) as string];
  return frac ? Math.ceil((o.yes + o.no) * frac) : Math.floor((o.yes + o.no) / 2) + 1;
}
