import type { NextRequest } from "next/server";
import { electionsCsv, getElections } from "@/lib/elections";

/** Every election on /elections as CSV. */
export async function GET(request: NextRequest) {
  const origin = (process.env.WEB_URL ?? request.nextUrl.origin).replace(/\/$/, "");
  return new Response(electionsCsv(getElections(), origin), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="town-elections.csv"' },
  });
}
