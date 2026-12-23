import Link from "next/link";
import { Suspense } from "react";
import { getLiveRuns, getNextRun, getSources } from "@/lib/admin";
import { dailyWindow, fmtWhen } from "@/lib/sources";
import { AdminHeader } from "../admin-header";
import { CustomRunForm, EnrichForm, RunNowButton } from "../run-controls";
import { LiveRuns } from "../run-views";

export const metadata = { title: "Start a run" };

export default function StartRunPage() {
  return <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><StartRun /></Suspense>;
}

/** The one place runs are started by hand: the daily collection now, chosen dates and sources, or enrichment steps. */
async function StartRun() {
  const sources = await getSources();
  const [live, next] = await Promise.all([getLiveRuns(sources), getNextRun()]);
  const enriching = live.some((r) => r.kind === "enrich");
  const collecting = live.some((r) => r.kind !== "catalog" && r.kind !== "enrich");
  const box = "rounded-lg border border-stone-200 bg-white p-5";
  return (
    <>
      <AdminHeader title="Start a run" intro={<>Everything here also runs by itself on the <Link href="/admin/schedule" className="text-[var(--brand)] underline">schedule</Link>. Start one by hand
        when you don&rsquo;t want to wait, or need other dates or only some steps.</>} />
      <div className="space-y-6">
        {live.length > 0 && <div className="space-y-3"><LiveRuns runs={live} sources={sources} /></div>}
        <section className={`${box} flex flex-wrap items-center justify-between gap-4`}>
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold">Collect now</h2>
            <p className="text-sm text-stone-600">The same as the daily run: every source, meetings from the last {dailyWindow(sources)} days.
              {next.next ? ` The next one is ${fmtWhen(next.next)}.` : next.reachable ? " None is scheduled on this instance." : " The worker isn't answering."}</p>
          </div>
          <RunNowButton busy={collecting} main />
        </section>
        <div className="grid items-start gap-6 xl:grid-cols-2">
          <section id="custom" className={`${box} scroll-mt-32 lg:scroll-mt-20`}>
            <h2 className="mb-4 text-lg font-semibold">Collect chosen dates and sources</h2>
            <CustomRunForm sources={sources} busy={collecting} />
          </section>
          <section id="enrichment" className={`${box} scroll-mt-32 lg:scroll-mt-20`}>
            <h2 className="text-lg font-semibold">Run enrichment steps</h2>
            <p className="mb-4 text-sm text-stone-600">Summaries, topic matching, ranking and the weekly picks, over what is already collected.</p>
            <EnrichForm busy={enriching} provider={process.env.AI_PROFILES ? `fallback list (${process.env.AI_PROFILES})` : process.env.AI_PROVIDER ?? null} />
          </section>
        </div>
      </div>
    </>
  );
}
