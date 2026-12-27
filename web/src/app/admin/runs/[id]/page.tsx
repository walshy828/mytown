import { notFound } from "next/navigation";
import { dbId } from "@/lib/db";
import { Suspense } from "react";
import { FilterList } from "@/components/filter-list";
import { Icon } from "@/components/visual";
import { getRun, getSources, type RunError, type SourceProgress } from "@/lib/admin";
import { causeText, explain, fmtDuration, fmtWhen, kindLabel } from "@/lib/sources";
import { AdminHeader } from "../../admin-header";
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
  const id = dbId((await params).id);
  if (id == null) notFound();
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
  const found = [...new Set(run.items.map((i) => i.source))];
  const types = [...new Set(run.items.map((i) => i.type))];

  return (
    <div className="space-y-8">
      <div>
        <AdminHeader back={{ href: "/admin/runs", label: "Run history" }}
          title={<span className="flex flex-wrap items-center gap-3">{kindLabel(run.kind)} run #{run.id} <StatusBadge status={run.status} /></span>} />
        <dl className="-mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-stone-500">Started</dt>
          <dd>{fmtWhen(run.started_at)} · {run.finished_at ? `took ${fmtDuration(run.started_at, run.finished_at)}` : `running for ${fmtDuration(run.started_at)}`} · {causeText(run.options?.started_by) ?? `by ${run.trigger}`}</dd>
          {windowText(run) && <>
            <dt className="text-stone-500">Meetings</dt>
            <dd>{windowText(run)}{run.options?.explicit_window ? " (chosen dates)" : " (plus each source's own look-back)"}</dd>
          </>}
          {run.options?.label && <><dt className="text-stone-500">Note</dt><dd className="italic">“{run.options.label}”</dd></>}
          <dt className="text-stone-500">Found</dt>
          <dd>{run.new_items} new or changed · {errors.length} error{errors.length === 1 ? "" : "s"} · {notices.length} notice{notices.length === 1 ? "" : "s"}</dd>
        </dl>
      </div>

      {errors.length > 0 && <Problems title="Errors" list={errors} sources={sources} />}

      {run.status === "running" ? <LiveRuns runs={[run]} sources={sources} /> : (
        <section>
          <h2 className="text-lg font-semibold">{run.kind === "enrich" ? "Steps" : "Sources"}, in the order they ran</h2>
          <ul className="mt-2 divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white px-3">
            {steps.map((s) => <StepRow key={s.id} step={s} label={labelFor(sources, s.id)} />)}
          </ul>
          {run.kind === "enrich" && <RunLog progress={run.progress ?? {}} live={false} />}
        </section>
      )}

      {notices.length > 0 && <Problems title="Notices" list={notices} sources={sources} />}

      <section>
        <h2 className="text-lg font-semibold">New and changed</h2>
        {run.items.length === 0 ? <p className="mt-2 text-sm text-stone-500">Nothing new: everything checked was unchanged.</p> : (
          <FilterList className="mt-3" noun="items" placeholder="Search what it found"
            selects={[...(found.length > 1 ? [{ id: "source", label: "Source", options: found.map((f) => ({ value: `s:${f}`, label: labelFor(sources, f) })) }] : []),
              ...(types.length > 1 ? [{ id: "type", label: "Type", options: types.map((t) => ({ value: `t:${t}`, label: t })) }] : [])]}
            items={run.items.map((it, i) => ({
              key: String(i), tags: [`s:${it.source}`, `t:${it.type}`], text: `${it.title ?? it.url} ${it.board ?? ""} ${it.type} ${it.meeting_date ?? ""}`,
              node: (
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 px-4 py-2 text-sm lg:grid lg:grid-cols-[minmax(0,1fr)_14rem_9rem_6rem]">
                  <a href={it.url} target="_blank" rel="noreferrer" className="min-w-0 basis-full text-[var(--brand)] hover:underline lg:truncate">{it.title ?? it.url}</a>
                  <span className="truncate text-xs text-stone-600">{labelFor(sources, it.source)}</span>
                  <span className="text-xs text-stone-600">{it.type}, {it.status}</span>
                  <span className="text-xs tabular-nums text-stone-600">{it.meeting_date}</span>
                </div>
              ),
            }))} />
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

function Problems({ title, list, sources }: { title: string; list: RunError[]; sources: { id: string; label: string }[] }) {
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        {title === "Errors" && <Icon name="TriangleAlert" size={18} className="text-[var(--status-urgent)]" />}{title} <span className="text-sm font-normal text-stone-500">{list.length}</span>
      </h2>
      <FilterList noun={title.toLowerCase()} pageSize={10} placeholder={`Search ${title.toLowerCase()}`} items={list.map((e, i) => {
        const x = explain(e.error);
        const label = sources.find((s) => s.id === e.source)?.label ?? e.source;
        return {
          key: String(i), tags: [], text: `${label} ${e.error}`,
          node: (
            <div className="px-4 py-2.5 text-sm">
              <p><strong className="font-medium">{label}:</strong> {x?.what ?? e.error}</p>
              {x?.todo && <p className="text-stone-600">{x.todo}</p>}
              {x && <p className="break-words text-xs text-stone-500">{e.error}</p>}
              {e.url && <a href={e.url} target="_blank" rel="noreferrer" className="break-all text-xs text-[var(--brand)] hover:underline">{e.url}</a>}
            </div>
          ),
        };
      })} />
    </section>
  );
}
