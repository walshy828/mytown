import "server-only";
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import { q, TOWN } from "./db";
import { BOARD_NAMES } from "./board-names";
import { finalSay, isRoutine, normName, type FinalSay, type NamedBody } from "./final-say";
import { getBodyHistory } from "./history";
import { DEPARTMENTS } from "./org";
import { getRoster, type Seat } from "./roster";

/**
 * Board pages (/boards, /boards/<slug>; docs/boards-design.md). Why each board exists and what it does in practice come
 * from towns/<slug>/boards/*.yaml (built into content/government/boards.json by `python -m towndigest.board_profiles
 * --build`); seats, meetings and decision counts are live.
 */
export type Cite = { href: string; label: string; quote?: string; supports: string[] };
export type Charter = {
  by: "agent" | "human"; as_of?: string;
  kind: "standing" | "ad_hoc" | "regional" | "state" | "office" | "subcommittee" | "joint" | null;
  selection: "elected" | "appointed" | "mixed" | "ex_officio" | null;
  appointed_by?: string[]; seats?: number | null; term_years?: number | null;
  basis: "mgl" | "bylaw" | "town_meeting" | "select_board" | "state" | "intermunicipal" | "unknown";
  law?: string | null; established?: string | null; charge?: string | null;
  powers: "decides" | "recommends" | "advises" | "manages" | "mixed" | "unknown";
  decides?: string[]; recommends_to?: string[]; ends?: string | null; cites: Cite[];
};
export type Outcome = { date: string; what: string; kind: string; ref: string };
export type Profile = { by: "agent" | "human"; as_of?: string; summary: string; focus: string[]; pattern: string; outcomes: Outcome[]; good_to_know?: string[] };
export type BoardDef = {
  slug: string; name: string; area: string; roster_names: string[]; meeting_boards: string[];
  history: string | null; parent: string | null; /** Its place among the key boards (`key:` in the board file), else null. */ key?: number | null; charter: Charter | null; profile: Profile | null;
};

const FILE = path.join(process.cwd(), "content", "government", "boards.json");
const load = cache((): BoardDef[] => {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")).boards; } catch { return []; }
});
export const getBoardDefs = load;
export const getBoardDef = (slug: string) => load().find((b) => b.slug === slug) ?? null;

/**
 * Board definitions with the agent-written charter and profile from the database (`board_sections`, migration 0053),
 * so a refresh shows without a rebuild. A section an editor wrote in the board file (`by: human`) always wins; a board
 * with no database row keeps what the built file has. Use these wherever a charter or profile is shown.
 */
export const getBoardDefsLive = cache(async (): Promise<BoardDef[]> => {
  const rows = await q<{ slug: string; section: "charter" | "profile"; view: Charter | Profile }>(
    "SELECT slug, section, view FROM board_sections WHERE town_slug=$1", [TOWN]).catch(() => []);
  const live = new Map(rows.map((r) => [`${r.slug}:${r.section}`, r.view]));
  return load().map((d) => ({
    ...d,
    charter: d.charter?.by === "human" ? d.charter : (live.get(`${d.slug}:charter`) as Charter | undefined) ?? d.charter,
    profile: d.profile?.by === "human" ? d.profile : (live.get(`${d.slug}:profile`) as Profile | undefined) ?? d.profile,
  }));
});
export const getBoardDefLive = async (slug: string) => (await getBoardDefsLive()).find((b) => b.slug === slug) ?? null;
/** The boards that get a tile on /boards and a line in the Boards menu, in order. */
export const getKeyBoards = () => load().filter((b) => b.key).sort((a, b) => a.key! - b.key!);
/** The board page for a meeting board slug (meetings.board → its page), e.g. golf-committee → golf-course-committee. */
export function boardPageFor(meetingBoard: string | null | undefined): string | null {
  if (!meetingBoard) return null;
  const b = load().find((x) => x.slug === meetingBoard || x.meeting_boards.includes(meetingBoard));
  return b ? `/boards/${b.slug}` : null;
}
/** The board page for a Town Clerk roster heading. */
export function boardPageForRoster(name: string): string | null {
  const b = load().find((x) => x.roster_names.includes(name));
  return b ? `/boards/${b.slug}` : null;
}

