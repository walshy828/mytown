/** Server-rendered pieces shared by the admin pages: the live run panel and run lists. */
import Link from "next/link";
import type { RunSummary, SourceInfo, SourceProgress } from "@/lib/admin";
import { causeText, ENRICH_STEPS, fmtAgo, fmtDay, fmtDuration, fmtWhen, kindLabel, STATUS_STYLE } from "@/lib/sources";
import { AutoRefresh } from "./auto-refresh";
import { StopButton } from "./run-controls";
import { RunLog } from "./run-log";

export function StatusBadge({ status }: { status: string }) {
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status] ?? "bg-stone-100"}`}>{status}</span>;
}

export const labelFor = (sources: SourceInfo[], id: string) =>
  sources.find((s) => s.id === id)?.label ?? ENRICH_STEPS.find((s) => s.id === id)?.label ?? id;

/** "All 19 sources", or the chosen ones by name. */
export function sourcesText(run: RunSummary, sources: SourceInfo[]): string {
  const enabled = sources.filter((s) => s.enabled).length;
  if (run.sources.length >= enabled && enabled > 1) return `All ${run.sources.length} sources`;
  const names = run.sources.map((id) => labelFor(sources, id));
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3} more` : names.join(", ");
}

export function windowText(run: RunSummary): string | null {
  if (!run.window_since || !run.window_until) return null;
  return `${fmtDay(run.window_since)} – ${fmtDay(run.window_until)}`;
}

const STEP_ICON: Record<string, string> = {
  ok: "✓", notice: "!", error: "✕", paused: "‖", stopped: "■", waiting: "○", running: "●", skipped: "–",
};

/** An enrichment step's queue: "7 of 30 meetings", a bar, how long the current item has taken and a rough time left. */
function QueueBar({ step }: { step: SourceProgress }) {
  if (!step.queue) return null;
  const done = Math.min(step.processed ?? 0, step.queue);
  const pct = Math.round((done / step.queue) * 100);
  const running = step.status === "running";
  let eta = "";
  if (running && done > 0 && step.started_at) {
    const per = (Date.now() - new Date(step.started_at).getTime()) / done;
    const mins = Math.round((per * (step.queue - done)) / 60000);
    eta = mins >= 1 ? ` · about ${mins} min left` : " · under a minute left";
  }
  return (
    <span className="mt-1 block">
      <span className="flex items-center gap-2">
        <span className="h-1.5 w-40 overflow-hidden rounded bg-stone-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <span className="block h-full bg-sky-500" style={{ width: `${pct}%` }} />
        </span>
        <span className="text-xs tabular-nums text-stone-600">{done} of {step.queue} {step.unit ?? "items"}{eta}</span>
      </span>
      {step.more ? <span className="block text-xs text-stone-500">{step.more} more wait for a later run (per-run limit)</span> : null}
      {step.item_errors ? <span className="block text-xs text-red-700">{step.item_errors} failed</span> : null}
      {running && step.item && step.item_started_at && (
        <span className="block text-xs text-sky-800">on “{step.item}” for {fmtDuration(step.item_started_at)}</span>
      )}
    </span>
  );
}

/** One source's line in a run: how it went, how long it took, what it found. */
export function StepRow({ step, label, live }: { step: SourceProgress; label: string; live?: string | null }) {
  const tone = step.status === "error" ? "text-red-700" : step.status === "notice" ? "text-amber-700"
    : step.status === "running" ? "text-sky-700" : step.status === "ok" ? "text-green-700" : "text-stone-400";
  return (
    <li className="grid grid-cols-[1.25rem_1fr_auto] items-baseline gap-x-2 py-1 text-sm">
      <span aria-hidden className={`text-center ${tone} ${step.status === "running" ? "animate-pulse" : ""}`}>{STEP_ICON[step.status] ?? "·"}</span>
      <span className={step.status === "waiting" ? "text-stone-400" : ""}>
        {label}
        {step.status === "running" && live && <span className="block text-xs text-sky-800">{live}</span>}
        <QueueBar step={step} />
        {step.note && <span className="block text-xs text-stone-500">{step.note}</span>}
      </span>
      <span className="text-right text-xs tabular-nums text-stone-500">
        {step.new ? <span className="text-green-700">{step.new} new · </span> : null}
        {step.errors ? <span className="text-red-700">{step.errors} error{step.errors > 1 ? "s" : ""} · </span> : null}
        {step.notices ? <span className="text-amber-700">{step.notices} notice{step.notices > 1 ? "s" : ""} · </span> : null}
        {step.started_at && step.status !== "waiting" ? fmtDuration(step.started_at, step.finished_at) : step.status === "waiting" ? "waiting" : step.status}
      </span>
    </li>
  );
}

