import Link from "next/link";
import { Help } from "@/components/help";
import { Icon, StatusPill } from "@/components/visual";
import { type Behind, KIND_LABEL, type Tonight } from "@/lib/freshness";
import { fmtAgo } from "@/lib/sources";
import { CopyPrompt } from "./copy-prompt";

/** What's behind: every AI-written section with material evidence newer than it (lib/freshness.ts). */
export function BehindSection({ rows, tonight }: { rows: Behind[]; tonight: Tonight | null }) {
  const urgent = rows.filter((r) => r.urgent);
  const byKind = Object.entries(KIND_LABEL).map(([k, label]) => ({ k, label, n: rows.filter((r) => r.kind === k).length })).filter((x) => x.n);
  const topicKeys = [...new Set(rows.filter((r) => r.urgent || (r.rank != null && r.rank <= 12)).map((r) => r.kind === "board_profile" ? "" : r.key).filter(Boolean))];
  const shown = [...urgent, ...rows.filter((r) => !r.urgent)].slice(0, 40);
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Icon name="Clock" size={18} className="text-[var(--brand)]" />What&apos;s behind
        <Help label="What counts as behind">
          A written section is behind when material evidence came after it: a new meeting item on its topic, or a passage
          judged &ldquo;about&rdquo; it. Passing mentions and re-summaries that say the same thing don&apos;t count. Pages show
          readers the newer meetings meanwhile. The nightly &ldquo;What&apos;s behind&rdquo; step sends an alert when a Five
          topic, or one with a decision within 7 days, has been behind for over a week.
        </Help>
      </h2>
      {rows.length === 0 ? <p className="text-sm text-stone-600"><StatusPill kind="done">Nothing behind</StatusPill></p> : (
        <>
          <p className="flex flex-wrap gap-2 text-sm">
            {urgent.length > 0 && <StatusPill kind="urgent">{urgent.length} urgent</StatusPill>}
            {byKind.map((x) => <span key={x.k} className="rounded-full border border-stone-200 bg-white px-2 py-0.5 text-xs text-stone-700">{x.label}: {x.n}</span>)}
          </p>
          {tonight ? <TonightBox t={tonight} /> : topicKeys.length > 0 && (
            <CopyPrompt text={`Refresh the town data: rewrite the topic pages, stories and decision paths that are behind, these first: ${topicKeys.slice(0, 12).join(", ")}. Quote the token estimate before starting.`} />
          )}
          <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
                <tr><th className="p-3">What</th><th className="p-3">Section</th><th className="p-3">Written</th><th className="p-3">Newer since then</th><th className="p-3">Behind since</th></tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {shown.map((r) => (
                  <tr key={`${r.kind}:${r.key}`} className="align-top">
                    <td className="p-3">
                      <Link href={r.href} className="font-medium hover:underline">{r.title}</Link>
                      {r.rank != null && <span className="ml-2 text-xs text-stone-500">#{r.rank}</span>}
                      {r.urgent && <div className="mt-1"><StatusPill kind="urgent">{r.why}</StatusPill></div>}
                    </td>
                    <td className="p-3 whitespace-nowrap text-stone-700">{KIND_LABEL[r.kind]}</td>
                    <td className="p-3 whitespace-nowrap text-stone-600">{r.written_at ? fmtAgo(r.written_at) : "never"}</td>
                    <td className="p-3 text-stone-700">{r.detail}</td>
                    <td className="p-3 whitespace-nowrap text-stone-600">{r.since ? fmtAgo(r.since) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > shown.length && <p className="text-xs text-stone-500">{rows.length - shown.length} more, lower ranked.</p>}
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
