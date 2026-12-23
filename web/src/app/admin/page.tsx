import Link from "next/link";
import { Suspense } from "react";
import { CopyText } from "@/components/copy-text";
import { Fold } from "@/components/fold";
import { Icon, StatusPill } from "@/components/visual";
import { getLiveRuns, getNextRun, getRunHistory, getSources } from "@/lib/admin";
import { getOtherTasks, getYourTasks, type Task } from "@/lib/admin-attention";
import { ADMIN_PAGES } from "@/lib/admin-nav";
import { getCatalogProgress, getOcrQueue } from "@/lib/catalog";
import { fmtAgo, fmtWhen } from "@/lib/sources";
import { AdminHeader, BTN, BTN_MAIN } from "./admin-header";
import { RunNowButton } from "./run-controls";
import { LiveRuns, RunTable, StatusBadge } from "./run-views";

export const metadata = { title: "Overview" };

/** The admin's inbox: what waits for you, each with the one button that starts it; then what to hand off; then status. */
export default function AdminOverview() {
  return (
    <>
      <AdminHeader title="Overview" intro="What needs you first. Each button opens the first item, and finishing one queue leads to the next." />
      <div className="grid gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-8">
          <Suspense fallback={<Skeleton title="Waiting for you" />}><Yours /></Suspense>
          <Suspense fallback={<Skeleton title="To hand off" />}><Others /></Suspense>
        </div>
        <aside className="min-w-0"><Suspense fallback={<Skeleton title="How it's running" />}><Status /></Suspense></aside>
        <div className="min-w-0 xl:col-span-2"><Suspense fallback={null}><Recent /></Suspense></div>
      </div>
    </>
  );
}

function Skeleton({ title }: { title: string }) {
  return <section aria-busy><h2 className="text-lg font-semibold">{title}</h2><div className="mt-3 h-24 animate-pulse rounded-lg bg-stone-200/50" /></section>;
}

const pageIcon = (t: Task) => ADMIN_PAGES.find((p) => p.id === t.page)?.icon ?? "Circle";

async function Yours() {
  const tasks = await getYourTasks();
  return (
    <section aria-labelledby="yours">
      <h2 id="yours" className="text-lg font-semibold">Waiting for you</h2>
      {tasks.length === 0 ? (
        <p className="mt-3 flex items-center gap-2 rounded-lg border border-stone-200 bg-white p-5 text-sm">
          <Icon name="Check" size={18} className="text-[var(--status-done)]" />Nothing. Every queue is clear and the last daily run was clean.
        </p>
      ) : (
        <ol className="mt-3 divide-y divide-stone-100 overflow-hidden rounded-lg border border-stone-200 bg-white">
          {tasks.map((t, i) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:flex-nowrap">
              <Icon name={pageIcon(t)} size={20} className="hidden text-[var(--brand)] sm:block" />
              <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">{t.title}{t.tone === "urgent" && <StatusPill kind="urgent">Fix first</StatusPill>}</p>
                <p className="mt-0.5 text-sm text-stone-600">{t.why}</p>
              </div>
              <Link href={t.href} className={`${i === 0 ? BTN_MAIN : BTN} w-full sm:w-auto`}>{t.cta}<Icon name="ArrowRight" size={15} /></Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

async function Others() {
  const tasks = await getOtherTasks();
  const hand = tasks.filter((t) => t.who === "handoff"), auto = tasks.filter((t) => t.who === "auto");
  return (
    <div className="space-y-4">
      {hand.length > 0 && (
        <section aria-labelledby="handoff">
          <h2 id="handoff" className="text-lg font-semibold">To hand off</h2>
          <p className="mt-0.5 text-sm text-stone-600">Copy the prompt, paste it into Claude Code, and it reports the cost before it starts.</p>
          <ul className="mt-3 divide-y divide-stone-100 overflow-hidden rounded-lg border border-stone-200 bg-white">
            {hand.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-60"><p className="font-medium">{t.title}</p><p className="text-stone-600">{t.why}</p></div>
                <div className="flex flex-wrap items-center gap-3">
                  <Link href={t.href} className="text-[var(--brand)] hover:underline">{t.cta}</Link>
                  {t.prompt && <CopyText text={t.prompt} label="Copy prompt" />}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {auto.length > 0 && (
        <Fold id="handled" title="Already handled" gist={`${auto.length} thing${auto.length === 1 ? "" : "s"}, nothing for you to do`}>
          <ul className="space-y-3 text-sm">
            {auto.map((t) => (
              <li key={t.id}><p className="font-medium">{t.title}</p>
                <p className="text-stone-600">{t.why} <Link href={t.href} className="text-[var(--brand)] hover:underline">{t.cta}</Link></p></li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}

async function Status() {
  const sources = await getSources();
  const [live, next, [lastDaily], [lastEnrich], catalog, ocr] = await Promise.all([
    getLiveRuns(sources), getNextRun(), getRunHistory(sources, { kind: "daily", limit: 2 }).then((r) => r.filter((x) => x.status !== "running")),
    getRunHistory(sources, { kind: "enrich", limit: 2 }).then((r) => r.filter((x) => x.status !== "running")), getCatalogProgress(), getOcrQueue(),
  ]);
  const collecting = live.some((r) => r.kind !== "catalog" && r.kind !== "enrich");
  return (
    <section aria-labelledby="status" className="space-y-3">
      <h2 id="status" className="text-lg font-semibold">{live.length ? "Running now" : "How it's running"}</h2>
      {live.length > 0 && <LiveRuns runs={live} sources={sources} compact />}
      <dl className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white text-sm">
        <Line label="Next daily run" href="/admin/schedule">{next.next ? fmtWhen(next.next) : next.reachable ? "Not scheduled here" : "Unknown: the worker isn't answering"}</Line>
        <Line label="Last daily run" href={lastDaily ? `/admin/runs/${lastDaily.id}` : "/admin/runs"}>
          {lastDaily ? <><StatusBadge status={lastDaily.status} /> {fmtAgo(lastDaily.started_at)}, {lastDaily.new_items} new</> : "None yet"}
        </Line>
        <Line label="Last enrichment" href={lastEnrich ? `/admin/runs/${lastEnrich.id}` : "/admin/runs?kind=enrich"}>
          {lastEnrich ? <><StatusBadge status={lastEnrich.status} /> {fmtAgo(lastEnrich.started_at)}</> : "None yet"}
        </Line>
        <Line label="Documents" href="/admin/documents">
          {catalog.to_read.toLocaleString()} to download, {ocr.queued.toLocaleString()} to read
        </Line>
      </dl>
      <div className="flex flex-wrap items-start gap-2">
        <RunNowButton busy={collecting} />
        <Link href="/admin/run" className={BTN}>Choose what to run</Link>
      </div>
    </section>
  );
}

function Line({ label, href, children }: { label: string; href: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-2.5">
      <dt className="text-xs text-stone-500"><Link href={href} className="hover:underline">{label}</Link></dt>
      <dd>{children}</dd>
    </div>
  );
}

async function Recent() {
  const sources = await getSources();
  const recent = await getRunHistory(sources, { limit: 5 });
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">Recent runs</h2>
        <Link href="/admin/runs" className="text-sm text-[var(--brand)] hover:underline">Run history</Link>
      </div>
      <RunTable runs={recent} sources={sources} />
    </section>
  );
}
