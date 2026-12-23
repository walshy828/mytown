import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FilterMenu } from "@/components/filter-menu";
import { Icon } from "@/components/visual";
import { countRuns, getLiveRuns, getRunHistory, getRunKindCounts, getSources, type RunKind } from "@/lib/admin";
import { ENRICH_STEPS, KINDS } from "@/lib/sources";
import { AdminHeader, BTN } from "../admin-header";
import { LiveRuns, RunTable } from "../run-views";

export const metadata = { title: "Run history" };

const PAGE = 25;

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
  const sources = await getSources();
  const covers = [...sources.map((x) => ({ key: x.id, label: x.label })), ...ENRICH_STEPS.map((x) => ({ key: x.id, label: `Step: ${x.label}` }))];
  const source = covers.find((c) => c.key === sp.source)?.key;
  const problems = sp.problems === "1";
  const run = typeof sp.run === "string" ? sp.run.replace(/\D/g, "") : "";
  if (run) redirect(`/admin/runs/${Number(run)}`);
  const filter = { kind, source, problems };
  const [total, counts, live] = await Promise.all([countRuns(sources, filter), getRunKindCounts(sources), getLiveRuns(sources)]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(pages - 1, Math.max(0, Number(sp.page ?? 0) || 0));
  const runs = await getRunHistory(sources, { ...filter, limit: PAGE, offset: page * PAGE });
  const href = (o: { kind?: string | null; source?: string | null; problems?: boolean; page?: number }) => {
    const v = { kind, source, problems, page: 0, ...o };
    const q = new URLSearchParams();
    if (v.kind) q.set("kind", v.kind);
    if (v.source) q.set("source", v.source);
    if (v.problems) q.set("problems", "1");
    if (v.page) q.set("page", String(v.page));
    return `/admin/runs${q.size ? `?${q}` : ""}`;
  };
  const chip = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${on
    ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`;
  const all = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);

  return (
    <div className="space-y-4">
      <AdminHeader title="Run history" intro="Every collection and enrichment run, newest first: what it covered, what it found and what went wrong."
        actions={<>
          <form action="/admin/runs" className="flex items-center gap-1.5">
            <input name="run" inputMode="numeric" placeholder="Run number" aria-label="Go to a run by its number" className="w-32 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm" />
            <button className={BTN}>Go</button>
          </form>
        </>} />
      {live.length > 0 && <LiveRuns runs={live} sources={sources} compact />}
      <div className="flex flex-wrap items-center gap-1.5">
        <Link href={href({ kind: null })} aria-current={!kind ? "true" : undefined} className={chip(!kind)}>All <span className="tabular-nums opacity-70">{all}</span></Link>
        {KINDS.filter((k) => counts[k.key]).map((k) => (
          <Link key={k.key} href={href({ kind: k.key })} aria-current={kind === k.key ? "true" : undefined} className={chip(kind === k.key)} title={k.note}>
            {k.label} <span className="tabular-nums opacity-70">{counts[k.key]}</span>
          </Link>
        ))}
        <span aria-hidden className="mx-1 h-5 w-px bg-stone-300" />
        <Link href={href({ problems: !problems })} aria-current={problems ? "true" : undefined} className={chip(problems)}><Icon name="TriangleAlert" size={13} />Only with problems</Link>
        <FilterMenu label="Covered" all="Any source" allHref={href({ source: null })} current={source ?? null}
          options={covers.map((c) => ({ ...c, href: href({ source: c.key }) }))} />
      </div>
      {kind && <p className="text-sm text-stone-600">{KINDS.find((k) => k.key === kind)?.note}.</p>}
      <RunTable runs={runs} sources={sources} />
      {total > 0 && (
        <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm text-stone-600">
          <span className="tabular-nums">{page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total} runs</span>
          {pages > 1 && (
            <span className="flex items-center gap-2">
              {page > 0 ? <Link href={href({ page: page - 1 })} className={BTN}><Icon name="ArrowLeft" size={14} />Newer</Link> : null}
              <span className="tabular-nums">Page {page + 1} of {pages}</span>
              {page < pages - 1 ? <Link href={href({ page: page + 1 })} className={BTN}>Older<Icon name="ArrowRight" size={14} /></Link> : null}
            </span>
          )}
        </nav>
      )}
    </div>
  );
}
