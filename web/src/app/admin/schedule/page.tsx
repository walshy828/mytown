import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { Icon, IconHeading, StatusPill } from "@/components/visual";
import { getSources } from "@/lib/admin";
import { KINDS, runs, type Schedule as Sched, when } from "@/lib/schedule-shape";
import { getLastScheduled, getScheduleStatus, localInput, stepLabel } from "@/lib/schedules";
import { ENRICH_STEPS, fmtWhen } from "@/lib/sources";
import { AdminHeader } from "../admin-header";
import { AddSchedule, type FormOptions, PauseButton, RunsOnForm, ScheduleButtons, ScheduleForm } from "./schedule-forms";

export const metadata = { title: "Schedule" };

export default function SchedulePage() {
  return (
    <>
      <AdminHeader title="Schedule" intro="What runs on its own and when: collections, enrichment steps and the digest, each as many times as you like. Runs never overlap; one that comes due during another waits its turn." />
      <Suspense fallback={<Loading />}><Schedule /></Suspense>
    </>
  );
}

async function Schedule() {
  const [st, last, sourceInfo] = await Promise.all([getScheduleStatus(), getLastScheduled(), getSources()]);
  if (!st) {
    return (
      <p className="max-w-2xl text-sm text-stone-700">
        The worker isn&rsquo;t answering (or is an older version than this page), so the schedules can&rsquo;t be read or changed. Start it (<code>towndigest serve</code>,
        or the <code>worker</code> service) and reload.
      </p>
    );
  }
  const s = st.settings;
  const minLocal = localInput(new Date().toISOString(), st.timezone);
  const sourceLabel = (id: string) => sourceInfo.find((x) => x.id === id)?.label ?? id;
  const opts: FormOptions = {
    // The worker's list, so a step this page has no words for can still be ticked and isn't lost on save.
    steps: st.enrich_steps.map((id) => { const x = ENRICH_STEPS.find((e) => e.id === id); return { id, label: x?.label ?? id, note: x?.note ?? "", ai: x?.ai ?? false }; }),
    sources: st.sources.map((id) => ({ id, label: sourceLabel(id) })),
    others: s.schedules.map(({ id, name }) => ({ id, name })), minLocal, tz: st.timezone,
  };
  const rows = inOrder(s.schedules, (id) => st.next[id]?.next ?? null);
  const state = !st.scheduler
    ? { kind: "quiet" as const, label: "Scheduler not running", note: "This worker was started with --no-scheduler." }
    : st.active
      ? { kind: "done" as const, label: "Runs here", note: st.why }
      : s.paused
        ? { kind: "attention" as const, label: "Paused", note: st.why }
        : { kind: "quiet" as const, label: "Not run here", note: st.why };

  return (
    <div className="space-y-10">
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Schedules</h2>
          <p className="text-sm text-stone-600">{st.timezone} time. Changes apply within 30 seconds, no restart.
            {!st.active && <> <StatusPill kind="attention">{state.label}</StatusPill></>}</p>
        </div>
        {rows.map(({ s: sc, depth }) => {
          const nx = st.next[sc.id], lr = last[sc.id], kind = KINDS.find((k) => k.key === sc.kind)!;
          const works = runs(sc, s.schedules);
          const unknown = (sc.steps ?? []).filter((x) => !st.enrich_steps.includes(x));
          const what = sc.kind === "enrich" ? (sc.steps ?? []).map(stepLabel).join(" → ")
            : sc.kind === "collect" ? (sc.sources?.length ? sc.sources.map(sourceLabel).join(", ") : "Every source") : kind.note;
          return (
            <div key={sc.id} className={`rounded-lg border border-stone-200 bg-white p-4 ${["", "sm:ml-8", "sm:ml-16"][Math.min(depth, 2)]}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 max-w-3xl flex-1 basis-72">
                  <IconHeading icon={kind.icon} className="font-medium">{sc.name}</IconHeading>
                  <p className="mt-0.5 text-sm">{when(sc, s.schedules)}</p>
                  <p className="mt-1 text-xs text-stone-600">{what}</p>
                  {unknown.length > 0 && (
                    <p className="mt-2 text-sm">
                      <StatusPill kind="attention">{unknown.length > 1 ? "Steps" : "Step"} not run</StatusPill>{" "}
                      The worker has no step called {unknown.join(", ")}, so it skips {unknown.length > 1 ? "them" : "it"}. {unknown.length > 1 ? "They stay" : "It stays"} saved:
                      update the worker, or untick {unknown.length > 1 ? "them" : "it"} under Change.
                    </p>
                  )}
                </div>
                <div className="max-w-xs space-y-1.5 text-right text-sm">
                  <p>
                    {!sc.enabled ? <StatusPill kind="quiet">Off</StatusPill>
                      : !works ? <StatusPill kind="attention">Never runs: the one before it is off</StatusPill>
                      : nx?.next ? <StatusPill kind={st.active ? "active" : "quiet"}>{nx.one_time ? "Once" : "Next"}: {fmtWhen(nx.next)}</StatusPill>
                      : <StatusPill kind={st.active ? "active" : "quiet"}>On</StatusPill>}
                  </p>
                  {lr && (
                    <p className="text-xs text-stone-500">
                      Last: <Link href={`/admin/runs/${lr.id}`} className="underline">{fmtWhen(lr.started_at)}</Link> ({lr.status})
                    </p>
                  )}
                  <ScheduleButtons id={sc.id} name={sc.name} enabled={sc.enabled} oneTime={!!nx?.one_time} />
                </div>
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-[var(--brand)]">Change</summary>
                <div className="mt-3 border-t border-stone-100 pt-3">
                  <ScheduleForm key={JSON.stringify(sc)} s={sc} nextAtLocal={localInput(sc.next_at, st.timezone)} opts={opts} />
                </div>
              </details>
            </div>
          );
        })}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Add a schedule</h2>
        <AddSchedule opts={opts} collectId={s.schedules.find((x) => x.kind === "collect")?.id ?? null} />
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold">This instance: {st.instance} <StatusPill kind={state.kind}>{state.label}</StatusPill></h2>
            <p className="mt-1 text-sm text-stone-700">{state.note}</p>
            {!st.instance_named && (
              <p className="mt-2 text-sm text-stone-600">
                <Icon name="CircleAlert" size={14} className="mr-1 inline align-[-2px]" />
                The name comes from the host name, which changes when a Docker container is recreated. Set
                <code className="mx-1">INSTANCE_NAME</code>in <code>.env</code> (e.g. <code>nas</code> or <code>laptop</code>) before choosing a
                system of record.
              </p>
            )}
            {st.env_off && <p className="mt-2 text-sm text-stone-600">Remove <code>SCHEDULER=off</code> from this worker&rsquo;s environment to let it run timed jobs.</p>}
          </div>
          <PauseButton paused={s.paused} />
        </div>
        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <IconHeading icon="Server" className="font-medium">Which instance runs the schedules</IconHeading>
          <p className="mt-1 mb-3 max-w-3xl text-sm text-stone-600">
            With two copies of the site, let one collect and move its data to the other with <code>scripts/backup.sh</code> and
            {" "}<code>scripts/restore.sh</code>. This choice is saved in the database, so a copy restored from this one&rsquo;s
            backup still names the same system of record and stays quiet. Run now and custom runs work on every instance.
          </p>
          <RunsOnForm runsOn={s.runs_on} instance={st.instance} />
        </div>
      </section>

    </div>
  );
}

/** By next run, each followed by the ones that run right after it (indented); the ones that are off come last. */
function inOrder(all: Sched[], next: (id: string) => string | null): { s: Sched; depth: number }[] {
  const out: { s: Sched; depth: number }[] = [];
  const add = (s: Sched, depth: number) => {
    out.push({ s, depth });
    for (const f of all) if (f.mode === "after" && f.after === s.id && !out.some((o) => o.s.id === f.id)) add(f, depth + 1);
  };
  const key = (s: Sched) => { const t = next(s.id); return t ? new Date(t).getTime() : Infinity; };
  for (const s of all.filter((x) => x.mode !== "after").sort((a, b) => key(a) - key(b))) add(s, 0);
  for (const s of all) if (!out.some((o) => o.s.id === s.id)) add(s, 0);
  return out;
}
