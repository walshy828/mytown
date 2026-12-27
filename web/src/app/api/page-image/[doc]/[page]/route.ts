import { dbId, q } from "@/lib/db";
import { pictureBytes } from "@/lib/page-pictures";

/**
 * A picture of one PDF page: a slide an editor picked (stored in page_images), else the reader's picture from the
 * worker (a page image kept at extraction, or drawn from a kept PDF). Never fetches from the town site.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/page-image/[doc]/[page]">) {
  const params = await ctx.params;
  const doc = dbId(params.doc), page = dbId(params.page);
  if (doc == null || page == null) return new Response("Not found", { status: 404 });
  const [row] = await q<{ mime: string; bytes: Buffer }>(
    "SELECT mime, bytes FROM page_images WHERE document_id=$1 AND page=$2", [doc, page]);
  const body = row ? new Uint8Array(row.bytes) : await pictureBytes(doc, page);
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(body, {
    headers: { "content-type": row?.mime ?? "image/jpeg", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" },
  });
}
