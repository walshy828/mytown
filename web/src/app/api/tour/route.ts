import { cookies } from "next/headers";
import { connection } from "next/server";
import { getTopicScores } from "@/lib/priority";

/** The topic ranked first today: the walkthrough's example of a topic page (lib/tour.ts). */
export async function GET() {
  await connection();
  const top = (await getTopicScores()).find((t) => t.status !== "closed");
  return Response.json({ topic: top?.topic_id ?? null });
}

/** This reader took the tour or closed the offer: Home doesn't offer it again for a year. Set here because Safari drops cookies set by page scripts after 7 days. */
export async function POST() {
  (await cookies()).set("toured", "1", { path: "/", maxAge: 365 * 86_400, sameSite: "lax", httpOnly: true });
  return new Response(null, { status: 204 });
}
