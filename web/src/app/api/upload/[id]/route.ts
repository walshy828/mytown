import { getEditor } from "@/lib/auth";
import { q, TOWN } from "@/lib/db";

/**
 * A picture an editor uploaded (worker/towndigest/uploads.py: PNG, JPEG or WebP, checked by its header when stored).
 * A topic picture still waiting for review, or declined, is for signed-in editors only.
 * Served with its stored type, no sniffing and a CSP that lets nothing run, should a browser try.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/upload/[id]">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return new Response("Not found", { status: 404 });
  const [row] = await q<{ mime: string; bytes: Buffer; held: boolean }>(
    `SELECT mime, bytes, EXISTS (SELECT 1 FROM topic_pictures p WHERE p.upload_id=u.id)
        AND NOT EXISTS (SELECT 1 FROM topic_pictures p WHERE p.upload_id=u.id AND p.status='approved')
        AND NOT EXISTS (SELECT 1 FROM editor_content c WHERE c.kind='image' AND c.data->>'upload_id'=u.id::text AND c.archived_at IS NULL) AS held
       FROM uploads u WHERE town_slug=$1 AND id=$2`, [TOWN, Number(id)]);
  if (!row) return new Response("Not found", { status: 404 });
  if (row.held && !(await getEditor())) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.bytes), {
    headers: {
      "content-type": row.mime, "cache-control": row.held ? "private, no-store" : "public, max-age=31536000, immutable", "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
