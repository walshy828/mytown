import Link from "next/link";
import { Suspense } from "react";
import { FilterList } from "@/components/filter-list";
import { Help } from "@/components/help";
import { Icon, StatusPill } from "@/components/visual";
import { getBehind, getTonight, KIND_LABEL, type Tonight } from "@/lib/freshness";
import { fmtAgo } from "@/lib/sources";
import { AdminHeader } from "../../admin-header";
import { CopyPrompt } from "../copy-prompt";

export const metadata = { title: "What's behind" };

export default function BehindPage() {
  return <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><BehindSection /></Suspense>;
}

const ROW = "lg:grid lg:grid-cols-[minmax(0,1fr)_9rem_8rem_minmax(0,15rem)_8rem] lg:items-baseline lg:gap-x-4";

/** What's behind: every AI-written section with material evidence newer than it (lib/freshness.ts). */
async function BehindSection() {
  const [rows, tonight] = await Promise.all([getBehind(), getTonight()]);
  const urgent = rows.filter((r) => r.urgent);
  const kinds = (Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).filter((k) => rows.some((r) => r.kind === k));
  const topicKeys = [...new Set(rows.filter((r) => r.urgent || (r.rank != null && r.rank <= 12)).map((r) => r.kind === "board_profile" ? "" : r.key).filter(Boolean))];
  const shown = [...urgent, ...rows.filter((r) => !r.urgent)];
  return (
    <section className="space-y-4">
      <AdminHeader title={<>What&apos;s behind <Help label="What counts as behind">
          A written section is behind when material evidence came after it: a new meeting item on its topic, or a passage
          judged &ldquo;about&rdquo; it. Passing mentions and re-summaries that say the same thing don&apos;t count. The nightly
          step sends an alert when a Five topic, or one with a decision within 7 days, has been behind for over a week.
        </Help></>} intro="Writing on the site that is older than the record behind it. Readers see the newer meetings meanwhile." />
      {rows.length === 0 ? <p className="text-sm text-stone-600"><StatusPill kind="done">Nothing behind</StatusPill></p> : (
        <>
          {tonight ? <TonightBox t={tonight} /> : topicKeys.length > 0 && (
            <CopyPrompt text={`Refresh the town data: rewrite the topic pages, stories and decision paths that are behind, these first: ${topicKeys.slice(0, 12).join(", ")}. Quote the token estimate before starting.`} />
          )}
          <FilterList url noun="sections" placeholder="Search topics, meetings, boards" empty="Nothing behind matches."
            filters={[{ id: "urgent", label: "Over a week, and urgent", tag: "urgent", icon: <Icon name="TriangleAlert" size={13} /> }, ...kinds.map((k) => ({ id: k, label: KIND_LABEL[k], tag: k }))]}
            head={<div className={`px-4 py-2 ${ROW}`}><span>What</span><span>Section</span><span>Written</span><span>Newer since then</span><span>Behind since</span></div>}
            items={shown.map((r) => ({
              key: `${r.kind}:${r.key}`, text: `${r.title} ${KIND_LABEL[r.kind]} ${r.key}`, tags: [r.kind, ...(r.urgent ? ["urgent"] : [])],
              node: (
                <div className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-sm ${ROW}`}>
                  <span className="min-w-0 basis-full lg:basis-auto">
                    <Link href={r.href} className="font-medium text-[var(--brand)] hover:underline">{r.title}</Link>
                    {r.rank != null && <span className="ml-2 text-xs text-stone-500">#{r.rank}</span>}
                    {r.urgent && <StatusPill kind="urgent" className="ml-2">{r.why}</StatusPill>}
                  </span>
                  <span className="text-stone-700">{KIND_LABEL[r.kind]}</span>
                  <span className="text-stone-600"><span className="lg:hidden">Written </span>{r.written_at ? fmtAgo(r.written_at) : "never"}</span>
                  <span className="text-stone-600">{r.detail}</span>
                  <span className="hidden text-stone-600 lg:block">{r.since ? fmtAgo(r.since) : ""}</span>
                </div>
              ),
            }))} />
        </>
      )}
    </section>
  );
}

const LAYER: Record<string, string> = { dossier: "page", roadmap: "decision path", story: "story", latest: "the latest + next step only" };
const k = (n: number) => `${Math.round(n / 1000).toLocaleString()}K`;

/** Today's share of topic rewrites: spent inside a daily allowance so a busy week spreads over several nights. */
function TonightBox({ t }: { t: Tonight }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4 text-sm">
      <p className="flex flex-wrap items-baseline gap-x-2 font-medium text-stone-900">
        <Icon name="CalendarDays" size={15} className="self-center text-[var(--brand)]" />
        {t.date === new Date().toISOString().slice(0, 10) ? "Today's topic rewrites" : "Topic rewrites, last picked"} ({t.date}): {t.topics.length} topic{t.topics.length === 1 ? "" : "s"}, about {k(t.tokens)} of {k(t.allowance.daily_tokens)} tokens
        <span className="text-xs font-normal text-stone-500">{t.queue} waiting in all · spent without asking: {t.allowance.auto_tiers.join(", ")} impact</span>
      </p>
      {t.topics.length > 0 ? (
        <>
          <ul className="mt-2 space-y-1">
            {t.topics.map((x) => (
              <li key={x.topic_id} className="flex flex-wrap items-baseline gap-x-2">
                <Link href={`/topics/${x.topic_id}`} className="font-medium hover:underline">{x.title}</Link>
                {x.rank != null && <span className="text-xs text-stone-500">#{x.rank}</span>}
                <span className="text-xs text-stone-600">{x.layers.map((l) => LAYER[l] ?? l).join(" + ")} · ~{k(x.tokens)}</span>
                {x.jump.length > 0 && <StatusPill kind="attention">{x.jump.join(", ")}</StatusPill>}
              </li>
            ))}
          </ul>
          <CopyPrompt text="Refresh the town data: rewrite today's topic slice (topics export --tonight for dossiers, then roadmaps, then stories, then the partial latest updates). Quote the token total first." />
        </>
      ) : <p className="mt-1 text-stone-600">Nothing due within today&apos;s allowance.</p>}
      {t.ask.length > 0 && (
        <p className="mt-2 text-xs text-stone-600"><strong className="font-medium">Ask first ({t.ask.length}):</strong>{" "}
          {t.ask.slice(0, 8).map((x) => x.title).join(", ")}{t.ask.length > 8 ? ", …" : ""}. Medium and low impact; not spent without your go-ahead.</p>
      )}
      {t.waiting.length > 0 && (
        <p className="mt-1 text-xs text-stone-500">Waiting ({t.waiting.length}): {t.waiting.slice(0, 8).map((x) => `${x.title} (${x.wait})`).join(", ")}{t.waiting.length > 8 ? ", …" : ""}.</p>
      )}
      <p className="mt-2 text-xs text-stone-500">Set the allowance with <code>towndigest freshness --town southborough-ma --allowance 120000 --auto-tiers high</code>.</p>
    </div>
  );
}
