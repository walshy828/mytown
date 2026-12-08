import Link from "next/link";
import { Suspense } from "react";
import { ViewToggle } from "@/components/nav";
import { Badge, Card, Empty, fmtDate, Loading, PageHeader, Section } from "@/components/ui";
import {
  getGoalAiItems, getGoalCounts, getGoalHits, getGoalPlans, getGoals, getTownDocs, getWarrantArticles,
  type Goal, type GoalAiItem, type GoalCounts, type GoalHit, type WarrantArticle,
} from "@/lib/goals";
import { getView } from "@/lib/view";

export const metadata = { title: "Select Board goals" };

export default function GoalsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Goals />
    </Suspense>
  );
}

const KIND: Record<string, string> = {
  agenda: "Agenda", packet: "Packet", minutes: "Minutes", transcript: "Video transcript", town_doc: "Town document", watch: "Web page",
};

const short = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });

async function Goals() {
  const [view, plans, goals, counts, hits, ai, articles, docs] = await Promise.all([
    getView(), getGoalPlans(), getGoals(), getGoalCounts(), getGoalHits(4), getGoalAiItems(), getWarrantArticles(), getTownDocs(),
  ]);
  const deep = view === "deep";
  const plan = plans[0];
  if (!plan) {
    return (
      <div>
        <PageHeader title="Select Board goals" />
        <Empty>No goals loaded yet. Add towns/&lt;town&gt;/goals.yaml and restart the worker.</Empty>
      </div>
    );
  }

  const countBy = new Map(counts.map((c) => [c.goal_id, c]));
  const hitsBy = group(hits, (h) => h.goal_id);
  const aiBy = group(ai, (a) => a.goal_id);
  const articlesBy = new Map<string, WarrantArticle[]>();
  for (const a of articles) for (const g of a.goal_ids) articlesBy.set(g, [...(articlesBy.get(g) ?? []), a]);
  const children = group(goals.filter((g) => g.parent_id), (g) => g.parent_id!);
  const areas = [...group(goals.filter((g) => !g.parent_id), (g) => g.area).entries()];
  const leaves = goals.filter((g) => !children.has(g.goal_id));
  const quiet = leaves.filter((g) => !(countBy.get(g.goal_id)?.meetings) && !g.sources.length && !g.documents.length).length;
  const scanned = docs.filter((d) => d.scanned);
  const ocred = docs.filter((d) => d.ocr);

  return (
    <div className="space-y-10">
      <PageHeader title={`Select Board goals, FY${String(plan.fiscal_year ?? "").slice(-2)}`}
        intro={<>The Select Board&apos;s goals for this fiscal year, each matched with what meetings, Town Meeting and town
          reports say about it. Status notes are written by hand from the records (checked {plan.note_as_of ? short(plan.note_as_of) : "recently"}).
          Mentions are found automatically, so check the source before relying on one.</>}>
        <ViewToggle view={view} />
      </PageHeader>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-sm text-stone-500">Goals</p>
          <p className="mt-1 text-2xl font-semibold">{leaves.length}</p>
          <p className="text-xs text-stone-500">in {areas.length} areas · all due in FY{String(plan.fiscal_year ?? "").slice(-2)}</p>
        </Card>
        <Card>
          <p className="text-sm text-stone-500">With activity in the records</p>
          <p className="mt-1 text-2xl font-semibold">{leaves.length - quiet}</p>
          <p className="text-xs text-stone-500">{quiet} not mentioned anywhere yet</p>
        </Card>
        <Card>
          <p className="text-sm text-stone-500">Town Meeting articles tied to a goal</p>
          <p className="mt-1 text-2xl font-semibold">{articles.filter((a) => a.goal_ids.length).length} of {articles.length}</p>
          <p className="text-xs text-stone-500"><a href="#town-meeting" className="text-[var(--brand)] hover:underline">October 17 Special Town Meeting →</a></p>
        </Card>
      </div>

      <p className="text-sm text-stone-600">
        {plan.members}{" "}
        <a href={plan.source_url ?? "#"} className="text-[var(--brand)] hover:underline">Read the goals document (PDF)</a>.
        The &ldquo;SB&rdquo; liaison is the Select Board member leading the goal; &ldquo;Dept&rdquo; names the staff or committee working on it.
      </p>

      <nav aria-label="Goal areas" className="flex flex-wrap gap-2 text-sm">
        {areas.map(([area], i) => (
          <a key={area} href={`#area-${i}`} className="rounded-full border border-stone-300 bg-white px-3 py-1 hover:bg-stone-100">{area}</a>
        ))}
      </nav>

      {areas.map(([area, top], i) => (
        <Section key={area} title={`${i + 1}. ${area}`} className="scroll-mt-4">
          <span id={`area-${i}`} />
          <ul className="space-y-3">
            {top.map((g) => (
              <li key={g.goal_id}>
                <GoalCard g={g} deep={deep} counts={countBy.get(g.goal_id)} hits={hitsBy.get(g.goal_id) ?? []}
                  ai={aiBy.get(g.goal_id) ?? []} articles={articlesBy.get(g.goal_id) ?? []} />
                {children.has(g.goal_id) && (
                  <ul className="mt-3 space-y-3 border-l-2 border-stone-200 pl-4">
                    {children.get(g.goal_id)!.map((c) => (
                      <li key={c.goal_id}>
                        <GoalCard g={c} deep={deep} counts={countBy.get(c.goal_id)} hits={hitsBy.get(c.goal_id) ?? []}
                          ai={aiBy.get(c.goal_id) ?? []} articles={articlesBy.get(c.goal_id) ?? []} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ))}

      <Section title="October 17, 2026 Special Town Meeting" className="scroll-mt-4">
        <span id="town-meeting" />
        <TownMeeting articles={articles} goals={goals} />
      </Section>

      <Section title="Town documents collected">
        <p className="mb-3 text-sm text-stone-600">
          PDFs downloaded from the town&apos;s Town Meeting, warrant and annual-report pages. They are searched for the
          mentions above and given to the AI summaries.
          {ocred.length > 0 && <> {ocred.length} {ocred.length === 1 ? "is a scan" : "are scans"} whose text was read by OCR
            (text recognition), so names and numbers in {ocred.length === 1 ? "it" : "them"} may contain reading errors.</>}
          {scanned.length > 0 && <> {scanned.length} {scanned.length === 1 ? "is a scan" : "are scans"} that could not be read yet.</>}
        </p>
        <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {docs.map((d) => (
            <li key={d.id} className="flex items-baseline gap-2">
              <a href={d.url} className="text-[var(--brand)] hover:underline">{d.title}</a>
              <span className="text-xs text-stone-500">{d.pages ? `${d.pages} pp.` : ""}</span>
              {d.scanned && <Badge tone="amber">scan · needs OCR</Badge>}
              {d.ocr && <Badge tone="stone">scan · read by OCR</Badge>}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function GoalCard({ g, deep, counts, hits, ai, articles }: {
  g: Goal; deep: boolean; counts?: GoalCounts; hits: GoalHit[]; ai: GoalAiItem[]; articles: WarrantArticle[];
}) {
  const nothing = !counts?.meetings && !g.sources.length && !g.documents.length && !articles.length;
  return (
    <div id={g.goal_id} className="scroll-mt-4 rounded-lg border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="max-w-3xl font-medium text-stone-900">{g.title}</h3>
        <div className="flex flex-wrap gap-1">
          {g.sb_liaison && <Badge tone="sky">SB: {g.sb_liaison}</Badge>}
          {g.dept_liaison && <Badge>Dept: {g.dept_liaison}</Badge>}
          {g.comment && <Badge>{g.comment}</Badge>}
          {g.timeline && <Badge>{g.timeline}</Badge>}
        </div>
      </div>

      {g.note && <p className={`mt-2 text-sm ${nothing ? "text-stone-500" : "text-stone-700"}`}>{g.note}</p>}

      {articles.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {articles.map((a) => (
            <li key={`${a.meeting_key}-${a.num}`} className="flex flex-wrap items-baseline gap-2">
              <ResultBadge r={a.result} />
              <a href="#town-meeting" className="hover:underline">{a.meeting_title} {short(a.meeting_date)}, Article {a.num}: {a.title}</a>
            </li>
          ))}
        </ul>
      )}

      {(g.sources.length > 0 || g.documents.length > 0 || g.links.length > 0) && (
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {g.sources.map((s, i) => {
            const label = <>{s.board}, {short(s.date)}{s.what ? ` — ${s.what}` : ""}</>;
            return s.meeting_id ? (
              <Link key={i} href={`/meetings/${s.meeting_id}`} className="rounded border border-stone-300 px-2 py-1 hover:bg-stone-100">{label}</Link>
            ) : (
              <span key={i} className="rounded border border-dashed border-stone-300 px-2 py-1 text-stone-500" title="Meeting not collected">{label}</span>
            );
          })}
          {g.documents.map((d) => (
            <a key={d.url} href={d.url} className="rounded border border-stone-300 px-2 py-1 hover:bg-stone-100">📄 {d.label}</a>
          ))}
          {g.links.map((l) => (
            <Link key={l.href} href={l.href} className="rounded bg-stone-100 px-2 py-1 text-[var(--brand)] hover:underline">{l.label} →</Link>
          ))}
        </div>
      )}

      {ai.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium uppercase tracking-wide text-stone-500">From meeting summaries</p>
          <ul className="mt-1 space-y-1 text-sm">
            {ai.slice(0, deep ? 8 : 3).map((a, i) => (
              <li key={i}>
                <Link href={`/meetings/${a.meeting_id}`} className="font-medium hover:underline">{a.title}</Link>
                <span className="text-stone-500"> · {a.board}, {short(a.meeting_date)}</span>
                {deep && <p className="text-stone-600">{a.summary}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {g.has_search && (
        <div className="mt-3 text-xs text-stone-500">
          {counts?.docs
            ? <>Mentioned in {counts.docs} document{counts.docs === 1 ? "" : "s"}
                {counts.meetings ? ` across ${counts.meetings} meeting${counts.meetings === 1 ? "" : "s"}` : ""}
                {counts.last_date ? `, most recently ${short(counts.last_date)}` : ""}.</>
            : "No mentions found in collected documents yet."}
        </div>
      )}

      {deep && hits.length > 0 && (
        <ul className="mt-2 space-y-2 border-t border-stone-100 pt-2 text-sm">
          {hits.map((h) => (
            <li key={h.doc_id}>
              <p className="text-xs text-stone-500">
                {h.meeting_id
                  ? <Link href={`/meetings/${h.meeting_id}`} className="text-[var(--brand)] hover:underline">{h.board}, {h.meeting_date && short(h.meeting_date)}</Link>
                  : <a href={h.url} className="text-[var(--brand)] hover:underline">{h.title}</a>}
                {" · "}{KIND[h.kind] ?? h.kind}
              </p>
              <p className="text-stone-700"><Highlight text={h.snippet} /></p>
            </li>
          ))}
        </ul>
      )}
      {!deep && hits.length > 0 && (
        <p className="mt-1 text-xs text-stone-400">Switch to Deep dive to see excerpts.</p>
      )}
    </div>
  );
}

function TownMeeting({ articles, goals }: { articles: WarrantArticle[]; goals: Goal[] }) {
  if (!articles.length) return <Empty>No Town Meeting articles loaded.</Empty>;
  const title = new Map(goals.map((g) => [g.goal_id, g.title]));
  const first = articles[0];
  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-600">
        Results are from the Town Clerk&apos;s certified minutes. Recommendations are the Select Board&apos;s and Advisory
        Committee&apos;s votes (for–against–abstain).{" "}
        {first.warrant_url && <a href={first.warrant_url} className="text-[var(--brand)] hover:underline">Warrant (PDF)</a>}
        {first.results_url && <> · <a href={first.results_url} className="text-[var(--brand)] hover:underline">Minutes with results (PDF)</a></>}
      </p>
      <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="px-3 py-2">#</th><th className="px-3 py-2">Article</th><th className="px-3 py-2">Result</th>
              <th className="px-3 py-2">Select Board</th><th className="px-3 py-2">Advisory</th><th className="px-3 py-2">Goal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {articles.map((a) => (
              <tr key={a.num} className="align-top">
                <td className="px-3 py-2 text-stone-500">{a.num}</td>
                <td className="px-3 py-2">
                  {a.title}
                  {a.proposed_by && <p className="text-xs text-stone-500">Proposed by {a.proposed_by}</p>}
                </td>
                <td className="px-3 py-2">
                  <ResultBadge r={a.result} />
                  {a.result_note && <p className="mt-1 text-xs text-stone-500">{a.result_note}</p>}
                </td>
                <td className="px-3 py-2 text-xs text-stone-600">{a.sb_rec}</td>
                <td className="px-3 py-2 text-xs text-stone-600">{a.advisory_rec}</td>
                <td className="px-3 py-2 text-xs">
                  {a.goal_ids.length ? a.goal_ids.map((id) => (
                    <a key={id} href={`#${id}`} className="block text-[var(--brand)] hover:underline">{title.get(id) ?? id}</a>
                  )) : <span className="text-stone-400">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResultBadge({ r }: { r: WarrantArticle["result"] }) {
  const tone = r === "passed" ? "green" : r === "failed" ? "red" : "stone";
  const label = { passed: "Passed", failed: "Failed", withdrawn: "Withdrawn", postponed: "Postponed", unknown: "Result not recorded" }[r];
  return <Badge tone={tone}>{label}</Badge>;
}

/** Render the search excerpt, turning <<word>> markers from ts_headline into highlights (no HTML from the document). */
function Highlight({ text }: { text: string }) {
  const parts = text.split(/(<<[^>]*>>)/g);
  return (
    <>
      {parts.map((p, i) => p.startsWith("<<") && p.endsWith(">>")
        ? <mark key={i} className="rounded bg-amber-100 px-0.5 text-stone-900">{p.slice(2, -2)}</mark>
        : <span key={i}>{p}</span>)}
    </>
  );
}

function group<T>(rows: T[], key: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
  return m;
}
