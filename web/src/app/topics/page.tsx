import Link from "next/link";
import { Suspense } from "react";
import { Bodies, EditorNote, HeatBadge, ScoreHelp, ScoreMeter, Sparkline, TrendTag } from "@/components/priority";
import { firstSentence, nextStep } from "@/components/topic-bits";
import { Empty, fmtDate, Loading, PageHeader, usd } from "@/components/ui";
import { getTopicScores, type Heat, type TopicScore } from "@/lib/priority";
import { getView } from "@/lib/view";

export const metadata = { title: "Topics" };

export default function TopicsPage() {
  return (
    <div>
      <PageHeader title="Topics"
        intro={<>Everything the town is working on, ranked by priority: how much it&apos;s being discussed (and where),
          whether it&apos;s a Select Board goal, and how much money is at stake. <ScoreHelp /></>} />
      <Suspense fallback={<Loading />}>
        <List />
      </Suspense>
    </div>
  );
}

const GROUPS: { heat: Heat[]; title: string; note: string }[] = [
  { heat: ["hot", "warm"], title: "Most active", note: "Discussed often, at the boards that decide, recently." },
  { heat: ["steady"], title: "Also on the table", note: "Coming up regularly, but less often or at fewer boards." },
  { heat: ["quiet"], title: "Quiet lately", note: "Not much discussion in the last couple of months." },
];

async function List() {
  const [topics, view] = await Promise.all([getTopicScores(), getView()]);
  if (!topics.length) return <Empty>No topics yet. They appear as meetings get AI summaries.</Empty>;
  if (view === "research") return <Table rows={topics} />;
  return (
    <div className="space-y-12">
      {GROUPS.map((g) => {
        const rows = topics.filter((t) => g.heat.includes(t.heat) && t.status !== "closed");
        if (!rows.length) return null;
        return (
          <section key={g.title}>
            <h2 className="font-display text-2xl font-semibold text-[var(--brand-ink)]">{g.title}</h2>
            <p className="mb-4 text-sm text-stone-500">{g.note}</p>
            <ul className="grid gap-4 md:grid-cols-2">
              {rows.map((t) => <TopicCard key={t.topic_id} t={t} />)}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function TopicCard({ t }: { t: TopicScore }) {
  const n = nextStep(t);
  return (
    <li>
      <Link href={`/topics/${t.topic_id}`}
        className="flex h-full flex-col rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-stone-300 hover:shadow-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <HeatBadge heat={t.heat} />
          <TrendTag trend={t.trend} />
          {t.strategic && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">Select Board goal</span>}
          <EditorNote t={t} research={false} />
        </div>
        <p className="mt-2 font-display text-xl font-semibold leading-snug text-stone-900">{t.title}</p>
        <p className="mt-1 flex-1 text-sm leading-relaxed text-stone-600">{firstSentence(t.data.what_it_is ?? t.brief ?? undefined, 200)}</p>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-2 border-t border-stone-100 pt-3 text-sm">
          {n && !n.past && n.date ? (
            <span><span className="text-stone-500">Next: </span><span className="font-medium text-[var(--brand)]">{fmtDate(n.date, { month: "short", day: "numeric" })}</span></span>
          ) : (
            <span className="text-stone-500">{t.last_date ? `Last discussed ${fmtDate(t.last_date, { month: "short", day: "numeric" })}` : ""}</span>
          )}
          {t.biggest_usd ? <span className="font-medium text-emerald-800">{usd(t.biggest_usd)}</span> : null}
        </div>
      </Link>
    </li>
  );
}

function Table({ rows }: { rows: TopicScore[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
          <tr>
            <th className="px-3 py-2">#</th>
            <th className="px-3 py-2">Topic</th>
            <th className="px-3 py-2">Priority</th>
            <th className="px-3 py-2">Goal</th>
            <th className="px-3 py-2 text-right">Biggest $</th>
            <th className="px-3 py-2">16 weeks</th>
            <th className="px-3 py-2 text-right" title="Mentions in the last 30 days (and the 30 before)">30d (prev)</th>
            <th className="px-3 py-2">First raised</th>
            <th className="px-3 py-2">Last</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((t) => (
            <tr key={t.topic_id} className={`hover:bg-stone-50 ${t.status === "closed" ? "text-stone-400" : ""}`}>
              <td className="px-3 py-2 tabular-nums text-stone-500">{t.rank}</td>
              <td className="px-3 py-2">
                <Link href={`/topics/${t.topic_id}`} className="font-medium hover:underline">{t.title}</Link>
                {(t.boost > 0 || t.featured) && <> <EditorNote t={t} research /></>}
                <div><Bodies t={t} max={3} /></div>
              </td>
              <td className="px-3 py-2"><ScoreMeter score={t.score} heat={t.heat} /></td>
              <td className="px-3 py-2">{t.strategic ? <span title={t.goal_ids.join(", ")} className="text-amber-800">●</span> : <span className="text-stone-300">–</span>}</td>
              <td className="px-3 py-2 text-right tabular-nums">{t.biggest_usd ? usd(t.biggest_usd) : "–"}</td>
              <td className="px-3 py-2"><Sparkline weekly={t.weekly} heat={t.heat} /></td>
              <td className="px-3 py-2 text-right tabular-nums">{t.mentions_30d} <span className="text-stone-400">({t.mentions_prev_30d})</span></td>
              <td className="px-3 py-2 whitespace-nowrap text-stone-600">{t.first_date ? fmtDate(t.first_date, { month: "short", day: "numeric", year: "2-digit" }) : "–"}</td>
              <td className="px-3 py-2 whitespace-nowrap text-stone-600">{t.last_date ? fmtDate(t.last_date, { month: "short", day: "numeric" }) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
