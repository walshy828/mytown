/**
 * Decisions ahead that have no date yet, one block per topic, the topic with the most important decision first. Simple
 * shows each topic's main one and opens the rest in place, so a busy topic (the budget) doesn't push the others away.
 */
import Link from "next/link";
import type { RankedDecision } from "@/lib/priority";
import { tidy } from "@/lib/dates";
import { More } from "./more";
import { Source } from "./source";
import { Empty, fmtDate, usd } from "./ui";
import { BodyIcon, Icon, MoneyTag } from "./visual";

const TOPICS = 5;

function Item({ r, research }: { r: RankedDecision; research: boolean }) {
  const it = r.item, d = it.decision, who = d.decided_by_body ?? r.board;
  return (
    <li className="space-y-1 text-sm leading-snug">
      <p className="flex items-baseline justify-between gap-3">
        <Link href={`/meetings/${r.meeting_id}${r.idx != null ? `?item=${r.idx}#item-${r.idx}` : ""}`} className="font-medium text-stone-900 hover:underline">{tidy(it.title)}</Link>
        {research && <span className="shrink-0 text-xs tabular-nums text-stone-500" title="Importance, 0–100">importance {r.importance}</span>}
      </p>
      {d.next_step && <p className={`text-stone-600 ${research ? "" : "line-clamp-2"}`}><span className="font-medium text-stone-800">Next:</span> {tidy(d.next_step)}</p>}
      {research && <p className="text-stone-600">{it.summary}</p>}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-stone-600">
        <span className="flex min-w-0 items-start gap-1.5"><BodyIcon name={who} size={15} className="mt-0.5 text-[var(--brand)]" /><span><span className="sr-only">Decided by </span>{who}</span></span>
        {r.why.usd && <MoneyTag>{`${usd(r.why.usd)} at stake`}</MoneyTag>}
        {r.why.tax && <MoneyTag>{`${r.why.tax} tax impact`}</MoneyTag>}
      </p>
      {research && <Source to={{ meeting: r.meeting_id, item: r.idx ?? null }} kind="From" label={`${r.board}, ${fmtDate(r.meeting_date, { month: "short", day: "numeric" })}`} />}
    </li>
  );
}

export function UndatedDecisions({ rows, research, wide = false }: { rows: RankedDecision[]; research: boolean; /** Full page width: topics two by two. */ wide?: boolean }) {
  const groups = new Map<string, RankedDecision[]>();
  for (const r of rows) {
    const k = r.item.topic_id || `item:${r.meeting_id}:${r.idx}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const list = [...groups.values()].map((g) => g.sort((a, b) => b.importance - a.importance)).sort((a, b) => b[0].importance - a[0].importance);
  const first = research ? list : list.slice(0, wide ? TOPICS + 1 : TOPICS);
  const topic = (g: RankedDecision[]) => {
    const head = g[0], shown = research ? g : g.slice(0, 1);
    return (
      <li key={`${head.item.topic_id}-${head.meeting_id}-${head.idx}`} className="min-w-0 border-b border-stone-100 px-4 py-3 last:border-b-0 md:px-5">
        <div className="mb-1.5 flex items-baseline justify-between gap-3">
          <h3 className="font-display text-base font-semibold leading-snug text-[var(--brand-ink)]">
            {head.topic_title ? <Link href={`/topics/${head.item.topic_id}`} className="hover:underline">{head.topic_title}</Link> : tidy(head.item.title)}
          </h3>
          {g.length > 1 && <span className="shrink-0 text-xs text-stone-500">{g.length} ahead</span>}
        </div>
        <ol className="space-y-3">{shown.map((r, i) => <Item key={i} r={r} research={research} />)}</ol>
        <More count={g.length - shown.length} noun={g.length - shown.length === 1 ? "decision" : "decisions"} className="!mt-1">
          <ol className="space-y-3">{g.slice(shown.length).map((r, i) => <Item key={i} r={r} research={research} />)}</ol>
        </More>
      </li>
    );
  };
  const grid = wide ? "lg:grid lg:grid-cols-2" : "";
  return (
    <section id="undated" aria-labelledby="undated-h" className="scroll-mt-28 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 bg-[var(--brand)] px-4 py-2.5 text-white md:px-5">
        <h2 id="undated-h" className="flex items-center gap-2 font-display text-lg font-semibold leading-tight"><Icon name="Gavel" size={18} className="text-[var(--accent)]" />Decisions without a date yet</h2>
        <span className="shrink-0 text-sm text-white/80">{rows.length}</span>
      </div>
      {rows.length ? (
        <>
          <ol className={grid}>{first.map(topic)}</ol>
          <div className="px-4 pb-2 empty:hidden md:px-5">
            <More count={list.length - first.length} noun={list.length - first.length === 1 ? "topic" : "topics"} className="!mt-0">
              <ol className={`-mx-4 border-t border-stone-100 md:-mx-5 ${grid}`}>{list.slice(first.length).map(topic)}</ol>
            </More>
          </div>
        </>
      ) : <div className="p-4"><Empty>Every decision ahead has a date.</Empty></div>}
    </section>
  );
}
