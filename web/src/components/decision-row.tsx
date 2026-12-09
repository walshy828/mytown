import Link from "next/link";
import type { RankedDecision } from "@/lib/priority";
import { daysUntil, fmtDate, usd } from "./ui";
import { BodyName, GoalTag, MoneyTag } from "./visual";

function When({ date }: { date: string | null }) {
  if (!date) return (
    <div className="flex w-16 shrink-0 flex-col items-center justify-center rounded-lg bg-stone-100 px-2 py-2 text-center text-xs text-stone-500">
      Date<br />not set
    </div>
  );
  const d = new Date(date + "T12:00:00");
  const n = daysUntil(date);
  return (
    <div className="flex w-16 shrink-0 flex-col items-center rounded-lg bg-[var(--brand)] px-2 py-1.5 text-center text-white">
      <span className="text-[11px] uppercase tracking-wide text-white/70">{d.toLocaleDateString("en-US", { month: "short" })}</span>
      <span className="font-display text-2xl font-semibold leading-none">{d.getDate()}</span>
      <span className="mt-0.5 text-[10px] text-[var(--accent)]">{n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`}</span>
    </div>
  );
}

/** One upcoming decision, with why it ranks where it does. */
export function DecisionRow({ r, research }: { r: RankedDecision; research: boolean }) {
  const it = r.item, d = it.decision;
  const who = d.decided_by_body ?? r.board;
  const money = [r.why.usd && `${usd(r.why.usd)} at stake`, r.why.tax && `${r.why.tax} tax impact`].filter(Boolean) as string[];
  return (
    <li className="flex gap-4 rounded-xl border border-stone-200 bg-white p-4">
      <When date={d.decide_by} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="font-semibold leading-snug text-stone-900">
            <Link href={`/topics/${it.topic_id}`} className="hover:underline">{it.title}</Link>
          </p>
          {research && <span className="text-xs tabular-nums text-stone-500" title="Importance, 0–100">importance {r.importance}</span>}
        </div>
        <p className="mt-1 text-sm text-stone-700">
          <span className="font-medium text-stone-900">Next: </span>{d.next_step ?? "Decision expected"}
        </p>
        <p className="mt-1 text-sm text-stone-600">
          <span className="text-stone-500">Decided by </span><BodyName name={who} />
        </p>
        {research && <p className="mt-1 text-sm text-stone-600">{it.summary}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          {r.why.strategic && <GoalTag />}
          {money.map((x) => <MoneyTag key={x}>{x}</MoneyTag>)}
          {r.topic_title && <Link href={`/topics/${it.topic_id}`} className="rounded-full px-1 text-[var(--brand)] hover:underline">{r.topic_title} →</Link>}
        </div>
        {research && (
          <p className="mt-2 text-xs text-stone-500">
            From <Link href={`/meetings/${r.meeting_id}`} className="hover:underline">{r.board}, {fmtDate(r.meeting_date)}</Link>
          </p>
        )}
      </div>
    </li>
  );
}
