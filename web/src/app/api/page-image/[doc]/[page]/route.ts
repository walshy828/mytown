import { q } from "@/lib/db";

/**
 * A picture of one PDF page that an editor picked for a slides block (worker/towndigest/page_images.py renders and
 * stores it). Only stored pages are served; this never renders anything on request.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/page-image/[doc]/[page]">) {
  const { doc, page } = await ctx.params;
  if (!/^\d+$/.test(doc) || !/^\d+$/.test(page)) return new Response("Not found", { status: 404 });
  const [row] = await q<{ mime: string; bytes: Buffer }>(
    "SELECT mime, bytes FROM page_images WHERE document_id=$1 AND page=$2", [Number(doc), Number(page)]);
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.bytes), {
    headers: { "content-type": row.mime, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" },
  });
}
