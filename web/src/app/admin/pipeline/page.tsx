import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { Icon, StatusPill } from "@/components/visual";
import { getPipeline, type Stage } from "@/lib/pipeline";
import { FilterList } from "@/components/filter-list";
import { AdminHeader } from "../admin-header";
import { fmtAgo } from "@/lib/sources";
import { CopyText } from "@/components/copy-text";

export const metadata = { title: "Pipeline" };

export default function PipelinePage() {
  return (
    <Suspense fallback={<Loading />}>
      <Pipeline />
    </Suspense>
  );
}

const WHO: Record<Stage["who"], { label: string; icon: "Server" | "Clock" | "Play" | "Sparkles" }> = {
  auto: { label: "Runs on its own", icon: "Server" },
  nightly: { label: "On a schedule", icon: "Clock" },
  app: { label: "Button in the app", icon: "Play" },
  claude: { label: "Claude Code", icon: "Sparkles" },
};

async function Pipeline() {
  const p = await getPipeline();
  const run = (r: typeof p.lastCollect) => r ? `${fmtAgo(r.started_at)} · ${r.status}${r.err ? `, ${r.err} error${r.err > 1 ? "s" : ""}` : ""}` : "never";
  return (
    <div className="space-y-6">
      <AdminHeader title="Pipeline" intro="Every stage a document or meeting goes through, what is waiting at each, and who moves it on. Work down the numbers: each stage says which ones it builds on. Optional, low-impact work is listed apart and never counts as waiting." />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Box title="Documents added" href="/admin/documents">
          <p className="text-sm"><strong>{p.ingested.h24.toLocaleString()}</strong> in 24 hours · <strong>{p.ingested.d7.toLocaleString()}</strong> in 7 days</p>
          <p className="mt-1 text-xs text-stone-500">Last: {fmtAgo(p.ingested.last)}</p>
        </Box>
        <Box title="Last collection" href="/admin/runs">
          <p className="text-sm">{run(p.lastCollect)}</p>
          <p className="mt-1 text-xs text-stone-500">{p.schedule.collect ? "Scheduled" : "Schedule is off"}</p>
          {p.otherRuns.n > 0 && <p className="mt-1 text-xs text-stone-500">Since then: {p.otherRuns.n} other run{p.otherRuns.n > 1 ? "s" : ""}
            {p.otherRuns.bad > 0 && `, ${p.otherRuns.bad} not clean`}</p>}
        </Box>
        <Box title="Last enrichment" href="/admin/runs">
          <p className="text-sm">{run(p.lastEnrich)}</p>
          {p.laterEnrich && <p className="mt-1 text-xs text-stone-500">Since then, a short run {fmtAgo(p.laterEnrich.started_at)}: {p.laterEnrich.sources.join(", ")}</p>}
          <p className="mt-1 text-xs text-stone-500">Scheduled steps: {p.scheduleSteps.join(", ")}</p>
        </Box>
        <Box title="Weekly digest" href="/admin/schedule">
          <p className="text-sm">{p.digest.enabled ? "On" : "Off"} · last {fmtAgo(p.digest.last)}</p>
          <p className="mt-1 text-xs text-stone-500">Roll-up of the week, sent as a push.</p>
        </Box>
      </section>

      {p.missingSteps.length > 0 && (
        <div className="rounded-lg border border-stone-200 bg-white p-4 text-sm">
          <StatusPill kind="attention">Steps missing</StatusPill>{" "}
          <strong className="font-medium">No schedule runs these usual steps: {p.missingSteps.join(", ")}.</strong>{" "}
          They don&rsquo;t run on their own until one does.{" "}
          <Link href="/admin/schedule" className="text-[var(--brand)] hover:underline">Tick them on the Schedule page →</Link>
        </div>
      )}

      <FilterList url noun="stages" pageSize={50} placeholder="Search stages" empty="No stage matches."
        filters={[{ id: "waiting", label: "Something waiting", tag: "waiting" }, { id: "problem", label: "Needs a look", tag: "problem" },
          ...(Object.keys(WHO) as Stage["who"][]).map((w) => ({ id: w, label: WHO[w].label, tag: w, icon: <Icon name={WHO[w].icon} size={13} /> }))]}
        head={<div className={`px-4 py-2 ${ROW}`}><span>Stage</span><span>Waiting</span><span>Done</span><span>Who moves it</span></div>}
        items={p.stages.map((s, i) => ({
          key: s.id, text: `${s.label} ${s.note} ${s.how} ${s.done}`, tags: [s.who, ...(s.waiting ? ["waiting"] : []), ...(s.problem ? ["problem"] : [])],
          node: <Row s={s} n={i + 1} after={s.needs.map((id) => p.stages.findIndex((x) => x.id === id) + 1)} />,
        }))} />
      <p className="max-w-3xl text-xs text-stone-500">
        &ldquo;Claude Code&rdquo; rows need a session on this project (the <code>town-refresh</code> skill and Haiku agents).
        Use the copy button, paste it into Claude Code, and it reports counts before importing.
      </p>

    </div>
  );
}

const ROW = "lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)_minmax(0,4fr)_minmax(0,6fr)] lg:gap-x-6";

function Row({ s, n, after }: { s: Stage; n: number; after: number[] }) {
  const w = WHO[s.who];
  return (
    <div className={`space-y-2 px-4 py-3 text-sm lg:space-y-0 ${ROW}`}>
      <div className="flex gap-2.5">
        <span className="w-6 shrink-0 text-right tabular-nums text-stone-500">{n}</span>
        <div className="min-w-0">
          <p className="font-medium">{s.href ? <Link href={s.href} className="text-[var(--brand)] hover:underline">{s.label}</Link> : s.label}</p>
          <p className="text-xs text-stone-500">{after.length > 0 && `After ${after.join(", ")}. `}{s.note}</p>
        </div>
      </div>
      <div className="pl-8.5 lg:pl-0">
        {s.waiting === null ? <span className="text-xs text-stone-500">Not a queue</span>
          : s.waiting === 0 ? <StatusPill kind="done">Clear</StatusPill>
          : <StatusPill kind="active">{s.waiting.toLocaleString()} waiting</StatusPill>}
        {s.waiting !== null && (s.waiting ? s.waitingNote : s.clearNote) && <p className="mt-1 text-xs text-stone-500">{s.waiting ? s.waitingNote : s.clearNote}</p>}
        {!!s.optional && <p className="mt-1 text-xs text-stone-500">+{s.optional.toLocaleString()} optional (low impact)</p>}
      </div>
      <div className="pl-8.5 text-stone-700 lg:pl-0">
        <p>{s.done}</p>
        {s.last && <p className="text-xs text-stone-500">Last ran {fmtAgo(s.last)}</p>}
        {s.problem && <p className="mt-1"><StatusPill kind="attention">{s.problem}</StatusPill></p>}
      </div>
      <div className="pl-8.5 lg:pl-0">
        <p className="flex items-center gap-1.5"><Icon name={w.icon} size={14} />{w.label}</p>
        <p className="text-xs text-stone-500">{s.how}</p>
        {s.prompt && !!s.waiting && <div className="mt-1.5"><CopyText text={s.prompt} label="Copy prompt" /></div>}
      </div>
    </div>
  );
}

function Box({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium text-stone-500">{title}</h3>
        <Link href={href} className="text-xs text-[var(--brand)] hover:underline">Open →</Link>
      </div>
      <div className="mt-2">{children}</div>
    </div>
  );
}
