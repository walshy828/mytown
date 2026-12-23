import Link from "next/link";
import { StatusPill } from "./visual";
import { ACTION } from "@/lib/town-meeting";
import { getTownRecord } from "@/lib/town-record";
import type { RecordRow } from "@/lib/town-record-shared";
import type { StatusKind } from "@/lib/visual";

const KIND: Record<string, StatusKind> = { passed: "done", failed: "urgent", postponed: "quiet", unknown: "open" };
const href = (r: RecordRow) => (r.meeting_id ? `/meetings/${r.meeting_id}#art-${r.num}` : "/town-meeting");

/** A few Town Meeting articles picked out of the record: for a topic, a board or the capital page. */
export async function tmRows(keep: (r: RecordRow) => boolean): Promise<RecordRow[]> {
  return (await getTownRecord()).filter(keep);
}

export function TmArticleList({ rows, max = 6 }: { rows: RecordRow[]; max?: number }) {
  const item = (r: RecordRow) => {
    const a = ACTION[r.action ?? "unknown"];
    return (
      <li key={`${r.tm_key}-${r.num}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-sm">
        <Link href={href(r)} className="min-w-0 flex-1 basis-64 hover:text-[var(--brand)] hover:underline">
          {r.title}{" "}
          <span className="text-stone-500">
            · {r.meeting_date.slice(0, 4)}, Art. {r.num}{r.amount_usd ? ` · $${Math.round(r.amount_usd).toLocaleString("en-US")}` : ""}
          </span>
        </Link>
        <StatusPill kind={KIND[a.result]} icon={a.result === "failed" ? "X" : undefined}>{a.label}</StatusPill>
      </li>
    );
  };
  const box = "divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white";
  return (
    <div className="space-y-2">
      <ul className={box}>{rows.slice(0, max).map(item)}</ul>
      {rows.length > max && (
        <details>
          <summary className="cursor-pointer text-sm text-[var(--brand)]">{rows.length - max} earlier</summary>
          <ul className={`mt-2 ${box}`}>{rows.slice(max).map(item)}</ul>
        </details>
      )}
    </div>
  );
}