/** Annual-report names that are a department first, whatever board oversees them: they keep a page of their own. */
const DEPARTMENT_IDS = new Set([...DEPARTMENTS.map((t) => t.history), "schools"]);
export const isDepartment = (historyId: string) => DEPARTMENT_IDS.has(historyId);
/**
 * Where a name from the annual reports, or a board slug, is written up: a board's own page, else the department's.
 * next.config.ts sends the old /government/<board> addresses the same way.
 */
export function bodyHref(id: string): string | null {
  const b = load().find((x) => x.history === id || x.slug === id);
  if (getBodyHistory(id) && (!b || isDepartment(id))) return `/government/${id}`;
  return b ? `/boards/${b.slug}` : null;
}

export const AREAS: { id: string; title: string; sub: string }[] = [
  { id: "government", title: "Running the town", sub: "The Select Board, elections, town offices and how the town works." },
  { id: "budget", title: "Money", sub: "Budget review, capital planning, property values and trust funds." },
  { id: "schools", title: "Schools", sub: "The K-8 and regional school committees, their subcommittees and the building project." },
  { id: "development", title: "Land use and housing", sub: "Zoning, permits, housing, planning and regional bodies." },
  { id: "open-space", title: "Open space and land", sub: "Wetlands, conservation land, trails, community preservation, the golf course and cemetery." },
  { id: "community", title: "Health and community", sub: "Health, seniors, youth, the library, recreation, history and the arts." },
];

export const KIND_LABEL: Record<NonNullable<Charter["kind"]>, string> = {
  standing: "Standing", ad_hoc: "Ad hoc (set up for one job)", regional: "Regional (shared with other towns)",
  state: "State-run", office: "Elected or appointed office", subcommittee: "Subcommittee", joint: "Joint meeting",
};
export const POWERS_LABEL: Record<Charter["powers"], { word: string; means: string }> = {
  decides: { word: "Decides", means: "Has the final say on what it oversees: permits, licenses, its own budget or grants." },
  recommends: { word: "Recommends", means: "Studies and advises; Town Meeting or another board makes the decision." },
  advises: { word: "Advises", means: "Gives advice when asked; it doesn't make or recommend binding decisions." },
  manages: { word: "Manages", means: "Runs a program, land or a building day to day." },
  mixed: { word: "Decides and recommends", means: "Decides some things itself and recommends others to Town Meeting or another board." },
  unknown: { word: "Powers not in the record", means: "The documents we hold don't say what this body can decide." },
};
export const BASIS_LABEL: Record<Charter["basis"], string> = {
  mgl: "Massachusetts General Laws", bylaw: "Town bylaw", town_meeting: "Town Meeting vote", select_board: "Select Board charge",
  state: "State law or agency", intermunicipal: "Agreement between towns", unknown: "Not in the record we hold",
};
const BODY_WORDS: Record<string, string> = {
  "select-board": "the Select Board", moderator: "the Town Moderator", "town-administrator": "the Town Administrator",
  "town-meeting": "Town Meeting", governor: "the Governor", state: "the state", voters: "the voters",
};
/** "planning-board" → "the Planning Board" (board slugs read through the registry). */
export function bodyWords(slug: string): string {
  if (BODY_WORDS[slug]) return BODY_WORDS[slug];
  const b = getBoardDef(slug);
  return b ? `the ${b.name}` : slug.replace(/-/g, " ");
}

// ---------------- seats ----------------

export type RosterSeat = Seat & { board_name: string; elected: boolean };
/** Latest Town Clerk roster seats for every board heading (the same roster as `getRoster`, as one list). */
export async function getRosterSeats(): Promise<{ as_of: string | null; seats: RosterSeat[] }> {
  const r = await getRoster();
  return { as_of: r?.as_of ?? null, seats: (r?.boards ?? []).flatMap((b) => b.seats.map((s) => ({ ...s, board_name: b.name, elected: b.elected }))) };
}

