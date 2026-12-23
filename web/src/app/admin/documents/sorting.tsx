import Link from "next/link";
import { CopyText } from "@/components/copy-text";
import { FilterList } from "@/components/filter-list";
import { StatusPill } from "@/components/visual";
import { getLiveRuns, getSources } from "@/lib/admin";
import { getCatalogProgress, getSortedToCheck } from "@/lib/catalog";
import { q, TOWN } from "@/lib/db";
import { readSchedules, runs, type SavedSchedules, when } from "@/lib/schedule-shape";
import { fmtAgo } from "@/lib/sources";
import { AcceptAll, CheckSorted, SortNow } from "./sorting-forms";

const LEVEL = { read: "Read", search: "Search only", out: "Leave out" } as const;

/** Titles no rule could place: sort them with the API or Claude Code, and look over what the API decided. */
export async function Sorting() {
  const [p, rows, live, [saved]] = await Promise.all([getCatalogProgress(), getSortedToCheck(), getSources().then(getLiveRuns),
    q<{ value: SavedSchedules }>(`SELECT value FROM app_settings WHERE town_slug=$1 AND key='schedules'`, [TOWN])]);
  const all = readSchedules(saved?.value) ?? [];
  const timed = all.filter((s) => s.steps?.includes("sort-titles") && runs(s, all));
  return (
    <section id="sorting" className="mt-10 scroll-mt-32 space-y-4 lg:scroll-mt-20">
      <div>
        <h2 className="text-lg font-semibold">Sort titles{" "}
          {p.untriaged ? <StatusPill kind="active">{p.untriaged.toLocaleString()} waiting</StatusPill> : <StatusPill kind="done">Clear</StatusPill>}</h2>
        <p className="mt-1 max-w-3xl text-sm text-stone-600">
          Rules sort most new titles. The AI in <code>.env</code> can sort the rest into read, search only or leave out.{" "}
          {timed.length ? <>It runs on its own: {timed.map((s) => `${s.name} (${when(s, all).toLowerCase()})`).join(", ")}.</>
            : <>No schedule does it yet: <Link href="/admin/schedule" className="text-[var(--brand)] underline">add &ldquo;Sort and download&rdquo;</Link>.</>}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SortNow waiting={p.untriaged} busy={live.some((r) => r.kind === "enrich")} />
        {p.untriaged > 0 && <CopyText text="Sort the untriaged document catalog titles with town-triage (Haiku), spot-check, then import." label="Copy prompt for Claude Code" />}
      </div>
      {rows.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="font-medium">Check what the AI decided</h3>
              <p className="max-w-3xl text-sm text-stone-600">Already in use. Listed here: files it wants read, plans, reports, budgets and decisions it left out, and any it was unsure of.</p>
            </div>
            <AcceptAll keys={rows.map((r) => r.key)} />
          </div>
          <FilterList noun="titles" placeholder="Search titles" empty="No title matches."
            filters={(Object.keys(LEVEL) as (keyof typeof LEVEL)[]).map((k) => ({ id: k, label: LEVEL[k], tag: k }))}
            items={rows.map((r) => {
              const now = !r.keep ? "out" : r.search_only ? "search" : "read";
              return { key: r.key, text: `${r.title} ${r.folder ?? ""} ${r.doc_type}`, tags: [now], node: (
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1 basis-80">
                    <a href={r.url} target="_blank" rel="noreferrer" className="font-medium text-[var(--brand)] hover:underline">{r.title}</a>
                    <p className="text-xs text-stone-600"><strong className="font-medium text-stone-800">{LEVEL[now]}</strong> · {r.doc_type?.replace("_", " ")}{r.note && ` · ${r.note}`}</p>
                    <p className="text-xs text-stone-500">{r.folder ?? "No folder"} · sorted {fmtAgo(r.sorted)}</p>
                  </div>
                  <CheckSorted id={r.key} now={now} title={r.title} />
                </div>) };
            })} />
        </div>
      )}
    </section>
  );
}
