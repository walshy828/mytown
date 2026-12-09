import { cookies, headers } from "next/headers";
import { newViewerId, recordView, skipReason } from "@/lib/views";

const TOPIC_ID = /^[a-z0-9][a-z0-9-]{0,99}$/;

/** POST {topic_id, from}: count a unique reader of a topic page (see src/lib/views.ts). Always answers 204. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const topicId = typeof body.topic_id === "string" ? body.topic_id : "";
  if (!TOPIC_ID.test(topicId)) return new Response(null, { status: 204 });
  const h = await headers();
  const jar = await cookies();
  const skip = skipReason({
    gpc: h.get("sec-gpc"), dnt: h.get("dnt"), ua: h.get("user-agent"), noview: jar.has("noview"),
    from: typeof body.from === "string" ? body.from : null,
  });
  if (skip) return new Response(null, { status: 204, headers: { "x-view": `skipped: ${skip}` } });
  let vid = jar.get("vid")?.value;
  if (!vid || !/^[0-9a-f]{32}$/.test(vid)) {
    vid = newViewerId();
    jar.set("vid", vid, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  const res = await recordView(topicId, vid);
  return new Response(null, { status: 204, headers: { "x-view": res === true ? "counted" : res === false ? "skipped: repeat" : `skipped: ${res}` } });
}
