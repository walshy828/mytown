import "server-only";
import { Pool, type QueryResultRow } from "pg";
import { connection } from "next/server";

const globalForPg = globalThis as unknown as { pgPool?: Pool };

/** One page runs 10-40 queries side by side: with too few connections, one slow page holds up everyone else's. */
function pool(): Pool {
  if (!globalForPg.pgPool) {
    globalForPg.pgPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 15 });
  }
  return globalForPg.pgPool;
}

/** Run a query at request time (never during prerender). */
export async function q<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  await connection();
  const res = await pool().query<T>(sql, params);
  return res.rows;
}

export const TOWN = process.env.TOWN_SLUG ?? "southborough-ma";
