import { q } from "@/lib/db";

/** GET /api/health: 200 when the site can reach its database, else 503. For Docker and a reverse proxy. */
export async function GET() {
  const ok = await q("SELECT 1").then(() => true, () => false);
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
