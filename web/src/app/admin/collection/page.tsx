import Link from "next/link";
import { Suspense } from "react";
import { getHolds, getLiveRuns, getNextRun, getSources, getSourceStatus } from "@/lib/admin";
import { dailyWindow, DATED_TYPES, fmtAgo, fmtDay, fmtWhen, GROUPS } from "@/lib/sources";
import { getEnrichRuns } from "@/lib/topics-admin";
import { CustomRunForm, EnrichForm, RunNowButton } from "../run-controls";
import { LiveRuns, labelFor, StatusBadge } from "../run-views";

export const metadata = { title: "Collection" };

const Loading = () => <p className="text-sm text-stone-400">Loading…</p>;

export default function CollectionPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Collection />
    </Suspense>
  );
}

async function Collection() {
  const sources = await getSources();
  const [live, nextRun, status, { holds, tooLarge }] = await Promise.all([
    getLiveRuns(sources), getNextRun(), getSourceStatus(), getHolds(),
  ]);
  const enriching = (await getEnrichRuns(1)).some((r) => r.status === "running" && !r.finished_at);
  const collecting = live.some((r) => r.kind !== "catalog");
  const held = new Map(holds.map((h) => [h.source_id, h]));
  const ytHold = holds.find((h) => h.kind === "youtube_cooldown");

  return (
    <div className="space-y-10">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Run the collection</h2>
        <div className="grid gap-4 md:grid-cols-[1fr_2fr]">
          <div className="rounded-lg border border-stone-200 bg-white p-4">
            <h3 className="font-medium">Run now</h3>
            <p className="mt-1 text-sm text-stone-600">
              Same as the daily run: every source, meetings from the last {dailyWindow(sources)} days.
              {nextRun.next ? <> Next scheduled: {fmtWhen(nextRun.next)}.</> : nextRun.reachable && <> No daily run is scheduled on this instance.</>}
            </p>
            <div className="mt-3"><RunNowButton busy={collecting} /></div>
          </div>
          <details className="group rounded-lg border border-stone-200 bg-white p-4" open={!collecting}>
            <summary className="cursor-pointer list-none font-medium">
              Custom run <span className="text-sm font-normal text-stone-500">· choose the dates and which sources to check
              (replaces the old 180-day backfill)</span>
            </summary>
            <div className="mt-3"><CustomRunForm sources={sources} busy={collecting} /></div>
          </details>
        </div>
        {live.length > 0 && <div className="space-y-3"><h3 className="text-sm font-medium text-stone-500">Running now</h3><LiveRuns runs={live} sources={sources} /></div>}
      </section>

      <section id="enrichment" className="space-y-3 scroll-mt-4">
        <h2 className="text-lg font-semibold">Run the enrichment</h2>
        <p className="text-sm text-stone-600">
          Summaries, headlines, previews, topic matching, ranking and the weekly picks. It runs by itself after the daily collection; run
          it here when you want only certain steps now. Progress shows on Overview and in Run history.
        </p>
        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <EnrichForm busy={enriching} provider={process.env.AI_PROFILES ? `fallback list (${process.env.AI_PROFILES})` : process.env.AI_PROVIDER ?? null} />
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Sources</h2>
        <p className="mt-1 text-sm text-stone-600">
          Each source&apos;s last check and what it found. Meeting sources (dated) keep to a run&apos;s dates; the rest look at
          their whole page or list every time. Click a run number for the details.
        </p>
        <div className="mt-3 space-y-4">
          {GROUPS.map((g) => {
            const list = sources.filter((s) => s.group === g.key);
            if (!list.length) return null;
            return (
              <div key={g.key} className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
                <h3 className="border-b border-stone-100 bg-stone-50 px-3 py-2 text-sm font-medium">{g.label}</h3>
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-stone-100">
                    {list.map((s) => {
                      const st = status.get(s.id);
                      const hold = held.get(s.id) ?? (s.type === "youtube_channel" ? ytHold : undefined);
                      const state = !s.enabled ? "off" : hold ? "paused" : !st ? "never" : st.failed ? "error"
                        : st.status === "notice" ? "notice" : "ok";
                      return (
                        <tr key={s.id}>
                          <td className="w-1/3 px-3 py-2">
                            {s.label}
                            <span className="block text-xs text-stone-400">
                              {s.id}{DATED_TYPES.has(s.type) ? " · dated" : ""}
                              {s.lookback ? ` · looks back ${s.lookback} days` : ""}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            {state === "never" || state === "off" ? <span className="text-xs text-stone-400">{state === "off" ? "turned off" : "not run yet"}</span>
                              : <StatusBadge status={state} />}
                          </td>
                          <td className="px-3 py-2 text-stone-600">
                            {hold ? <span className="text-amber-800">waiting until {fmtWhen(hold.until)}</span>
                              : st ? <>checked {fmtAgo(st.at)} in <Link href={`/admin/runs/${st.run_id}`} className="text-[var(--brand)] hover:underline">#{st.run_id}</Link></> : null}
                          </td>
                          <td className="px-3 py-2 text-right text-xs tabular-nums text-stone-500">
                            {st ? <>{st.new} new last run · {st.new_30d} in 30 days</> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      </section>

      <section id="too-large">
        <h2 className="text-lg font-semibold">Files too large to download</h2>
        <p className="mt-1 text-sm text-stone-600">
          A file over its source&apos;s size limit (<code>max_pdf_mb</code> in the town config) is noted once and skipped
          on later runs. Raise the limit and the next run that covers the meeting downloads it.
        </p>
        {tooLarge.length === 0 ? <p className="mt-2 text-sm text-stone-500">None.</p> : (
          <ul className="mt-2 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white text-sm">
            {tooLarge.map((f) => (
              <li key={`${f.source_id}:${f.key}`} className="flex flex-wrap items-baseline gap-x-3 px-3 py-2">
                <a href={f.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 text-[var(--brand)] hover:underline">{f.title || f.url}</a>
                <span className="text-xs text-stone-500">
                  {f.bytes ? `${Math.round(f.bytes / 1024 / 1024)} MB` : "size unknown"} · limit {f.limit_mb} MB · {labelFor(sources, f.source_id)}
                  {f.meeting_date ? ` · meeting ${fmtDay(f.meeting_date)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
