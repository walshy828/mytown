import { getTownRecord } from "@/lib/town-record";
import type { RecordRow } from "@/lib/town-record-shared";
import { ArticleLine } from "./article-story";
import { More } from "./more";

/** A few Town Meeting articles picked out of the record: for a topic, a board or the capital page. */
export async function tmRows(keep: (r: RecordRow) => boolean): Promise<RecordRow[]> {
  return (await getTownRecord()).filter(keep);
}

export function TmArticleList({ rows, max = 6 }: { rows: RecordRow[]; max?: number }) {
  const list = (some: RecordRow[]) => (
    <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white">
      {some.map((r) => <ArticleLine key={`${r.tm_key}-${r.num}`} r={r} dated before={!r.action} />)}
    </ul>
  );
  return (
    <div>
      {list(rows.slice(0, max))}
      <More count={rows.length - max} noun="" label={`${rows.length - max} earlier`}>{list(rows.slice(max))}</More>
    </div>
  );
}
