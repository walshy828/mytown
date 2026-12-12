import { getSchoolsPlan } from "@/lib/schools";
import { getSchoolFive } from "@/lib/school-news";
import { FOLLOWABLE_SCHOOLS } from "@/lib/view";
import { FIVE_SLOT } from "@/lib/visual";

/**
 * GET /schools/feed/<school>: an RSS feed of the school's weekly Five, one entry per week (the latest Five; the
 * entry id is the week, so a reader app shows it once and again only when next week's is built).
 * No student data: the same lines the school page shows, each linking to the quoted passage.
 */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pageFor = (id: string) => (id === "algonquin" ? "/schools/algonquin" : `/schools/${id}`);

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(FOLLOWABLE_SCHOOLS as readonly string[]).includes(id)) return new Response("Not found", { status: 404 });
  const school = getSchoolsPlan()?.schools.find((s) => s.id === id);
  const name = school?.short ?? id;
  // links must be absolute in a feed: the configured site address, else the address this request came in on
  const base = (process.env.WEB_URL || new URL(request.url).origin).replace(/\/$/, "");
  const page = `${base}${pageFor(id)}`;
  const five = await getSchoolFive(id);
  const items: string[] = [];
  if (five) {
    const lines = five.items.map((it) => {
      const href = "item_id" in it.source
        ? `${base}/documents/${it.source.document_id}?q=${encodeURIComponent(it.source.quote.slice(0, 300))}#hl`
        : `${base}/topics/${it.source.topic_id}`;
      return `<li><strong>${esc(FIVE_SLOT[it.slot])}:</strong> ${esc(it.text)} <a href="${esc(href)}">Source</a></li>`;
    });
    const notes = five.notes.map((n) => `<p><em>${esc(n)}</em></p>`).join("");
    const week = new Date(`${five.week_start}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    items.push(`<item>
  <title>${esc(`The ${name} Five, week of ${week}`)}</title>
  <link>${esc(`${page}#this-week`)}</link>
  <guid isPermaLink="false">${esc(`school-five:${id}:${five.week_start}`)}</guid>
  <pubDate>${new Date(`${five.week_start}T07:00:00-05:00`).toUTCString()}</pubDate>
  <description>${esc(`${lines.length ? `<ul>${lines.join("")}</ul>` : "<p>Nothing new this week.</p>"}${notes}`)}</description>
</item>`);
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>${esc(`The ${name} Five`)}</title>
  <link>${esc(page)}</link>
  <description>${esc(`Five lines a week from ${name}'s newsletter and the Superintendent's letter, picked by fixed rules. Unofficial; each line links to its source.`)}</description>
  <language>en-us</language>
  <ttl>720</ttl>
${items.join("\n")}
</channel>
</rss>`;
  return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
