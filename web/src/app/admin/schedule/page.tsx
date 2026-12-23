import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { Icon, IconHeading, StatusPill } from "@/components/visual";
import { getLastScheduled, getScheduleStatus, JOBS, localInput, stepLabel } from "@/lib/schedules";
import { fmtWhen } from "@/lib/sources";
import { AdminHeader } from "../admin-header";
import { ClearNextAt, JobForm, PauseButton, RunsOnForm } from "./schedule-forms";

export const metadata = { title: "Schedule" };

export default function SchedulePage() {
  return (
    <>
      <AdminHeader title="Schedule" intro="When the daily collection, enrichment and the weekly digest run, and which copy of the site runs them." />
      <Suspense fallback={<Loading />}><Schedule /></Suspense>
    </>
  );
}

async function Schedule() {
  const [st, last] = await Promise.all([getScheduleStatus(), getLastScheduled()]);
  if (!st) {
    return (
      <p className="max-w-2xl text-sm text-stone-700">
        The worker isn&rsquo;t answering, so the schedules can&rsquo;t be read or changed. Start it (<code>towndigest serve</code>,
        or the <code>worker</code> service) and reload.
      </p>
    );
  }
  const s = st.settings;
  const minLocal = localInput(new Date().toISOString(), st.timezone);
  const stepLabels = Object.fromEntries(st.enrich_steps.map((id) => [id, stepLabel(id)]));
  const state = !st.scheduler
    ? { kind: "quiet" as const, label: "Scheduler not running", note: "This worker was started with --no-scheduler." }
    : st.active
      ? { kind: "done" as const, label: "Runs here", note: st.why }
      : s.paused
        ? { kind: "attention" as const, label: "Paused", note: st.why }
        : { kind: "quiet" as const, label: "Not run here", note: st.why };

  return (
    <div className="space-y-10">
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

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Timed jobs</h2>
        <p className="max-w-2xl text-sm text-stone-600">Times are {st.timezone} time. Changes apply within 30 seconds, no restart.</p>
        {JOBS.map((j) => {
          const js = s.jobs[j.key], nx = st.jobs[j.key], lr = last[j.key];
          const when = !js.enabled ? "Off"
            : js.mode === "after_collect" ? "Right after each scheduled collection"
            : nx.next ? `${nx.one_time ? "One-time run" : "Next"}: ${fmtWhen(nx.next)}` : "No next time";
          return (
            <div key={j.key} className="rounded-lg border border-stone-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <IconHeading icon={j.icon} className="font-medium">{j.label}</IconHeading>
                  <p className="text-sm text-stone-600">{j.note}</p>
                </div>
                <div className="text-right text-sm">
                  <p>
                    <StatusPill kind={!js.enabled ? "quiet" : st.active ? "active" : "quiet"}>{when}</StatusPill>
                  </p>
                  {js.enabled && !st.active && js.mode !== "after_collect" && <p className="mt-1 text-xs text-stone-500">Due then, but not run on this instance.</p>}
                  {nx.one_time && <p className="mt-1"><ClearNextAt job={j.key} /></p>}
                  {lr && (
                    <p className="mt-1 text-xs text-stone-500">
                      Last scheduled run: <Link href={`/admin/runs/${lr.id}`} className="underline">{fmtWhen(lr.started_at)}</Link> ({lr.status})
                    </p>
                  )}
                </div>
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-[var(--brand)]">Change</summary>
                <div className="mt-3">
                  <JobForm job={j.key} settings={js} nextAtLocal={localInput(js.next_at, st.timezone)} minLocal={minLocal}
                    steps={st.enrich_steps} stepLabels={stepLabels} tz={st.timezone} />
                </div>
              </details>
            </div>
          );
        })}
      </section>
    </div>
  );
}
