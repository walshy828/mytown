import type { NextRequest } from "next/server";
import { getTownRecord } from "@/lib/town-record";
import { filterRows, readFilter, toCsv } from "@/lib/town-record-shared";

/** The list on /town-meeting as CSV, with the same filters. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const rows = filterRows(await getTownRecord(), readFilter((k) => sp.get(k) ?? undefined));
  const origin = (process.env.WEB_URL ?? request.nextUrl.origin).replace(/\/$/, "");
  return new Response(toCsv(rows, origin), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="town-meeting-articles.csv"' },
  });
}
