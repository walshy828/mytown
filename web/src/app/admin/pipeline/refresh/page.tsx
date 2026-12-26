import Link from "next/link";
import { Suspense } from "react";
import { FilterList } from "@/components/filter-list";
import { Help } from "@/components/help";
import { StatusPill } from "@/components/visual";
import { getRefreshPlan, type RefreshEntry, refreshPrompt } from "@/lib/refresh-plan";
import { fmtAgo } from "@/lib/sources";
import { AdminHeader } from "../../admin-header";
import { CopyPrompt } from "../copy-prompt";

export const metadata = { title: "Refresh plan" };

export default function RefreshPage() {
  return <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><Plan /></Suspense>;
}

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const PILL = { due: ["attention", "Due"], soon: ["active", "Coming up"], ok: ["done", "Up to date"] } as const;
const EFFORT = { small: "Small job", medium: "Medium job", large: "Large job" };

/** Every hand-kept page, with why it is due and the prompt that refreshes it (lib/refresh-plan.ts). */
async function Plan() {
  const plan = await getRefreshPlan();
  const due = plan?.entries.filter((e) => e.state === "due") ?? [];
  return (
    <section className="space-y-4">
      <AdminHeader title={<>Refresh plan <Help label="What makes a page due">
          A page is due when it hasn&apos;t been checked for a set number of months, when something that happens every year should be on record by
          now, or when newer meetings or documents mention what it covers. Nothing is changed for you: hand the prompt to Claude Code.
        </Help></>} intro="Pages kept by hand, which the nightly run doesn't rewrite, and when each needs another look." />
      {!plan ? <p className="text-sm text-stone-600">Not worked out yet. The nightly &ldquo;What&apos;s behind&rdquo; step does it, or run <code>towndigest refresh-plan --town southborough-ma</code>.</p> : (
        <>
          {due.length > 1 && <CopyPrompt text={refreshPrompt(due)} />}
          <FilterList url noun="pages" placeholder="Search pages, files, reasons" empty="No page matches."
            filters={(["due", "soon", "ok"] as const).map((s) => ({ id: s, label: PILL[s][1], tag: s }))}
            items={plan.entries.map((e) => ({ key: e.id, tags: [e.state], text: `${e.title} ${e.id} ${e.pages.join(" ")} ${e.files.join(" ")} ${e.why.join(" ")}`, node: <Entry e={e} /> }))} />
          <p className="text-xs text-stone-500">Worked out {fmtAgo(plan.at)}. The plan is <code>towns/southborough-ma/refresh.yaml</code>. Every new feature with hand-kept data gets an entry there.</p>
        </>
      )}
    </section>
  );
}

function Entry({ e }: { e: RefreshEntry }) {
  const [kind, word] = PILL[e.state];
  return (
    <div className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-medium text-stone-900">{e.title} <StatusPill kind={kind} className="ml-1">{word}</StatusPill></h2>
        <span className="text-xs text-stone-600">Checked {day(e.checked)} · {EFFORT[e.effort]}</span>
      </div>
      {e.why.length > 0 ? <p className="mt-1 text-stone-700">{e.why.join(". ")}.</p>
        : e.next && <p className="mt-1 text-stone-600">Next look {day(e.next)}: {e.next_what}.</p>}
      {e.links.length > 0 && <ul className="mt-1 space-y-0.5">{e.links.map((l) => <li key={l.href}><Link href={l.href} className="text-[var(--brand)] hover:underline">{l.label}</Link></li>)}</ul>}
      <details className="mt-1.5">
        <summary className="cursor-pointer text-xs font-medium text-[var(--brand)]">What to do</summary>
        <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-stone-700">{e.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        {e.pages.length > 0 && <p className="mt-1.5 text-xs text-stone-600">Shown on {e.pages.map((p, i) => <span key={p}>{i > 0 && ", "}<Link href={p} className="text-[var(--brand)] hover:underline">{p}</Link></span>)}</p>}
        <p className="mt-0.5 break-words text-xs text-stone-500">Kept in {e.files.join(", ")}</p>
        <CopyPrompt text={refreshPrompt([e])} />
      </details>
    </div>
  );
}