/**
 * Who fills the seats, read off the roster's seat titles ("Select Board Appt.", "Planning Board Rep.",
 * "Ex-Officio - Town Treasurer", "State Appointee") when the charter doesn't say.
 */
export function seatSources(seats: RosterSeat[]): { label: string; n: number }[] {
  const c = new Map<string, number>();
  for (const s of seats) {
    const t = `${s.title ?? ""} ${s.role ?? ""}`;
    const label = /ex.?officio/i.test(t) ? "Ex officio (by job)"
      : /state appointee/i.test(t) ? "State appointee"
      : /select board app/i.test(t) ? "Select Board appointee"
      : /planning board app/i.test(t) ? "Planning Board appointee"
      : /school comm\.? app/i.test(t) ? "School Committee appointee"
      : /library app/i.test(t) ? "Library Trustees appointee"
      : /\brep\b\.?/i.test(t) ? "Another board's representative"
      : null;
    if (label) c.set(label, (c.get(label) ?? 0) + 1);
  }
  return [...c.entries()].map(([label, n]) => ({ label, n }));
}

export type Selection = { key: "elected" | "appointed" | "mixed" | "ex_officio" | "unknown"; label: string; by: string | null };
/** How the seats are filled: the charter first, then the roster's ELECTED mark and seat titles. */
export function selectionOf(def: BoardDef, seats: RosterSeat[]): Selection {
  const c = def.charter;
  const by = c?.appointed_by?.length ? c.appointed_by.map(bodyWords).join(" and ") : null;
  const key = c?.selection ?? (seats.length ? (seats[0].elected ? "elected" : "appointed") : null);
  if (key === "elected") return { key, label: "Elected by voters", by: null };
  if (key === "appointed") return { key, label: by ? `Appointed by ${by}` : "Appointed", by };
  if (key === "mixed") return { key, label: by ? `Mixed: some seats appointed by ${by}` : "Mixed seats", by };
  if (key === "ex_officio") return { key, label: "Ex officio (members serve by their job)", by };
  return { key: "unknown", label: "How seats are filled isn't in the record yet", by: null };
}

// ---------------- meetings and decisions ----------------

export type BoardMeeting = {
  id: number; date: string; status: string; headline: string | null; summarized: boolean; agenda: boolean;
  /** Held together with another board, whose meeting has the video and the summary. */ joint: { meeting: number; board: string } | null;
};
/** One meeting-summary item, as the board's page lists it. */
export type BoardItem = { meeting: number; date: string; idx: number; title: string; status: string | null; outcome: string | null; vote: string | null };
/** A body that makes the final decision on things this board took up, with those items newest first. */
export type Decider = FinalSay & { href: string | null; n: number; items: BoardItem[] };
export type BoardActivity = {
  upcoming: BoardMeeting[]; recent: BoardMeeting[]; total: number; summarized: number; first: string | null;
  items: number; voted: number; discussed: number; deferred: number;
  /** Who decides what it doesn't, most items first. */ deciders: Decider[];
  topics: { topic_id: string; title: string; n: number }[];
  /** Topics it took up in the last six months, most items first. */ lately: string[];
  /** Its votes, newest first, housekeeping left out. */ votes: BoardItem[];
  /** The newest summarized meetings with what came out of each. */ latest: { meeting: BoardMeeting; items: BoardItem[] }[];
  perYear: { year: number; n: number }[];
  /** Dates of every summarized meeting, newest first (for "N since the profile was written"). */
  summarizedDates: string[];
};

export type JointMeeting = { meeting_id: number; board: string; held_with: number; held_with_board: string };
/**
 * Meetings two boards held together, whose one video and summary sit under the other board (view `joint_meetings`,
 * migration 0071). Empty on a database that doesn't have the view yet.
 */
export const getJointMeetings = cache(async (): Promise<JointMeeting[]> =>
  q<JointMeeting>("SELECT meeting_id, board, held_with, held_with_board FROM joint_meetings WHERE town_slug=$1", [TOWN]).catch(() => []));

