import "server-only";
import { q, TOWN } from "./db";
import type { Prop25Vote } from "./databank";

/** Every ballot question on going past the Proposition 2½ limit, newest first (DLS Municipal Databank). */
export async function getProp25Votes(): Promise<Prop25Vote[]> {
  return q<{ id: number; kind: Prop25Vote["kind"]; fiscal_year: number | null; vote_date: string; description: string; department: string | null; won: boolean; yes: number | null; no: number | null; amount: string | null }>(
    `SELECT id, kind, fiscal_year, to_char(vote_date, 'YYYY-MM-DD') AS vote_date, description, department, won, yes, no, amount::text
       FROM prop25_votes WHERE town_slug=$1 ORDER BY vote_date DESC, id DESC`,
    [TOWN],
  ).then((rows) => rows.map((r) => ({ ...r, amount: r.amount === null ? null : Number(r.amount) }))).catch(() => []);
}
