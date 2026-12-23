import Link from "next/link";
import { Icon } from "@/components/visual";
import { Help } from "@/components/help";
import { More } from "@/components/more";
import { Suspense } from "react";
import { fmtTokens, getAiBudget, sumBucket, TIERS, type AiBudget, type Bucket, type Tier } from "@/lib/ai-budget";
import { fmtAgo } from "@/lib/sources";
import { AdminHeader } from "../../admin-header";
import { CopyPrompt } from "../copy-prompt";
import { RecountButton } from "../recount";

export const metadata = { title: "AI work and tokens" };

export default function AiBudgetPage() {
  return <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><AiBudgetSection /></Suspense>;
}

const TIER_LABEL: Record<Tier, { label: string; note: string }> = {
  high: { label: "High impact", note: "Feeds the Five or a top-15 topic, an upcoming meeting, or a recent high-value document. Do these first." },
  medium: { label: "Medium", note: "Feeds a topic or is recent. Worth doing once the high tier is clear." },
  low: { label: "Low (catch-up)", note: "Old, not linked to any topic, or a small change to a page. Only with tokens to spare." },
  skip: { label: "Skipped", note: "No value for the site: property and assessment listings, no readable text, or marked not worth reading. Never exported unless you ask for that document." },
};

/** Output tokens cost about five times input tokens on every Claude model, so "weight" = in + 5 × out. */
const weight = (b: Bucket) => b.in_tokens + 5 * b.out_tokens;

function Cell({ b, max, muted }: { b?: Bucket | null; max: number; muted?: boolean }) {
  if (!b || !b.items) return <td className="p-3 text-stone-400">—</td>;
  const w = Math.max(2, Math.round((weight(b) / max) * 100));
  return (
    <td className="p-3 align-top">
      <div className={muted ? "text-stone-500" : ""}><strong className="font-medium">{b.items.toLocaleString()}</strong>
        <span className="text-xs text-stone-500"> items</span></div>
      <div className="text-xs text-stone-600">{fmtTokens(b.in_tokens)} in · {fmtTokens(b.out_tokens)} out</div>
      {b.raw_tokens ? <div className="text-xs text-stone-500">{fmtTokens(b.raw_tokens)} not read</div> : null}
      {!muted && <div className="mt-1 h-1.5 w-full rounded bg-stone-100"><div className="h-1.5 rounded bg-stone-500" style={{ width: `${w}%` }} /></div>}
    </td>
  );
}

