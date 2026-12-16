import Link from "next/link";
import type { RankedDecision } from "@/lib/priority";
import { daysUntil, fmtDate, usd } from "./ui";
import { BodyName, GoalTag, MoneyTag } from "./visual";
import { Source } from "./source";
import { BoardSeats } from "./board-seats";

function When({ date, small }: { date: string | null; small?: boolean }) {
  if (!date) return (
    <div className={`flex shrink-0 flex-col items-center justify-center self-start rounded-lg border border-dashed border-stone-300 px-2 py-2 text-center text-[11px] leading-tight text-stone-500 ${small ? "w-14" : "w-16"}`}>
      No date<br />yet
    </div>
  );
  const d = new Date(date + "T12:00:00");
  const n = daysUntil(date);
  return (
    <div className={`flex shrink-0 flex-col items-center self-start rounded-lg bg-[var(--brand)] px-2 py-1.5 text-center text-white ${small ? "w-14" : "w-16"}`}>
      <span className="text-[11px] uppercase tracking-wide text-white/70">{d.toLocaleDateString("en-US", { month: "short" })}</span>
      <span className="font-display text-2xl font-semibold leading-none">{d.getDate()}</span>
      <span className="mt-0.5 text-[10px] text-[var(--accent)]">{n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`}</span>
    </div>
  );
}

/**
 * One upcoming decision, with why it ranks where it does and the meeting item it comes from. `inTopic`: shown inside
 * its topic's group (Decisions page), so the topic link is left out and the title opens the meeting item.
 */
export function DecisionRow({ r, research, inTopic = false }: { r: RankedDecision; research: boolean; inTopic?: boolean }) {
  const it = r.item, d = it.decision;
  const who = d.decided_by_body ?? r.board;
  const money = [r.why.usd && `${usd(r.why.usd)} at stake`, r.why.tax && `${r.why.tax} tax impact`].filter(Boolean) as string[];
  const itemHref = `/meetings/${r.meeting_id}${r.idx != null ? `?item=${r.idx}#item-${r.idx}` : ""}`;
  return (
    <li className={`flex gap-3 md:gap-4 ${inTopic ? "py-3 first:pt-0 last:pb-0" : "rounded-xl border border-stone-200 bg-white p-4"}`}>
      <When date={d.decide_by} small={inTopic} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="font-semibold leading-snug text-stone-900">
            <Link href={inTopic ? itemHref : `/topics/${it.topic_id}`} className="hover:underline">{it.title}</Link>
          </p>
          {research && <span className="text-xs tabular-nums text-stone-500" title="Importance, 0–100">importance {r.importance}</span>}
        </div>
        <p className="mt-1 text-sm text-stone-700">
          <span className="font-medium text-stone-900">Next: </span>{d.next_step ?? "Decision expected"}
        </p>
        <p className="mt-1 text-sm text-stone-600">
          <span className="text-stone-500">Decided by </span><BodyName name={who} /> <BoardSeats name={who} size={12} className="ml-1" />
        </p>
        {research && <p className="mt-1 text-sm text-stone-600">{it.summary}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          {!inTopic && r.why.strategic && <GoalTag />}
          {money.map((x) => <MoneyTag key={x}>{x}</MoneyTag>)}
          {!inTopic && r.topic_title && <Link href={`/topics/${it.topic_id}`} className="rounded-full px-1 text-[var(--brand)] hover:underline">{r.topic_title} →</Link>}
        </div>
        {research && <Source to={{ meeting: r.meeting_id, item: r.idx ?? null }} kind="From" label={`${r.board}, ${fmtDate(r.meeting_date, { month: "short", day: "numeric" })}`} className="mt-2" />}
      </div>
    </li>
  );
}
