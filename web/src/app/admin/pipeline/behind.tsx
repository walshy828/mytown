import Link from "next/link";
import { Help } from "@/components/help";
import { Icon, StatusPill } from "@/components/visual";
import { type Behind, KIND_LABEL } from "@/lib/freshness";
import { fmtAgo } from "@/lib/sources";
import { CopyPrompt } from "./copy-prompt";

/** What's behind: every AI-written section with material evidence newer than it (lib/freshness.ts). */
export function BehindSection({ rows }: { rows: Behind[] }) {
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
          {topicKeys.length > 0 && (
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