const DECIDER_ITEMS = 6;

export const getBoardActivity = cache(async (slug: string): Promise<BoardActivity> => {
  const def = getBoardDef(slug);
  const boards = def?.meeting_boards ?? [];
  const out: BoardActivity = { upcoming: [], recent: [], total: 0, summarized: 0, first: null, items: 0, voted: 0, discussed: 0, deferred: 0, deciders: [], topics: [], lately: [], votes: [], latest: [], perYear: [], summarizedDates: [] };
  if (!def || !boards.length) return out;
  const joint = new Map((await getJointMeetings()).filter((j) => boards.includes(j.board)).map((j) => [j.meeting_id, j]));
  const meetings = await q<Omit<BoardMeeting, "joint"> & { summary: { items?: Record<string, unknown>[] } | null }>(
    `SELECT m.id, to_char(m.meeting_date,'YYYY-MM-DD') AS date, m.status,
            COALESCE(s.summary->>'news_headline', s.summary->>'headline') AS headline, s.meeting_id IS NOT NULL AS summarized,
            EXISTS (SELECT 1 FROM documents d WHERE d.meeting_id = m.id AND d.kind IN ('agenda','packet')) AS agenda,
            s.summary
       FROM meetings m JOIN boards b ON b.id = m.board_id
       LEFT JOIN jsonb_to_recordset($3::jsonb) AS j(meeting_id int, held_with int) ON j.meeting_id = m.id
       LEFT JOIN meeting_summaries s ON s.meeting_id = COALESCE(j.held_with, m.id)
      WHERE m.town_slug = $1 AND b.slug = ANY($2) ORDER BY m.meeting_date DESC`, [TOWN, boards, JSON.stringify([...joint.values()])]);
  const today = new Date().toISOString().slice(0, 10);
  const since = new Date(Date.now() - 183 * 86_400_000).toISOString().slice(0, 10);
  const bodies: NamedBody[] = load().map((d) => ({ slug: d.slug, name: d.name,
    names: [d.name, d.name.replace(/^Southborough /, ""), ...d.roster_names, ...(BOARD_NAMES[d.slug] ?? [])] }));
  // "School Committee" is also a nickname of the regional one; the town's own keeps the plain name.
  const k8 = bodies.find((b) => b.slug === "school-committee");
  if (k8) for (const b of bodies) if (b !== k8) b.names = b.names.filter((n) => normName(n) !== "school committee");
  const deciders = new Map<string, Decider>(), topics = new Map<string, number>(), recent = new Map<string, number>(), years = new Map<number, number>();
  for (const m of meetings) {
    const j = joint.get(m.id);
    const row: BoardMeeting = { id: m.id, date: m.date, status: m.status, headline: m.headline, summarized: m.summarized, agenda: m.agenda,
      joint: j ? { meeting: j.held_with, board: getBoardDef(j.held_with_board)?.name ?? j.held_with_board } : null };
    if (m.status !== "canceled") {
      out.total++;
      if (m.date >= today) out.upcoming.unshift(row);
      else { out.recent.push(row); years.set(+m.date.slice(0, 4), (years.get(+m.date.slice(0, 4)) ?? 0) + 1); }
    }
    if (m.summarized) { out.summarized++; out.summarizedDates.push(m.date); }
    out.first = m.date;
    const list: BoardItem[] = [];
    (m.summary?.items ?? []).forEach((it, idx) => {
      if (it.editor_removed) return;
      const d = (it.decision ?? {}) as { status?: string; outcome?: string; vote?: string; decided_by_body?: string };
      const item: BoardItem = { meeting: j?.held_with ?? m.id, date: m.date, idx, title: String(it.title ?? ""), status: d.status ?? null, outcome: d.outcome ?? null, vote: d.vote ?? null };
      const routine = isRoutine(item.title);
      out.items++;
      if (!routine) list.push(item);
      if (d.status === "voted") {
        out.voted++;
        if (out.votes.length < 12 && !routine) out.votes.push(item);
      } else if (d.status === "discussed") out.discussed++;
      else if (d.status === "deferred") out.deferred++;
      if (d.decided_by_body) {
        const f = finalSay(d.decided_by_body, def.slug, bodies);
        if (f.kind !== "own") {
          const x = deciders.get(f.key) ?? { ...f, href: f.kind === "board" ? `/boards/${f.key}` : f.kind === "town-meeting" ? "/town-meeting" : null, n: 0, items: [] };
          x.n++;
          if (x.items.length < DECIDER_ITEMS) x.items.push(item);
          deciders.set(f.key, x);
        }
      }
      if (typeof it.topic_id === "string" && it.topic_id) {
        topics.set(it.topic_id, (topics.get(it.topic_id) ?? 0) + 1);
        if (m.date >= since) recent.set(it.topic_id, (recent.get(it.topic_id) ?? 0) + 1);
      }
    });
    if (m.summarized && m.status !== "canceled" && m.date <= today && out.latest.length < 3) out.latest.push({ meeting: row, items: list });
  }
  out.upcoming = out.upcoming.slice(0, 4);
  out.recent = out.recent.slice(0, 8);
  out.deciders = [...deciders.values()].sort((a, b) => b.n - a.n);
  out.lately = [...recent.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  out.perYear = [...years.entries()].map(([year, n]) => ({ year, n })).sort((a, b) => a.year - b.year);
  const top = [...topics.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (top.length) {
    const t = await q<{ topic_id: string; title: string }>(
      "SELECT topic_id, title FROM topics WHERE town_slug=$1 AND topic_id = ANY($2) AND status <> 'merged'", [TOWN, top.map((x) => x[0])]);
    const title = new Map(t.map((r) => [r.topic_id, r.title]));
    out.topics = top.filter(([id]) => title.has(id)).map(([topic_id, n]) => ({ topic_id, title: title.get(topic_id)!, n }));
  }
  return out;
});

// ---------------- the charge document ----------------

export type ChargeDoc = { id: number; title: string; url: string; pages: number | null };
/** The board's own charge, when the town posts it as a file: a document with "charge" and the board's name in its title. The newest one wins. */
export async function getChargeDoc(def: BoardDef): Promise<ChargeDoc | null> {
  const rows = await q<ChargeDoc & { sort: number | null }>(
    `SELECT d.id::int, d.title, d.url, (d.meta->>'page_count')::int AS pages, substring(d.url from 'View/([0-9]+)')::int AS sort
       FROM documents d WHERE d.town_slug=$1 AND d.kind='catalog_doc' AND d.title ~* '(^|[^a-z])charge([^a-z]|$)'`, [TOWN]);
  const names = [def.name, ...def.roster_names].map((n) => normName(n).replace(/^southborough /, "")).filter((n) => n.includes(" "));
  // The town's file numbers only go up, so the highest is the latest version it posted.
  const mine = rows.filter((r) => names.some((n) => ` ${normName(r.title)} `.includes(` ${n} `))).sort((a, b) => (b.sort ?? 0) - (a.sort ?? 0));
  return mine[0] ? { id: mine[0].id, title: mine[0].title, url: mine[0].url, pages: mine[0].pages } : null;
}

/** For the list page: last and next meeting per meeting board slug. */
export const getMeetingDates = cache(async () => {
  const rows = await q<{ slug: string; last: string | null; next: string | null; n: number }>(
    `SELECT b.slug, to_char(max(m.meeting_date) FILTER (WHERE m.meeting_date < current_date),'YYYY-MM-DD') AS last,
            to_char(min(m.meeting_date) FILTER (WHERE m.meeting_date >= current_date),'YYYY-MM-DD') AS next,
            count(*) FILTER (WHERE m.meeting_date >= current_date - 365)::int AS n
       FROM meetings m JOIN boards b ON b.id = m.board_id WHERE m.town_slug=$1 AND m.status <> 'canceled' GROUP BY b.slug`, [TOWN]);
  return new Map(rows.map((r) => [r.slug, r]));
});

/** Last and next posted meeting of each board page: a board can have several meeting slugs (golf-committee, golf-course-committee). */
export const getBoardDates = cache(async () => {
  const dates = await getMeetingDates();
  return new Map(load().map((d) => {
    const mine = d.meeting_boards.map((s) => dates.get(s)).filter((x) => !!x);
    return [d.slug, {
      last: mine.map((m) => m.last).filter((x) => !!x).sort().at(-1) ?? null,
      next: mine.map((m) => m.next).filter((x) => !!x).sort()[0] ?? null,
      n: mine.reduce((a, m) => a + m.n, 0),
    }] as const;
  }));
});

// ---------------- members over time ----------------

export type ServiceRow = { name: string; years: Map<number, string>; now: boolean; role: string | null };
/** Within one board, first initial + surname: "Debbie DeMuria" and "Deborah A. DeMuria" are one person. */
const key = (n: string) => {
  const w = n.toLowerCase().replace(/,?\s+(ii|iii|iv|jr\.?|sr\.?)$/i, "").replace(/\b[a-z]\.\s*/g, "").replace(/[^a-z ]/g, "").split(/\s+/).filter(Boolean);
  return w.length < 2 ? "" : `${w[0][0]} ${w.at(-1)}`;
};
const STAFF_ONLY = /consultant|partner|collaborator|thanked|volunteer|resident|nonprofit|vendor|engineer|attorney|counsel|firm|\btown planner|director|administrator|coordinator|secretary|\bstaff|assistant|agent\b|superintendent|inspector|recording/i;

/**
 * Who served when: names in the board's annual-report sections year by year (2013–), plus the current roster.
 * A name counts for a year if that year's report names them; it is a record of who the reports mention, not of terms.
 */
export function serviceHistory(def: BoardDef, seats: RosterSeat[], rosterYear: number | null): { rows: ServiceRow[]; years: number[] } {
  const h = def.history ? getBodyHistory(def.history) : null;
  const rows = new Map<string, ServiceRow>();
  const add = (name: string, year: number, role: string, now = false) => {
    const k = key(name);
    if (!k) return;
    const r = rows.get(k) ?? { name: name.replace(/,?\s+(II|III|IV|Jr\.?|Sr\.?)$/i, "").trim(), years: new Map(), now: false, role: null };
    if (!r.years.has(year)) r.years.set(year, role);
    if (now) { r.now = true; r.role = role; r.name = name; }
    rows.set(k, r);
  };
  // Offices (Town Clerk, Moderator) are one person's job, so their staff-sounding titles stay.
  const office = def.charter?.kind === "office";
  for (const y of h?.timeline ?? []) for (const s of y.staff) if (office || !STAFF_ONLY.test(s.role) || /member|chair/i.test(s.role)) add(s.name, y.year, s.role);
  if (rosterYear) for (const s of seats) if (!s.vacant) add([s.first_name, s.last_name].filter(Boolean).join(" "), rosterYear, s.role ?? s.title ?? "Member", true);
  const years = [...new Set([...(h?.years ?? []), ...(rosterYear ? [rosterYear] : [])])].sort((a, b) => a - b);
  const sorted = [...rows.values()].sort((a, b) => Number(b.now) - Number(a.now) || Math.max(...b.years.keys()) - Math.max(...a.years.keys()) || b.years.size - a.years.size);
  return { rows: sorted, years };
}

/** The Select Board's own goals document for the newest year (towns/<slug>/goals.yaml), to link from its page. */
export async function getBoardGoalsDoc(slug: string): Promise<{ title: string; url: string } | null> {
  if (slug !== "select-board") return null;
  const rows = await q<{ title: string; url: string }>(
    `SELECT title, source_url AS url FROM goal_plans WHERE town_slug=$1 AND source_url IS NOT NULL
      ORDER BY fiscal_year DESC NULLS LAST LIMIT 1`, [TOWN]);
  return rows[0] ?? null;
}
