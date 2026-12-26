/** Small pieces the Departments overview and each department's page share (docs/departments-design.md). */
import Link from "next/link";
import { DateLeaf } from "@/components/date-leaf";
import { usd } from "@/components/ui";
import { VoteDots } from "@/components/visual";
import { parseVote } from "@/lib/visual";
import { boardLabel, type BudgetYear, type DeptItem, fyLabel } from "@/lib/departments";

export const itemHref = (i: DeptItem) => `/meetings/${i.meeting}?item=${i.idx}#item-${i.idx}`;
const WORD: Record<string, string> = { voted: "Voted", deferred: "Put off", discussed: "Discussed" };

/** One thing said or decided about a department at a board's meeting. */
export function NewsRow({ i }: { i: DeptItem }) {
  return (
    <li className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-x-3 px-4 py-2 md:px-5">
      <DateLeaf date={i.date} />
      <p className="min-w-0 self-center text-sm leading-snug">
        <Link href={itemHref(i)} className="line-clamp-2 text-stone-900 hover:underline">{i.title}</Link>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-stone-500">
          {boardLabel(i.board)}{i.status && WORD[i.status] && <> · {WORD[i.status]}{i.status === "voted" && i.vote && parseVote(i.vote) && <VoteDots vote={i.vote.replace(/\s*\(.*$/, "")} />}</>}
        </span>
      </p>
    </li>
  );
}

export const change = (from: number, to: number) => Math.round(((to - from) / from) * 100);
export const signed = (n: number) => (n === 0 ? "no change" : `${n > 0 ? "+" : "−"}${Math.abs(n)}%`);

/** Its budget year by year: a column each, the newest in full color, dashed while it is only a request. */
export function BudgetBars({ rows }: { rows: BudgetYear[] }) {
  const max = Math.max(...rows.map((r) => r.amount));
  return (
    <div className="flex h-28 items-end gap-1.5" role="img" aria-label={rows.map((r) => `${fyLabel(r.fy)} ${usd(r.amount)}`).join(", ")}>
      {rows.map((r, n) => {
        const end = n === 0 || n === rows.length - 1;
        return (
          <div key={r.fy} className="flex min-w-0 flex-1 flex-col items-center justify-end self-stretch" title={`${fyLabel(r.fy)}: $${Math.round(r.amount).toLocaleString("en-US")}${r.proposed ? ", as asked" : ""}`}>
            {end && <span className="mb-0.5 whitespace-nowrap text-xs font-semibold tabular-nums text-stone-800">{usd(r.amount)}</span>}
            <span className={`block w-full rounded-t ${r.proposed ? "border border-b-0 border-dashed border-[var(--brand)] bg-[var(--brand)]/25" : n === rows.length - 1 ? "bg-[var(--brand)]" : "bg-[var(--brand)]/45"}`} style={{ height: `${Math.max(4, (r.amount / max) * 72)}px` }} />
            <span className="mt-1 text-[11px] tabular-nums text-stone-500">{end ? fyLabel(r.fy) : `’${String(r.fy).slice(2)}`}</span>
          </div>
        );
      })}
    </div>
  );
}