/** Runs going now, with the source each is on and what it is doing, refreshed every few seconds. */
export function LiveRuns({ runs, sources, compact = false }: { runs: RunSummary[]; sources: SourceInfo[]; compact?: boolean }) {
  return (
    <>
      <AutoRefresh active={runs.length > 0} seconds={4} />
      {runs.map((r) => {
        const p = r.progress ?? {};
        const steps = p.sources ?? r.sources.map((id) => ({ id, status: "waiting" as const }));
        const done = p.done ?? 0;
        const total = p.total ?? steps.length;
        const pct = total ? Math.round((done / total) * 100) : 0;
        const quiet = p.updated_at ? (Date.now() - new Date(p.updated_at).getTime()) / 60000 : null;
        const stalled = quiet !== null && quiet > 15;
        const current = p.current ? labelFor(sources, p.current) : null;
        return (
          <div key={r.id} className="rounded-lg border border-sky-200 bg-sky-50/60 p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="relative flex h-2.5 w-2.5" aria-hidden>
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-60" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-sky-600" />
              </span>
              <Link href={`/admin/runs/${r.id}`} className="font-medium hover:underline">
                {kindLabel(r.kind)} run #{r.id}
              </Link>
              <span className="text-sm text-stone-600">started {fmtAgo(r.started_at)} · {fmtDuration(r.started_at)} so far</span>
              {causeText(r.options?.started_by) && <span className="text-sm text-stone-600">{causeText(r.options?.started_by)}</span>}
              {r.options?.label && <span className="text-sm italic text-stone-600">“{r.options.label}”</span>}
              <div className="ml-auto"><StopButton run={r.id} requested={r.stop_requested} /></div>
            </div>
            <div className="mt-3 flex items-center gap-3 text-sm">
              <div className="h-2 flex-1 overflow-hidden rounded bg-white" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-sky-600 transition-all" style={{ width: `${pct}%` }} />
              </div>
              <span className="tabular-nums text-stone-600">{done} of {total} {r.kind === "enrich" ? "steps" : "sources"}</span>
            </div>
            {stalled ? (
              <p className="mt-2 text-sm text-amber-800">
                Nothing has changed for {Math.round(quiet!)} minutes. A worker restart ends a run; the next worker start marks it interrupted.
              </p>
            ) : current ? (
              <p className="mt-2 text-sm text-sky-950"><strong>Now:</strong> {current}{p.detail ? ` — ${p.detail}` : ""}</p>
            ) : null}
            {windowText(r) && <p className="mt-1 text-xs text-stone-500">Meetings from {windowText(r)}</p>}
            {!compact && (
              <ul className="mt-3 divide-y divide-sky-100 rounded border border-sky-100 bg-white px-3">
                {steps.map((s) => <StepRow key={s.id} step={s} label={labelFor(sources, s.id)} live={s.id === p.current ? p.detail : null} />)}
              </ul>
            )}
            {!compact && r.kind === "enrich" && <RunLog progress={p} live />}
          </div>
        );
      })}
    </>
  );
}

const RUN_GRID = "lg:grid lg:grid-cols-[9rem_5rem_11rem_4.5rem_minmax(0,1fr)_3rem_7.5rem] lg:items-baseline lg:gap-x-3";

/** Runs, one line each on a desktop and a short block on a phone, linking to the run's page. */
export function RunTable({ runs, sources }: { runs: RunSummary[]; sources: SourceInfo[] }) {
  if (!runs.length) return <p className="rounded-lg border border-dashed border-stone-300 p-4 text-sm text-stone-600">No runs here.</p>;
  return (
    <div className="overflow-hidden rounded-lg border border-stone-200 bg-white text-sm">
      <div aria-hidden className={`hidden border-b border-stone-200 bg-stone-50 px-4 py-2 text-xs text-stone-500 ${RUN_GRID}`}>
        <span>Run</span><span>Status</span><span>Started</span><span>Took</span><span>What it covered</span><span className="text-right">New</span><span className="text-right">Problems</span>
      </div>
      <ul className="divide-y divide-stone-100">
        {runs.map((r) => (
          <li key={r.id} className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-stone-50 ${RUN_GRID}`}>
            <span className="whitespace-nowrap">
              <Link href={`/admin/runs/${r.id}`} className="font-medium text-[var(--brand)] hover:underline">#{r.id}</Link>
              <span className="ml-2 text-xs text-stone-500">{kindLabel(r.kind)}</span>
            </span>
            <span><StatusBadge status={r.status} /></span>
            <span className="whitespace-nowrap text-stone-600">{fmtWhen(r.started_at)}</span>
            <span className="hidden whitespace-nowrap tabular-nums text-stone-600 lg:block">{fmtDuration(r.started_at, r.finished_at)}</span>
            <span className="min-w-0 basis-full text-stone-600 lg:basis-auto">
              <span>{sourcesText(r, sources)}</span>
              {r.options?.explicit_window && windowText(r) && <span className="block text-xs text-stone-500">{windowText(r)}</span>}
              {causeText(r.options?.started_by) && <span className="block text-xs text-stone-500">{causeText(r.options?.started_by)}</span>}
              {r.options?.label && <span className="block text-xs italic text-stone-500">“{r.options.label}”</span>}
            </span>
            <span className="tabular-nums text-stone-600 lg:text-right">{r.new_items.toLocaleString()}<span className="lg:hidden"> new</span></span>
            <span className="text-xs lg:text-right">
              {r.error_count ? <span className="text-[var(--status-urgent)]">{r.error_count} error{r.error_count > 1 ? "s" : ""}</span> : null}
              {r.error_count && r.notice_count ? ", " : null}
              {r.notice_count ? <span className="text-stone-600">{r.notice_count} notice{r.notice_count > 1 ? "s" : ""}</span> : null}
              {!r.error_count && !r.notice_count ? <span className="hidden text-stone-500 lg:inline">none</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
