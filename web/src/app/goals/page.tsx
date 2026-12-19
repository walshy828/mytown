import { citeHref } from "@/lib/source";
import Link from "next/link";
import { More } from "@/components/more";
import { Suspense } from "react";
import { Badge, Card, Empty, fmtDate, Loading, PageHeader, Section } from "@/components/ui";
import { StatusPill } from "@/components/visual";
import { STATUS as STATUS_COLORS, type StatusKind } from "@/lib/visual";
import {
  getGoalActivity, getGoalAiItems, getGoalCounts, getGoalHits, getGoalPlans, getGoals, getTownDocs, getWarrantArticles,
  type Goal, type GoalActivity, type GoalAiItem, type GoalCounts, type GoalHit, type WarrantArticle,
} from "@/lib/goals";
import { getFlag } from "@/lib/settings";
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

type Level = "active" | "steady" | "cooling" | "quiet";
// Activity on the site's status palette (lib/visual.ts): lots of attention is good for a goal, none is quiet.
const LEVEL: Record<Level, { label: string; kind: StatusKind; bar: string; hint: string }> = {
  active: { label: "Active", kind: "done", bar: STATUS_COLORS.done.color, hint: "Mentioned in 8 or more meetings in the last 30 days" },
  steady: { label: "Steady", kind: "active", bar: STATUS_COLORS.active.color, hint: "Mentioned in 3–7 meetings in the last 30 days" },
  cooling: { label: "Light", kind: "attention", bar: STATUS_COLORS.attention.color, hint: "Mentioned in only 1–2 meetings in the last 30 days" },
  quiet: { label: "Quiet", kind: "quiet", bar: STATUS_COLORS.quiet.color, hint: "No meeting has mentioned it in the last 30 days" },
};
const levelOf = (a?: GoalActivity): Level =>
  !a || a.m30 === 0 ? "quiet" : a.m30 >= 8 ? "active" : a.m30 >= 3 ? "steady" : "cooling";

type Status = NonNullable<Goal["status"]>;
// The same pills as promises on /government: done green, on track blue (under way), at risk amber, behind red.
const STATUS: Record<Status, { label: string; kind: StatusKind }> = {
  on_track: { label: "On track", kind: "active" }, done: { label: "Done", kind: "done" },
  at_risk: { label: "At risk", kind: "attention" }, behind: { label: "Behind", kind: "urgent" },
  not_started: { label: "Not started", kind: "quiet" }, deferred: { label: "Deferred", kind: "quiet" },
};
const PRIORITY = { high: "High priority", medium: "Medium priority", low: "Low priority" } as const;

/** The hand-set judgment: priority and status chips, with the status note and date in the tooltip. */
function Judgment({ g }: { g: Goal }) {
  return (
    <>
      {g.priority && <Badge tone={g.priority === "high" ? "brand" : "stone"}>{PRIORITY[g.priority]}</Badge>}
      {g.status && (
        <span title={[g.status_note, g.status_as_of && `Set ${short(g.status_as_of)}`].filter(Boolean).join(" · ") || undefined}>
          <StatusPill kind={STATUS[g.status].kind}>{STATUS[g.status].label}</StatusPill>
        </span>
      )}
    </>
  );
}

/** Share of the fiscal year (July 1 – June 30) that has passed. */
function fyElapsed(fy: number | null) {
  if (!fy) return null;
  const start = new Date(fy - 1, 6, 1).getTime(), end = new Date(fy, 6, 1).getTime();
  return Math.min(1, Math.max(0, (Date.now() - start) / (end - start)));
}

