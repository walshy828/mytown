import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getRun, getSources, type RunError, type RunItem, type SourceProgress } from "@/lib/admin";
import { explain, fmtDuration, fmtWhen, kindLabel } from "@/lib/sources";
import { RunLog } from "../../run-log";
import { LiveRuns, labelFor, StatusBadge, StepRow, windowText } from "../../run-views";

export const metadata = { title: "Run details" };

export default function RunPage({ params }: PageProps<"/admin/runs/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <Run params={params} />
    </Suspense>
  );
}

async function Run({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const sources = await getSources();
  const run = await getRun(sources, id);
  if (!run) notFound();

  const errors = run.errors.filter((e) => e.level !== "notice");
  const notices = run.errors.filter((e) => e.level === "notice");
  // Runs from before progress was recorded: rebuild each source's line from its items and errors.
  const steps: SourceProgress[] = run.progress?.sources?.length ? run.progress.sources : run.sources.map((sid) => {
    const errs = errors.filter((e) => e.source === sid).length;
    return { id: sid, status: errs ? "error" : run.status === "running" ? "waiting" : "ok",
             new: run.items.filter((i) => i.source === sid).length, errors: errs || undefined };
  });
  const bySource = new Map<string, RunItem[]>();
  for (const it of run.items) bySource.set(it.source, [...(bySource.get(it.source) ?? []), it]);

  return (
    <div className="space-y-8">
      <div>
        <Link href="/admin/runs" className="text-sm text-[var(--brand)] hover:underline">← Run history</Link>
        <h2 className="mt-2 flex flex-wrap items-center gap-3 text-xl font-semibold">
          {kindLabel(run.kind)} run #{run.id} <StatusBadge status={run.status} />
        </h2>
        <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-stone-500">Started</dt>
          <dd>{fmtWhen(run.started_at)} · {run.finished_at ? `took ${fmtDuration(run.started_at, run.finished_at)}` : `running for ${fmtDuration(run.started_at)}`} · by {run.trigger}</dd>
          {windowText(run) && <>
            <dt className="text-stone-500">Meetings</dt>
            <dd>{windowText(run)}{run.options?.explicit_window ? " (chosen dates)" : " (plus each source's own look-back)"}</dd>
          </>}
          {run.options?.label && <><dt className="text-stone-500">Note</dt><dd className="italic">“{run.options.label}”</dd></>}
          <dt className="text-stone-500">Found</dt>
          <dd>{run.new_items} new or changed · {errors.length} error{errors.length === 1 ? "" : "s"} · {notices.length} notice{notices.length === 1 ? "" : "s"}</dd>
        </dl>
      </div>

      {run.status === "running" ? <LiveRuns runs={[run]} sources={sources} /> : (
        <section>
          <h3 className="font-semibold">Sources, in the order they ran</h3>
          <ul className="mt-2 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white px-3">
            {steps.map((s) => <StepRow key={s.id} step={s} label={labelFor(sources, s.id)} />)}
          </ul>
          {run.kind === "enrich" && <RunLog progress={run.progress ?? {}} live={false} />}
        </section>
      )}

      {errors.length > 0 && <Problems title="Errors" tone="red" list={errors} sources={sources} />}
      {notices.length > 0 && <Problems title="Notices" tone="amber" list={notices} sources={sources} />}

      <section>
        <h3 className="font-semibold">New and changed</h3>
        {run.items.length === 0 ? <p className="mt-2 text-sm text-stone-500">Nothing new: everything checked was unchanged.</p> : (
          <div className="mt-2 space-y-3">
            {[...bySource].map(([sid, items]) => (
              <details key={sid} open={items.length <= 25} className="rounded-lg border border-stone-200 bg-white">
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{labelFor(sources, sid)} <span className="font-normal text-stone-500">· {items.length}</span></summary>
                <ul className="divide-y divide-stone-100 border-t border-stone-100 text-sm">
                  {items.map((it, i) => (
                    <li key={i} className="flex flex-wrap items-baseline gap-x-3 px-3 py-1.5">
                      <span className="w-24 shrink-0 text-xs text-stone-500">{it.type} · {it.status}</span>
                      <a href={it.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[var(--brand)] hover:underline">{it.title ?? it.url}</a>
                      {it.meeting_date && <span className="text-xs text-stone-500">{it.meeting_date}</span>}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        )}
      </section>

      <details className="text-sm">
        <summary className="cursor-pointer text-stone-500">All counts (for debugging)</summary>
        <table className="mt-2 text-xs">
          <tbody>
            {Object.entries(run.counts).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => (
              <tr key={k}><td className="pr-4 text-stone-500">{k}</td><td className="tabular-nums">{v}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function Problems({ title, tone, list, sources }: { title: string; tone: "red" | "amber"; list: RunError[]; sources: { id: string; label: string }[] }) {
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      <ul className={`mt-2 divide-y rounded-lg border text-sm ${tone === "red" ? "divide-red-100 border-red-200 bg-red-50" : "divide-amber-100 border-amber-200 bg-amber-50"}`}>
        {list.map((e, i) => {
          const x = explain(e.error);
          return (
            <li key={i} className="px-3 py-2">
              <p><strong>{sources.find((s) => s.id === e.source)?.label ?? e.source}:</strong> {e.error}</p>
              {x && <p className="mt-0.5 text-stone-700">{x.what}{x.todo ? ` ${x.todo}` : ""}</p>}
              {e.url && <a href={e.url} target="_blank" rel="noreferrer" className="text-xs text-[var(--brand)] hover:underline">{e.url}</a>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