async function AiBudgetSection() {
  const { budget, spent } = await getAiBudget();
  if (!budget) {
    return (
      <section className="rounded-lg border border-stone-200 bg-white p-4 text-sm">
        <AdminHeader title="AI work and tokens" />
        <p className="mt-2 text-stone-600">Not counted yet. It is counted by the nightly enrichment run (step &ldquo;AI work budget&rdquo;).</p>
        <RecountButton />
      </section>
    );
  }
  const spentBy = new Map<string, Bucket & { estimated: boolean }>();
  for (const s of spent) {
    const o = spentBy.get(s.pass) ?? { items: 0, in_tokens: 0, out_tokens: 0, estimated: false };
    spentBy.set(s.pass, { items: o.items + s.items, in_tokens: o.in_tokens + s.in_tokens, out_tokens: o.out_tokens + s.out_tokens,
      estimated: o.estimated || s.estimated });
  }
  const all = budget.passes.flatMap((p) => [...TIERS.filter((t) => t !== "skip").map((t) => p.tiers[t]), p.weekly, spentBy.get(p.id)]);
  const max = Math.max(1, ...all.filter(Boolean).map((b) => weight(b as Bucket)));
  const tot = (t: Tier) => sumBucket(budget.passes.map((p) => p.tiers[t]));
  const weekly = sumBucket(budget.passes.map((p) => p.weekly));
  const spentAll = sumBucket([...spentBy.values()]);
  const skipped = tot("skip");

  return (
    <section className="space-y-4">
      <AdminHeader title={<>AI work and tokens <Help label="How tokens are estimated">
          From the text the model actually reads (after cleaning: headers, page numbers and runs of spaces removed), at{" "}
          {budget.chars_per_token} characters per token, plus a fixed cost per task (instructions, topic list, the check).
          Output is the average of recent outputs. Output tokens cost about five times input, so the bars weigh them that
          way. &ldquo;Spent&rdquo; is exact for the nightly API steps and estimated for Claude Code agents, whose usage
          never reaches the app.
        </Help></>}
        intro="What each AI step has waiting, what it would cost and what it is worth. Do the high tier first; the low tier is catch-up."
        actions={<span className="text-sm text-stone-600">Counted {fmtAgo(budget.computed_at)}. <RecountButton inline /></span>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Total title="High impact waiting" b={tot("high")} note="Do these next" />
        <Total title="Medium + low (catch-up)" b={sumBucket([tot("medium"), tot("low")])} note="Optional, as tokens allow" />
        <Total title="Running cost per week" b={weekly} note="New documents, meetings and topic changes, once caught up" />
        <Total title="Spent in the last 30 days" b={spentAll} note={spentAll.items ? "Recorded per output (agents estimated)" : "Recording started with this page"} />
      </div>

      <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="p-3">Step</th>
              {TIERS.map((t) => (
                <th key={t} className="p-3">
                  <span className="inline-flex items-center gap-1">{TIER_LABEL[t].label}<Help label={`What ${TIER_LABEL[t].label} means`}>{TIER_LABEL[t].note}</Help></span>
                </th>
              ))}
              <th className="p-3">Per week</th>
              <th className="p-3">Spent, 30 days</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {budget.passes.map((p) => (
              <tr key={p.id}>
                <td className="p-3 align-top"><div className="font-medium">{p.label}</div><div className="text-xs text-stone-500">{p.model}</div></td>
                {TIERS.map((t) => <Cell key={t} b={p.tiers[t]} max={max} muted={t === "skip"} />)}
                <Cell b={p.weekly} max={max} />
                <Cell b={spentBy.get(p.id)} max={max} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {skipped.items > 0 && (
        <p className="text-xs text-stone-500">Skipped: {skipped.items} documents ({fmtTokens(skipped.raw_tokens ?? 0)} tokens of raw text) are
          left out as having no value for the site. To include one, card it by id.</p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-medium"><Icon name="FileText" size={15} />Document cards to write first</h3>
          <ol className="mt-2 space-y-2 text-sm">
            {budget.top.cards.slice(0, 5).map((d) => <CardRow key={d.id} d={d} />)}
          </ol>
          <More count={budget.top.cards.length - 5} noun=""><ol className="space-y-2 text-sm">{budget.top.cards.slice(5).map((d) => <CardRow key={d.id} d={d} />)}</ol></More>
          <CopyPrompt text="Refresh the town data: write document cards for the high-impact tier only (cards --export DIR --tier high), highest first, with Haiku town-reader agents. Report the token estimate before starting." />
        </div>
        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-medium"><Icon name="BookOpen" size={15} />Topic pages: due now, and waiting</h3>
          <p className="mt-1 text-xs text-stone-500">A page is rewritten when its new evidence is material (top topics, a new meeting item,
            3+ new passages, editor additions). The rest wait, so one later rewrite covers more evidence.</p>
          <ol className="mt-2 space-y-2 text-sm">
            {budget.top.dossiers.slice(0, 5).map((d) => <PageRow key={d.topic_id} d={d} />)}
          </ol>
          <More count={budget.top.dossiers.length - 5} noun=""><ol className="space-y-2 text-sm">{budget.top.dossiers.slice(5).map((d) => <PageRow key={d.topic_id} d={d} />)}</ol></More>
          <CopyPrompt text="Refresh the town data: rewrite the topic pages that are due (topics export --dossier DIR; the gate leaves out pages with only minor new evidence), Five topics first, with Sonnet town-writer agents. Report the token estimate before starting." />
        </div>
      </div>
    </section>
  );
}

function Total({ title, b, note }: { title: string; b: Bucket; note: string }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4">
      <h3 className="text-sm font-medium text-stone-500">{title}</h3>
      <p className="mt-2 text-sm"><strong className="text-lg font-semibold">{fmtTokens(b.in_tokens + b.out_tokens)}</strong> tokens</p>
      <p className="text-xs text-stone-600">{b.items.toLocaleString()} items · {fmtTokens(b.in_tokens)} in · {fmtTokens(b.out_tokens)} out</p>
      <p className="mt-1 text-xs text-stone-500">{note}</p>
    </div>
  );
}

function CardRow({ d }: { d: AiBudget["top"]["cards"][number] }) {
  return (
              <li>
                <Link href={`/documents/${d.id}`} className="hover:underline">{d.title}</Link>
                <span className="text-xs text-stone-500"> · {TIER_LABEL[d.tier].label.toLowerCase()} · {d.parts} part{d.parts > 1 ? "s" : ""} · ~{fmtTokens(d.in_tokens)} in</span>
                <div className="text-xs text-stone-500">{d.why.join(", ")}</div>
              </li>
  );
}

function PageRow({ d }: { d: AiBudget["top"]["dossiers"][number] }) {
  return (
              <li>
                <Link href={`/topics/${d.topic_id}`} className="hover:underline">{d.topic_id}</Link>
                <span className="text-xs text-stone-500"> · {d.due ? "due" : "waits"} · {TIER_LABEL[d.tier].label.toLowerCase()} · ~{fmtTokens(d.in_tokens)} in</span>
                <div className="text-xs text-stone-500">{d.why.join(", ")}</div>
              </li>
  );
}
