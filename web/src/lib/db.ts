import "server-only";
import { Pool, type QueryResultRow } from "pg";
import { connection } from "next/server";

const globalForPg = globalThis as unknown as { pgPool?: Pool };

/** One page runs 10-40 queries side by side: with too few connections, one slow page holds up everyone else's. */
function pool(): Pool {
  if (!globalForPg.pgPool) {
    globalForPg.pgPool = new Pool({
      connectionString: process.env.DATABASE_URL, max: 15,
      connectionTimeoutMillis: 10_000,   // fail a page instead of hanging it when the database is down or full
      statement_timeout: 20_000,         // no reader's request may hold a connection longer than this
    });
    // An idle connection dropped by the server (a restart) would otherwise end the whole web process.
    globalForPg.pgPool.on("error", (e) => console.error("database connection lost:", e.message));
  }
  return globalForPg.pgPool;
}

/** Postgres text can't hold a NUL byte; one in an address (?q=%00) is dropped rather than failing the query. */
const clean = (v: unknown) => (typeof v === "string" ? v.replaceAll("\0", "") : v);

/** An id from an address, or null when it isn't one the database could hold (integer columns). */
export const dbId = (v: string): number | null => (/^\d{1,10}$/.test(v) && Number(v) <= 2_147_483_647 ? Number(v) : null);

/** Run a query outside a page render (src/proxy.ts), where connection() isn't available. */
export async function rawQuery<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool().query<T>(sql, params.map(clean))).rows;
}

/** Run a query at request time (never during prerender). */
export async function q<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  await connection();
  return rawQuery<T>(sql, params);
}

export const TOWN = process.env.TOWN_SLUG ?? "southborough-ma";
