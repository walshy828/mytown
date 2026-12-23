import Link from "next/link";
import { Suspense } from "react";
import { FilterList, type FilterItem } from "@/components/filter-list";
import { getHolds, getSources, getSourceStatus } from "@/lib/admin";
import { DATED_TYPES, fmtAgo, fmtDay, fmtWhen, GROUPS } from "@/lib/sources";
import { AdminHeader, BTN } from "../admin-header";
import { labelFor, StatusBadge } from "../run-views";

export const metadata = { title: "Sources" };

const ROW = "lg:grid lg:grid-cols-[minmax(0,1fr)_10rem_6rem_14rem_11rem] lg:items-baseline lg:gap-x-4";

export default function SourcesPage() {
  return <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><Sources /></Suspense>;
}

async function Sources() {
  const sources = await getSources();
  const [status, { holds, tooLarge }] = await Promise.all([getSourceStatus(), getHolds()]);
  const held = new Map(holds.map((h) => [h.source_id, h]));
  const ytHold = holds.find((h) => h.kind === "youtube_cooldown");
  const groupName = new Map(GROUPS.map((g) => [g.key, g.label]));
  const order = new Map(GROUPS.map((g, i) => [g.key, i]));

  const rows = sources.map((s) => {
    const st = status.get(s.id);
    const hold = held.get(s.id) ?? (s.type === "youtube_channel" ? ytHold : undefined);
    const state = !s.enabled ? "off" : hold ? "paused" : !st ? "never" : st.failed ? "error" : st.status === "notice" ? "notice" : "ok";
    return { s, st, hold, state };
  }).sort((a, b) => Number(b.state === "error") - Number(a.state === "error") || (order.get(a.s.group) ?? 9) - (order.get(b.s.group) ?? 9));

  const items: FilterItem[] = rows.map(({ s, st, hold, state }) => ({
    key: s.id, text: `${s.label} ${s.id} ${groupName.get(s.group)}`,
    tags: [`g:${s.group}`, ...(state === "error" ? ["error"] : []), ...(state === "paused" ? ["paused"] : []), ...(state === "off" || state === "never" ? ["idle"] : []), ...(st?.new_30d ? ["new"] : [])],
    node: (
      <div className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-sm ${ROW}`}>
        <span className="min-w-0 basis-full lg:basis-auto">
          <span className="font-medium">{s.label}</span>
          <span className="block text-xs text-stone-500">{s.id}{DATED_TYPES.has(s.type) ? ", keeps to a run's dates" : ""}{s.lookback ? `, looks back ${s.lookback} days` : ""}</span>
        </span>
        <span className="hidden text-stone-600 lg:block">{groupName.get(s.group)}</span>
        <span>{state === "never" || state === "off" ? <span className="text-xs text-stone-500">{state === "off" ? "Turned off" : "Not run yet"}</span> : <StatusBadge status={state} />}</span>
        <span className="text-stone-600">
          {hold ? <>Waiting until {fmtWhen(hold.until)}</>
            : st ? <>{fmtAgo(st.at)}, <Link href={`/admin/runs/${st.run_id}`} className="text-[var(--brand)] hover:underline">run #{st.run_id}</Link></> : null}
        </span>
        <span className="text-xs tabular-nums text-stone-600 lg:text-right">{st ? `${st.new} new last run, ${st.new_30d} in 30 days` : null}</span>
      </div>
    ),
  }));

  return (
    <div className="space-y-10">
      <div>
        <AdminHeader title="All sources" intro="Where the record comes from: each source's last check and what it found."
          actions={<Link href="/admin/run#custom" className={BTN}>Run chosen sources</Link>} />
        <FilterList url items={items} noun="sources" pageSize={50} placeholder="Search sources"
          filters={[{ id: "error", label: "Errors", tag: "error" }, { id: "paused", label: "Paused", tag: "paused" }, { id: "new", label: "New in 30 days", tag: "new" }, { id: "idle", label: "Off or not run", tag: "idle" }]}
          selects={[{ id: "group", label: "Kind", options: GROUPS.map((g) => ({ value: `g:${g.key}`, label: g.label })) }]}
          head={<div className={`px-4 py-2 ${ROW}`}><span>Source</span><span>Kind</span><span>Status</span><span>Last check</span><span className="text-right">Found</span></div>} />
      </div>
      <section id="too-large" className="scroll-mt-32 lg:scroll-mt-20">
        <h2 className="text-lg font-semibold">Files too large to download</h2>
        <p className="mb-3 mt-0.5 max-w-3xl text-sm text-stone-600">
          Noted once and skipped after that. Raise the source&rsquo;s <code>max_pdf_mb</code> in the town config, and the next run that covers the meeting downloads the file.
        </p>
        {tooLarge.length === 0 ? <p className="text-sm text-stone-600">None.</p> : (
          <FilterList noun="files" placeholder="Search files" items={tooLarge.map((f) => ({
            key: `${f.source_id}:${f.key}`, tags: [], text: `${f.title} ${labelFor(sources, f.source_id)} ${f.meeting_date ?? ""}`,
            node: (
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm">
                <a href={f.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 basis-60 text-[var(--brand)] hover:underline">{f.title || f.url}</a>
                <span className="text-xs text-stone-600">
                  {f.bytes ? `${Math.round(f.bytes / 1024 / 1024)} MB` : "Size unknown"}, limit {f.limit_mb} MB. {labelFor(sources, f.source_id)}{f.meeting_date ? `, meeting ${fmtDay(f.meeting_date)}` : ""}
                </span>
              </div>
            ),
          }))} />
        )}
      </section>
    </div>
  );
}
