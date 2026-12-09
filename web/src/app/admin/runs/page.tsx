import Link from "next/link";
import { Suspense } from "react";
import { getLiveRuns, getRunHistory, getRunKindCounts, getSources, type RunKind } from "@/lib/admin";
import { KINDS } from "@/lib/sources";
import { LiveRuns, RunTable } from "../run-views";

export const metadata = { title: "Run history" };

const PAGE = 40;

export default function RunsPage({ searchParams }: PageProps<"/admin/runs">) {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <Runs searchParams={searchParams} />
    </Suspense>
  );
}

async function Runs({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const kind = KINDS.find((k) => k.key === sp.kind)?.key as RunKind | undefined;
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  const sources = await getSources();
  const [runs, counts, live] = await Promise.all([
    getRunHistory(sources, { kind, limit: PAGE + 1, offset: page * PAGE }), getRunKindCounts(sources), getLiveRuns(sources),
  ]);
  const total = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
  const href = (k?: string, p = 0) => {
    const q = new URLSearchParams();
    if (k) q.set("kind", k);
    if (p) q.set("page", String(p));
    const s = q.toString();
    return `/admin/runs${s ? `?${s}` : ""}`;
  };
  const chip = (active: boolean) => `rounded-full border px-3 py-1 text-sm ${active
    ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100"}`;

  return (
    <div className="space-y-4">
      {live.length > 0 && <LiveRuns runs={live} sources={sources} compact />}
      <div className="flex flex-wrap items-center gap-2">
        <Link href={href()} className={chip(!kind)}>All <span className="opacity-70">{total}</span></Link>
        {KINDS.map((k) => (
          <Link key={k.key} href={href(k.key)} className={chip(kind === k.key)} title={k.note}>
            {k.label} <span className="opacity-70">{counts[k.key] ?? 0}</span>
          </Link>
        ))}
      </div>
      {kind && <p className="text-sm text-stone-500">{KINDS.find((k) => k.key === kind)?.note}.</p>}
      <RunTable runs={runs.slice(0, PAGE)} sources={sources} />
      <div className="flex justify-between text-sm">
        {page > 0 ? <Link href={href(kind, page - 1)} className="text-[var(--brand)] hover:underline">← Newer</Link> : <span />}
        {runs.length > PAGE ? <Link href={href(kind, page + 1)} className="text-[var(--brand)] hover:underline">Older →</Link> : <span />}
      </div>
    </div>
  );
}
