import { q, TOWN } from "@/lib/db";

/**
 * A picture an editor uploaded (worker/towndigest/uploads.py: PNG, JPEG or WebP, checked by its header when stored).
 * Served with its stored type, no sniffing and a CSP that lets nothing run, should a browser try.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/upload/[id]">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return new Response("Not found", { status: 404 });
  const [row] = await q<{ mime: string; bytes: Buffer }>(
    "SELECT mime, bytes FROM uploads WHERE town_slug=$1 AND id=$2", [TOWN, Number(id)]);
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.bytes), {
    headers: {
      "content-type": row.mime, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
