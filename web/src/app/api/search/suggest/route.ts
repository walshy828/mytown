import { suggest } from "@/lib/pages";

/** GET /api/search/suggest?q=: pages, boards and topics whose name matches, for the list under the search box. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return Response.json(await suggest(q), { headers: { "Cache-Control": "private, max-age=60", "X-Robots-Tag": "noindex" } });
}
