import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { Icon, StatusPill } from "@/components/visual";
import { getPipeline, type Stage } from "@/lib/pipeline";
import { getAiBudget } from "@/lib/ai-budget";
import { AiBudgetSection } from "./ai-budget";
import { fmtAgo } from "@/lib/sources";
import { CopyPrompt } from "./copy-prompt";
import { getBehind, getTonight } from "@/lib/freshness";
import { BehindSection } from "./behind";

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
  nightly: { label: "Nightly run", icon: "Clock" },
  app: { label: "Button in the app", icon: "Play" },
  claude: { label: "Claude Code", icon: "Sparkles" },
};

async function Pipeline() {
  const [p, ai, behind, tonight] = await Promise.all([getPipeline(), getAiBudget(), getBehind(), getTonight()]);
  const run = (r: typeof p.lastCollect) => r ? `${fmtAgo(r.started_at)} · ${r.status}${r.err ? `, ${r.err} error${r.err > 1 ? "s" : ""}` : ""}` : "never";
  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-stone-600">
        Every stage a document or meeting goes through, what is waiting at each, and who moves it on: the nightly run, a button
        in the app, or Claude Code. Work down the numbers: each stage says which ones it builds on. The nightly run does its
        own stages in this order; for the Claude Code stages, start at the lowest number that has something waiting.
      </p>

      <section className="grid gap-4 md:grid-cols-4">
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
          <p className="mt-1 text-xs text-stone-500">Nightly list: {p.scheduleSteps.join(", ")}</p>
        </Box>
        <Box title="Weekly digest" href="/admin/schedule">
          <p className="text-sm">{p.digest.enabled ? "On" : "Off"} · last {fmtAgo(p.digest.last)}</p>
          <p className="mt-1 text-xs text-stone-500">Roll-up of the week, sent as a push.</p>
        </Box>
      </section>

      {p.missingSteps.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <strong className="font-medium">Your saved nightly list leaves out: {p.missingSteps.join(", ")}.</strong>{" "}
          A saved list replaces the built-in one, so these never run on their own.{" "}
          <Link href="/admin/schedule" className="text-[var(--brand)] hover:underline">Tick them on the Schedule page →</Link>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
            <tr><th className="p-3">Stage</th><th className="p-3">Done</th><th className="p-3">Last ran</th><th className="p-3">Waiting</th><th className="p-3">Who moves it</th></tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {p.stages.map((s, i) => <Row key={s.id} s={s} n={i + 1}
              after={s.needs.map((id) => p.stages.findIndex((x) => x.id === id) + 1)} />)}
          </tbody>
        </table>
      </div>
      <p className="max-w-3xl text-xs text-stone-500">
        &ldquo;Claude Code&rdquo; rows need a session on this project (the <code>town-refresh</code> skill and Haiku agents).
        Use the copy button, paste it into Claude Code, and it reports counts before importing.
      </p>

      <BehindSection rows={behind} tonight={tonight} />

      <AiBudgetSection budget={ai.budget} spent={ai.spent} />
    </div>
  );
}

function Row({ s, n, after }: { s: Stage; n: number; after: number[] }) {
  const w = WHO[s.who];
  return (
    <tr className="align-top">
      <td className="p-3 font-medium">{n}. {s.href ? <Link href={s.href} className="hover:underline">{s.label}</Link> : s.label}
        <div className="mt-1 max-w-52 text-xs font-normal text-stone-500">{after.length > 0 && `After ${after.join(", ")}. `}{s.note}</div></td>
      <td className="p-3 text-stone-700">{s.done}
        {s.problem && <div className="mt-1"><StatusPill kind="attention">{s.problem}</StatusPill></div>}</td>
      <td className="p-3 whitespace-nowrap text-stone-600">{s.last ? fmtAgo(s.last) : "—"}</td>
      <td className="p-3">
        {s.waiting === null ? <span className="text-stone-400">—</span>
          : s.waiting === 0 ? <StatusPill kind="done">0</StatusPill>
          : <><StatusPill kind="active">{s.waiting.toLocaleString()}</StatusPill>{s.waitingNote && <div className="mt-1 text-xs text-stone-500">{s.waitingNote}</div>}</>}
      </td>
      <td className="p-3">
        <span className="inline-flex items-center gap-1.5"><Icon name={w.icon} size={14} />{w.label}</span>
        <div className="mt-1 text-xs text-stone-500">{s.how}</div>
        {s.prompt && !!s.waiting && <CopyPrompt text={s.prompt} />}
      </td>
    </tr>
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
