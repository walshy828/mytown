import "server-only";
import { cache } from "react";
import { q, TOWN } from "./db";

type Src = { page: number; quote?: string };
type Section = {
  body: string | null; name: string; summary: string; pages: number[];
  staff: { name: string; role: string; kind: string; page: number }[];
  commitments: { what: string; who?: string; source?: Src }[];
  accomplishments: (string | { what?: string; text?: string })[];
  challenges: (string | { what?: string; text?: string })[];
  money: { label: string; amount_usd: number; kind: string; source?: Src }[];
};

export type Profile = {
  body: string; name: string; summary: string; pages: number[];
  people: { name: string; role: string }[];
  lead: { name: string; role: string } | null;
  commitments: string[]; accomplishments: string[]; challenges: string[];
  budget: number | null;
};

export type AnnualReport = { document_id: number; title: string; year: number; url: string; profiles: Profile[] };

const text = (x: string | { what?: string; text?: string }) => (typeof x === "string" ? x : x.what ?? x.text ?? "");
/** Who to name as a body's lead: chairs, chiefs and directors before staff, and outside partners last. */
function leadRank(role: string) {
  if (/consultant|collaborator|partner|thanked|nonprofit|volunteer|resident/i.test(role)) return 9;
  if (/\b(chair|chairperson|chief|director|superintendent|commissioner|administrator|moderator|clerk)\b/i.test(role) && !/vice/i.test(role)) return 0;
  if (/officer|coordinator|inspector|manager|agent/i.test(role)) return 2;
  return 5;
}

const SKIP = /^(town-meeting|dedication|at-a-glance)/;

/**
 * Department and board profiles from the most recent carded annual report: each body's own account of what it did,
 * who leads it, what it plans next and what's in its way. A body split across several sections or parts is merged,
 * keeping the narrative section's summary (budget-table sections only list figures).
 */
export const getLatestAnnualReport = cache(async (): Promise<AnnualReport | null> => {
  const docs = await q<{ document_id: number; title: string; url: string; period: string | null }>(
    `SELECT DISTINCT c.document_id, d.title, d.url, c.card->>'period' AS period
       FROM document_cards c JOIN documents d ON d.id = c.document_id
      WHERE c.town_slug = $1 AND d.title ILIKE 'annual report%'`, [TOWN]);
  const year = (d: (typeof docs)[number]) => Number((d.period ?? d.title).match(/20\d\d/)?.[0] ?? 0);
  const doc = docs.sort((a, b) => year(b) - year(a))[0];
  if (!doc) return null;
  const sections = await q<{ s: Section }>(
    `SELECT s FROM document_cards c CROSS JOIN LATERAL jsonb_array_elements(c.card->'sections') s
      WHERE c.document_id = $1 ORDER BY c.part`, [doc.document_id]);

  const by = new Map<string, Section[]>();
  for (const { s } of sections) {
    if (!s.body || SKIP.test(s.body)) continue;
    by.set(s.body, [...(by.get(s.body) ?? []), s]);
  }
  const narrative = (s: Section) => s.staff.length * 50 + s.commitments.length * 30 + s.accomplishments.length * 20 + s.summary.length / 10
    - (/gives no narrative|only figures|budget lines?\b/i.test(s.summary) ? 500 : 0);
  const profiles: Profile[] = [...by.entries()].map(([body, ss]) => {
    const main = [...ss].sort((a, b) => narrative(b) - narrative(a))[0];
    const people = new Map<string, string>();
    for (const s of ss) for (const p of s.staff) if (p.kind !== "org" && !people.has(p.name)) people.set(p.name, p.role);
    const totals = ss.flatMap((s) => s.money).filter((m) => /total/i.test(m.label) && m.kind === "appropriation" && m.amount_usd > 0);
    const ppl = [...people.entries()].map(([name, role]) => ({ name, role })).sort((a, b) => leadRank(a.role) - leadRank(b.role));
    return {
      body, name: main.name, lead: ppl[0] && leadRank(ppl[0].role) < 9 ? ppl[0] : null, summary: main.summary,
      pages: [...new Set(ss.flatMap((s) => s.pages))].sort((a, b) => a - b),
      people: ppl,
      commitments: ss.flatMap((s) => s.commitments.map((c) => c.what)).filter(Boolean),
      accomplishments: ss.flatMap((s) => s.accomplishments.map(text)).filter(Boolean),
      challenges: ss.flatMap((s) => s.challenges.map(text)).filter(Boolean),
      // A "total" under $10K is a sub-line read as a total (e.g. a school stipend), not the body's budget.
      budget: totals.length && Math.max(...totals.map((m) => m.amount_usd)) >= 10_000 ? Math.max(...totals.map((m) => m.amount_usd)) : null,
    };
  }).filter((p) => p.people.length > 0 || p.accomplishments.length > 0 || p.commitments.length > 0)
    .sort((a, b) => (b.budget ?? 0) - (a.budget ?? 0) || a.name.localeCompare(b.name));

  return { document_id: doc.document_id, title: doc.title, year: year(doc), url: doc.url, profiles };
});

export async function getBoardCounts() {
  return q<{ total: number; main: number }>(
    "SELECT count(*)::int AS total, count(*) FILTER (WHERE priority <= 1)::int AS main FROM boards WHERE town_slug=$1", [TOWN]);
}

export type RosterMember = { name: string; role: string | null; is_chair: boolean; email: string | null };
export type Roster = {
  board: string; members: RosterMember[]; chair: RosterMember | null;
  group_email: string | null; office_email: string | null; as_of: string; url: string | null;
};

/**
 * Who sits on each board now, read from the town's own board page (worker adapter `board_roster`). The annual report
 * names whoever chaired in the report year, so where a roster exists it wins for "who leads this board".
 * Keyed by board slug, which is also the department id on the government pages.
 */
export const getRosters = cache(async (): Promise<Map<string, Roster>> => {
  const out = new Map<string, Roster>();
  try {
    const rows = await q<{ slug: string; kind: string; name: string; role: string | null; is_chair: boolean; email: string | null; last_seen: string; source_url: string | null }>(
      `SELECT b.slug, m.kind, m.name, m.role, m.is_chair, m.email, m.last_seen::text, m.source_url
         FROM board_members m JOIN boards b ON b.id = m.board_id
        WHERE m.town_slug = $1 AND m.current ORDER BY b.slug, m.position`, [TOWN]);
    for (const r of rows) {
      const x = out.get(r.slug) ?? { board: r.slug, members: [], chair: null, group_email: null, office_email: null, as_of: r.last_seen, url: r.source_url };
      if (r.kind === "member") {
        const m = { name: r.name, role: r.role, is_chair: r.is_chair, email: r.email };
        x.members.push(m);
        if (r.is_chair) x.chair = m;
      } else if (r.kind === "group") x.group_email = r.email;
      else if (r.kind === "office") x.office_email = r.email;
      if (r.last_seen > x.as_of) x.as_of = r.last_seen;
      out.set(r.slug, x);
    }
  } catch { /* table not migrated yet: fall back to the annual report */ }
  return out;
});

/** "Andrew R. Dennington, II" → "Andrew R. Dennington" for the lines that name a lead. */
export const plainName = (n: string) => n.replace(/,?\s+(II|III|IV|Jr\.?|Sr\.?)$/i, "").replace(/\s+/g, " ").trim();