async function Goals() {
  const [view, plans, allGoals, counts, hits, ai, articles, docs, activity] = await Promise.all([
    getView(), getGoalPlans(), getGoals(), getGoalCounts(), getGoalHits(4), getGoalAiItems(), getWarrantArticles(), getTownDocs(),
    getGoalActivity(),
  ]);
  const showJudgment = await getFlag("goal_judgment");
  // With the switch off, drop the hand-set priority and status before anything renders.
  const goals = showJudgment ? allGoals : allGoals.map((g) => ({ ...g, priority: null, status: null, status_note: null, status_as_of: null }));
  const deep = view === "research";
  const plan = plans[0];
  if (!plan) {
    return (
      <div>
        <PageHeader title="Select Board goals" />
        <Empty>No goals loaded yet. Add towns/&lt;town&gt;/goals.yaml and restart the worker.</Empty>
      </div>
    );
  }

  const fy = `FY${String(plan.fiscal_year ?? "").slice(-2)}`;
  const countBy = new Map(counts.map((c) => [c.goal_id, c]));
  const actBy = new Map(activity.map((a) => [a.goal_id, a]));
  const hitsBy = group(hits, (h) => h.goal_id);
  const aiBy = group(ai, (a) => a.goal_id);
  const articlesBy = new Map<string, WarrantArticle[]>();
  for (const a of articles) for (const g of a.goal_ids) articlesBy.set(g, [...(articlesBy.get(g) ?? []), a]);
  const children = group(goals.filter((g) => g.parent_id), (g) => g.parent_id!);
  const areas = [...group(goals.filter((g) => !g.parent_id), (g) => g.area).entries()];
  const leaves = goals.filter((g) => !children.has(g.goal_id));
  const titleOf = new Map(goals.map((g) => [g.goal_id, g.title]));
  const byLevel = (l: Level) => leaves.filter((g) => levelOf(actBy.get(g.goal_id)) === l);
  const maxM90 = Math.max(1, ...activity.map((a) => a.m90));
  const elapsed = fyElapsed(plan.fiscal_year);
  const scanned = docs.filter((d) => d.scanned);
  const ocred = docs.filter((d) => d.ocr);

  const mostActive = [...leaves].sort((a, b) => (actBy.get(b.goal_id)?.m30 ?? 0) - (actBy.get(a.goal_id)?.m30 ?? 0)).slice(0, 5);
  const needsLook = leaves
    .filter((g) => ["quiet", "cooling"].includes(levelOf(actBy.get(g.goal_id))))
    .sort((a, b) => Number(b.priority === "high") - Number(a.priority === "high")
      || (actBy.get(a.goal_id)?.last_date ?? "").localeCompare(actBy.get(b.goal_id)?.last_date ?? ""));
  const assessed = leaves.filter((g) => g.status);
  const stat = (k: Status) => leaves.filter((g) => g.status === k).length;
  const flagged = leaves.filter((g) => g.priority === "high" && ["cooling", "quiet"].includes(levelOf(actBy.get(g.goal_id))));
  const tmLinked = articles.filter((a) => a.goal_ids.length);
  const tmPassed = tmLinked.filter((a) => a.result === "passed").length;
  const tmFailed = tmLinked.filter((a) => a.result === "failed").length;
  const latest = ai.slice(0, deep ? 14 : 7);

  return (
    <div className="space-y-10">
      <PageHeader title={`Select Board goals, ${fy}`}
        intro={<>What the Select Board set out to do this fiscal year, and what the town&apos;s records show happening on each goal.
          Status notes are written by hand from the records (checked {plan.note_as_of ? short(plan.note_as_of) : "recently"}).</>} />

      {/* Year at a glance */}
      <section aria-label="The year at a glance" className="space-y-3">
        <Card>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-medium text-stone-900">
              {byLevel("active").length} goals are getting heavy attention, {byLevel("cooling").length + byLevel("quiet").length} of {leaves.length} are light or quiet
            </p>
            {elapsed !== null && <p className="text-sm text-stone-500">{Math.round(elapsed * 100)}% of {fy} has passed</p>}
          </div>
          <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-stone-100" role="img"
            aria-label={(["active", "steady", "cooling", "quiet"] as Level[]).map((l) => `${byLevel(l).length} ${LEVEL[l].label}`).join(", ")}>
            {(["active", "steady", "cooling", "quiet"] as Level[]).map((l) => (
              <div key={l} style={{ width: `${(byLevel(l).length / leaves.length) * 100}%`, background: LEVEL[l].bar }} title={`${LEVEL[l].label}: ${LEVEL[l].hint}`} />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {(["active", "steady", "cooling", "quiet"] as Level[]).map((l) => (
              <span key={l} className="inline-flex items-center gap-1.5 text-stone-700" title={LEVEL[l].hint}>
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: LEVEL[l].bar }} />
                <b>{byLevel(l).length}</b> {LEVEL[l].label.toLowerCase()}
              </span>
            ))}
          </div>
          {showJudgment && <div className="mt-3 border-t border-stone-100 pt-3 text-sm">
            {!showJudgment ? null : assessed.length === 0 ? (
              <p className="text-stone-500">No goal has a status yet. Set <code>priority</code> and <code>status</code> in goals.yaml to see on-track and behind counts here.</p>
            ) : (
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="text-stone-500">Your assessment ({assessed.length} of {leaves.length} set):</span>
                {(["done", "on_track", "at_risk", "behind", "deferred", "not_started"] as Status[]).filter((k) => stat(k)).map((k) => (
                  <span key={k}><b>{stat(k)}</b> <StatusPill kind={STATUS[k].kind}>{STATUS[k].label}</StatusPill></span>
                ))}
              </p>
            )}
            {flagged.length > 0 && (
              <p className="mt-2 text-red-800">
                {flagged.length} high-priority goal{flagged.length === 1 ? " is" : "s are"} light or quiet: {flagged.map((g) => shortTitle(g.title)).join("; ")}.
              </p>
            )}
          </div>}
        </Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <p className="text-sm text-stone-500">Town Meeting follow-through</p>
            <p className="mt-1 text-2xl font-semibold">{tmPassed} of {tmLinked.length}</p>
            <p className="text-xs text-stone-500">
              goal-linked articles passed at the Oct 17 Special Town Meeting{tmFailed ? `, ${tmFailed} failed` : ""}.{" "}
              <a href="#town-meeting" className="text-[var(--brand)] hover:underline">See articles →</a>
            </p>
          </Card>
          <Card>
            <p className="text-sm text-stone-500">Most recent meeting on a goal</p>
            <p className="mt-1 text-2xl font-semibold">{activity.map((a) => a.last_date).filter(Boolean).sort().at(-1) ? short(activity.map((a) => a.last_date!).filter(Boolean).sort().at(-1)!) : "—"}</p>
            <p className="text-xs text-stone-500">across {leaves.length} goals in {areas.length} areas</p>
          </Card>
          <Card>
            <p className="text-sm text-stone-500">Hand-written status notes</p>
            <p className="mt-1 text-2xl font-semibold">{leaves.filter((g) => g.note).length} of {leaves.length}</p>
            <p className="text-xs text-stone-500">goals have a note with cited meetings</p>
          </Card>
        </div>
        <p className="text-xs text-stone-500">
          Activity counts the past meetings whose agenda, packet, minutes or transcript mention a goal&apos;s key terms.
          It shows attention, not completion: the Board&apos;s goals document sets no targets or priorities, and some goals
          (like the website) match common words, so open the source before relying on a count.
        </p>
      </section>

      {/* Where to look */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Getting the most attention">
          <ol className="space-y-2">
            {mostActive.map((g) => <MiniGoal key={g.goal_id} g={g} a={actBy.get(g.goal_id)} max={maxM90} />)}
          </ol>
        </Section>
        <Section title="Light or quiet: worth a look" action={<span className="text-xs text-stone-500">{needsLook.length} goals</span>}>
          {needsLook.length === 0 ? <Empty>Every goal has had steady attention.</Empty> : (
            <ol className="space-y-2">
              {needsLook.slice(0, 6).map((g) => <MiniGoal key={g.goal_id} g={g} a={actBy.get(g.goal_id)} max={maxM90} quiet />)}
            </ol>
          )}
          {needsLook.length > 6 && <p className="mt-2 text-xs text-stone-500">+ {needsLook.length - 6} more in the scorecard below.</p>}
        </Section>
      </div>

      {/* Latest updates */}
      <Section title="Latest updates on the goals" action={<span className="text-xs text-stone-500">from AI meeting summaries</span>}>
        {latest.length === 0 ? <Empty>No meeting summaries have been tagged to a goal yet.</Empty> : (
          <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">
            {latest.map((a, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                <span className="w-24 shrink-0 text-xs text-stone-500">{short(a.meeting_date)}</span>
                <div className="min-w-0 flex-1">
                  <Link href={`/meetings/${a.meeting_id}`} className="font-medium hover:underline">{a.title}</Link>
                  <span className="text-stone-500"> · {a.board}</span>
                  {deep && <p className="text-stone-600">{a.summary}</p>}
                </div>
                <a href={`#${a.goal_id}`} className="max-w-xs truncate rounded bg-stone-100 px-1.5 py-0.5 text-xs text-[var(--brand)] hover:underline">{titleOf.get(a.goal_id)}</a>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <p className="text-sm text-stone-600">
        {plan.members}{" "}
        <a href={plan.source_url ? citeHref({ url: plan.source_url }) : "#"} className="text-[var(--brand)] hover:underline">Read the goals document (PDF)</a>.
        &ldquo;SB&rdquo; is the Select Board member leading a goal; &ldquo;Dept&rdquo; is the staff or committee working on it.
      </p>

      <nav aria-label="Goal areas" className="flex flex-wrap gap-2 text-sm">
        {areas.map(([area, top], i) => {
          const ids = top.flatMap((g) => children.get(g.goal_id) ?? [g]);
          const live = ids.filter((g) => ["active", "steady"].includes(levelOf(actBy.get(g.goal_id)))).length;
          return (
            <a key={area} href={`#area-${i}`} className="rounded-full border border-stone-300 bg-white px-3 py-1 hover:bg-stone-100">
              {area} <span className="text-xs text-stone-500">{live}/{ids.length} active</span>
            </a>
          );
        })}
      </nav>

      {areas.map(([area, top], i) => (
        <Section key={area} title={`${i + 1}. ${area}`} className="scroll-mt-24">
          <span id={`area-${i}`} />
          <ul className="space-y-3">
            {top.map((g) => (
              <li key={g.goal_id}>
                <GoalCard g={g} deep={deep} counts={countBy.get(g.goal_id)} act={actBy.get(g.goal_id)} max={maxM90}
                  hits={hitsBy.get(g.goal_id) ?? []} ai={aiBy.get(g.goal_id) ?? []} articles={articlesBy.get(g.goal_id) ?? []}
                  rollup={children.get(g.goal_id)} actBy={actBy} />
                {children.has(g.goal_id) && (
                  <ul className="mt-3 space-y-3 border-l-2 border-stone-200 pl-4">
                    {children.get(g.goal_id)!.map((c) => (
                      <li key={c.goal_id}>
                        <GoalCard g={c} deep={deep} counts={countBy.get(c.goal_id)} act={actBy.get(c.goal_id)} max={maxM90}
                          hits={hitsBy.get(c.goal_id) ?? []} ai={aiBy.get(c.goal_id) ?? []} articles={articlesBy.get(c.goal_id) ?? []} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ))}

      <Section title="October 17, 2026 Special Town Meeting" className="scroll-mt-24">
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
              <a href={citeHref({ url: d.url })} className="text-[var(--brand)] hover:underline">{d.title}</a>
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

/** 12 weekly bars: distinct meetings mentioning the goal per week, oldest to newest. */
function Spark({ weeks, color }: { weeks: number[]; color: string }) {
  const max = Math.max(1, ...weeks);
  return (
    <svg viewBox="0 0 60 20" className="h-5 w-16 shrink-0" role="img" aria-label={`Meetings per week, last 12 weeks: ${weeks.join(", ")}`}>
      {weeks.map((v, i) => (
        <rect key={i} x={i * 5} y={20 - (v ? Math.max(2, (v / max) * 20) : 1)} width="4" height={v ? Math.max(2, (v / max) * 20) : 1}
          rx="0.5" style={{ fill: v ? color : "#d6d3d1" }} />
      ))}
    </svg>
  );
}

function LevelBadge({ a }: { a?: GoalActivity }) {
  const l = levelOf(a);
  return <span title={LEVEL[l].hint}><StatusPill kind={LEVEL[l].kind} icon={l === "active" ? "TrendingUp" : undefined}>{LEVEL[l].label}</StatusPill></span>;
}

function MiniGoal({ g, a, max, quiet }: { g: Goal; a?: GoalActivity; max: number; quiet?: boolean }) {
  const l = levelOf(a);
  return (
    <li className="rounded-lg border border-stone-200 bg-white px-3 py-2">
      <div className="flex items-start justify-between gap-3">
        <a href={`#${g.goal_id}`} className="text-sm font-medium text-stone-900 hover:underline">{shortTitle(g.title)}</a>
        <span className="flex shrink-0 gap-1"><Judgment g={g} /><LevelBadge a={a} /></span>
      </div>
      <div className="mt-1 flex items-center gap-3 text-xs text-stone-500">
        <Spark weeks={a?.weeks ?? Array(12).fill(0)} color={LEVEL[l].bar} />
        <span>
          {quiet
            ? (a?.last_date ? `Last mentioned ${short(a.last_date)}` : "Not mentioned in any collected meeting")
            : `${a?.m30 ?? 0} meetings in 30 days · ${a?.m90 ?? 0} in 90`}
        </span>
        <span className="ml-auto hidden h-1.5 w-20 overflow-hidden rounded-full bg-stone-100 sm:block" aria-hidden>
          <span className="block h-full" style={{ width: `${((a?.m90 ?? 0) / max) * 100}%`, background: LEVEL[l].bar }} />
        </span>
      </div>
    </li>
  );
}

function shortTitle(t: string) {
  return t.length > 110 ? t.slice(0, 107).replace(/\s+\S*$/, "") + "…" : t;
}

function GoalCard({ g, deep, counts, act, max, hits, ai, articles, rollup, actBy }: {
  g: Goal; deep: boolean; counts?: GoalCounts; act?: GoalActivity; max: number; hits: GoalHit[]; ai: GoalAiItem[];
  articles: WarrantArticle[]; rollup?: Goal[]; actBy?: Map<string, GoalActivity>;
}) {
  const nothing = !counts?.meetings && !g.sources.length && !g.documents.length && !articles.length;
  const l = levelOf(act);
  const kids = rollup?.map((c) => levelOf(actBy?.get(c.goal_id)));
  const latestSource = [...g.sources].sort((a, b) => b.date.localeCompare(a.date))[0];
  return (
    <div id={g.goal_id} className="scroll-mt-24 rounded-lg border border-stone-200 bg-white p-4" style={{ borderLeft: `4px solid ${LEVEL[l].bar}` }}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="max-w-3xl font-medium text-stone-900">{g.title}</h3>
        <div className="flex flex-wrap items-center gap-1">
          {g.sb_liaison && <Badge tone="sky">SB: {g.sb_liaison}</Badge>}
          {g.dept_liaison && <Badge>Dept: {g.dept_liaison}</Badge>}
          {g.comment && <Badge>{g.comment}</Badge>}
          {g.timeline && <Badge>{g.timeline}</Badge>}
          <Judgment g={g} />
          {!rollup && <LevelBadge a={act} />}
        </div>
      </div>

      {rollup ? (
        <p className="mt-2 text-xs text-stone-500">
          {rollup.length} sub-goals: {(["active", "steady", "cooling", "quiet"] as Level[])
            .map((k) => [k, kids!.filter((x) => x === k).length] as const).filter(([, n]) => n)
            .map(([k, n]) => `${n} ${LEVEL[k].label.toLowerCase()}`).join(", ")}.
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
          <Spark weeks={act?.weeks ?? Array(12).fill(0)} color={LEVEL[l].bar} />
          <span><b className="text-stone-700">{act?.m30 ?? 0}</b> meetings in 30 days · <b className="text-stone-700">{act?.m90 ?? 0}</b> in 90 · {act?.total ?? 0} all time</span>
          {act?.last_date && <span>Last mentioned {short(act.last_date)}</span>}
          {latestSource && <span>Latest note source: {latestSource.board}, {short(latestSource.date)}</span>}
          {articles.length > 0 && <span>{articles.length} Town Meeting article{articles.length === 1 ? "" : "s"}</span>}
        </div>
      )}

      {g.status_note && <p className="mt-2 text-sm font-medium text-stone-800">Status: {g.status_note}{g.status_as_of && <span className="font-normal text-stone-500"> (as of {short(g.status_as_of)})</span>}</p>}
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
            <a key={d.url} href={citeHref({ url: d.url })} className="rounded border border-stone-300 px-2 py-1 hover:bg-stone-100">📄 {d.label}</a>
          ))}
          {g.links.map((l2) => (
            <Link key={l2.href} href={l2.href} className="rounded bg-stone-100 px-2 py-1 text-[var(--brand)] hover:underline">{l2.label} →</Link>
          ))}
        </div>
      )}

      {ai.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium uppercase tracking-wide text-stone-500">Latest from meeting summaries</p>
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

      {hits.length > 0 && (deep ? (
        <ul className="mt-2 space-y-2 border-t border-stone-100 pt-2 text-sm">
          {hits.map((h) => (
            <li key={h.doc_id}>
              <p className="text-xs text-stone-500">
                {h.meeting_id
                  ? <Link href={`/meetings/${h.meeting_id}`} className="text-[var(--brand)] hover:underline">{h.board}, {h.meeting_date && short(h.meeting_date)}</Link>
                  : <a href={citeHref({ url: h.url })} className="text-[var(--brand)] hover:underline">{h.title}</a>}
                {" · "}{KIND[h.kind] ?? h.kind}
              </p>
              <p className="text-stone-700"><Highlight text={h.snippet} /></p>
            </li>
          ))}
        </ul>
      ) : (
        <More count={hits.length} noun="" label={`Show ${hits.length} ${hits.length === 1 ? "excerpt" : "excerpts"} from the documents`} className="mt-1 text-xs">
        <ul className="mt-2 space-y-2 border-t border-stone-100 pt-2 text-sm">
          {hits.map((h) => (
            <li key={h.doc_id}>
              <p className="text-xs text-stone-500">
                {h.meeting_id
                  ? <Link href={`/meetings/${h.meeting_id}`} className="text-[var(--brand)] hover:underline">{h.board}, {h.meeting_date && short(h.meeting_date)}</Link>
                  : <a href={citeHref({ url: h.url })} className="text-[var(--brand)] hover:underline">{h.title}</a>}
                {" · "}{KIND[h.kind] ?? h.kind}
              </p>
              <p className="text-stone-700"><Highlight text={h.snippet} /></p>
            </li>
          ))}
        </ul>
        </More>
      ))}
    </div>
  );
}

function TownMeeting({ articles: all, goals }: { articles: WarrantArticle[]; goals: Goal[] }) {
  // the most recent Town Meeting only (warrant_articles holds every meeting since migration 0046)
  const articles = all.filter((a) => a.meeting_key === all[0]?.meeting_key);
  if (!articles.length) return <Empty>No Town Meeting articles loaded.</Empty>;
  const title = new Map(goals.map((g) => [g.goal_id, g.title]));
  const first = articles[0];
  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-600">
        Results are from the Town Clerk&apos;s certified minutes. Recommendations are the Select Board&apos;s and Advisory
        Committee&apos;s votes (for–against–abstain).{" "}
        {first.warrant_url && <a href={citeHref({ url: first.warrant_url })} className="text-[var(--brand)] hover:underline">Warrant (PDF)</a>}
        {first.results_url && <> · <a href={citeHref({ url: first.results_url })} className="text-[var(--brand)] hover:underline">Minutes with results (PDF)</a></>}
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
