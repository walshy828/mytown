import { q, TOWN } from "@/lib/db";

/**
 * /source?url=<town file>&page=N[&n=…&q=…&from=…]: open a cited file in the site's reader when we hold its text,
 * so the page jump and the highlight work on every device (Drive ignores #page=, and so does iOS Safari on PDFs).
 * Otherwise send the reader to the original at that page. Only files we know of, or the town's own hosts, are
 * passed on, so this can't be used as an open redirect.
 */
const HOSTS = [/(^|\.)southboroughma\.gov$/, /^drive\.google\.com$/, /^docs\.google\.com$/, /(^|\.)mysouthborough\.com$/,
  /(^|\.)nsboro\.k12\.ma\.us$/, /(^|\.)mass\.gov$/, /(^|\.)youtube\.com$/, /^youtu\.be$/, /(^|\.)census\.gov$/];

const driveId = (u: string) => u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]{20,})/)?.[1] ?? null;

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const raw = sp.get("url") ?? "";
  const page = Number(sp.get("page")) || null;
  let target: URL;
  try { target = new URL(raw); } catch { return new Response("Not a link", { status: 400 }); }
  if (!/^https?:$/.test(target.protocol)) return new Response("Not a link", { status: 400 });
  const bare = raw.split("#")[0];
  const id = driveId(bare);
  const [doc] = await q<{ id: number }>(
    `SELECT id FROM documents
      WHERE town_slug = $1 AND coalesce(body, '') <> ''
        AND (url = $2 OR ($3::text IS NOT NULL AND url LIKE '%' || $3 || '%'))
      ORDER BY (url = $2) DESC, id DESC LIMIT 1`, [TOWN, bare, id]);
  if (doc) {
    const u = new URLSearchParams();
    if (page) u.set("page", String(page));
    for (const k of ["n", "q", "from"]) { const v = sp.get(k); if (v) u.set(k, v); }
    const mark = sp.get("n") || sp.get("q") ? "#hl" : "";
    return new Response(null, { status: 307, headers: { Location: `/documents/${doc.id}${u.size ? `?${u}` : ""}${mark}` } });
  }
  const known = HOSTS.some((h) => h.test(target.hostname))
    || (await q(`SELECT 1 FROM doc_catalog WHERE town_slug = $1 AND url = $2 LIMIT 1`, [TOWN, bare])).length > 0;
  if (!known) return new Response("Unknown source", { status: 404 });
  const pdf = /\.pdf$/i.test(target.pathname);
  return new Response(null, { status: 307, headers: { Location: page && pdf ? `${bare}#page=${page}` : bare } });
}
