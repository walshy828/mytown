import { getCatalogActivity, getCatalogProgress } from "@/lib/catalog";
import { AutoRefresh } from "./auto-refresh";
import { CatalogControls } from "./catalog-controls";

const PACE_SECONDS = 3;          // the town site's request pace
const READ_SECONDS = 8;          // rough time to download and read one file, OCR included

const ago = (iso: string | null) => {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return `${Math.round(s)} seconds ago`;
  if (s < 5400) return `${Math.round(s / 60)} minutes ago`;
  if (s < 172800) return `${Math.round(s / 3600)} hours ago`;
  return `${Math.round(s / 86400)} days ago`;
};
const duration = (seconds: number) =>
  seconds < 5400 ? `${Math.max(1, Math.round(seconds / 60))} min` : `${(seconds / 3600).toFixed(1)} hours`;

/** Live view of the Document Center / Archive Center catalog: listing, sorting and reading. */
export async function CatalogProgress() {
  const [p, activity] = await Promise.all([getCatalogProgress(), getCatalogActivity(20)]);
  const active = p.running.length > 0;
  // A run killed by a container restart stays "running" until the worker starts again: flag a quiet one.
  const quietMinutes = p.last_activity ? (Date.now() - new Date(p.last_activity).getTime()) / 60000 : Infinity;
  const stalled = active && quietMinutes > 10;
  // Listing: the backfill walks down from the highest ID to the floor (min_id).
  const floor = p.floor ?? 1;
  const total = p.top && p.top > floor ? p.top - floor + 1 : null;
  const left = p.next_id === null ? total : Math.max(0, p.next_id - floor + 1);
  const pct = total && left !== null ? Math.min(100, Math.round(((total - left) / total) * 100)) : 0;
  const listingDone = p.next_id !== null && p.next_id < floor;
  const handled = p.read + p.linked + p.skipped;
  const readTotal = handled + p.to_read;

  return (
    <section>
      <AutoRefresh active={active} />
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 className="text-xl font-semibold">Document catalog</h2>
        {stalled ? (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
            run #{p.running[0].id} shows as running, but nothing has happened since {ago(p.last_activity)}. It may have
            stopped (a worker restart ends a run); the next worker start marks it interrupted.
          </span>
        ) : active ? (
          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-xs text-sky-900">
            running{p.stage && p.stage !== "idle" ? `: ${p.stage}` : ""} · started {ago(p.running[0].started_at)} · refreshes every 15s
            {p.running.length > 1 ? ` · ${p.running.length} runs at once` : ""}
          </span>
        ) : (
          <span className="text-sm text-stone-500">{p.stage === "stopped" ? "stopped" : "idle"} · last activity {ago(p.last_activity)}</span>
        )}
      </div>

      <CatalogControls running={active && !stalled} listLeft={listingDone ? 0 : left ?? 0} toRead={p.to_read} />

      <div className="mt-3 grid gap-4 md:grid-cols-3">
        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <h3 className="text-sm font-medium text-stone-500">1. Listing titles</h3>
          <Bar pct={listingDone ? 100 : pct} />
          <p className="mt-2 text-sm">
            {listingDone ? <>Done, down to ID {floor.toLocaleString()}.</>
              : p.next_id === null ? <>Not started.</>
              : <>Next ID {p.next_id.toLocaleString()} of {p.top?.toLocaleString()} → {floor.toLocaleString()} ·{" "}
                  about {duration((left ?? 0) * PACE_SECONDS)} left at the {PACE_SECONDS}-second pace</>}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {p.listed.toLocaleString()} files listed, {p.gone.toLocaleString()} removed from the site · last {ago(p.last_listed)}
          </p>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <h3 className="text-sm font-medium text-stone-500">2. Sorting</h3>
          <Bar pct={p.listed ? Math.round(((p.listed - p.untriaged) / p.listed) * 100) : 0} />
          <p className="mt-2 text-sm">
            {(p.listed - p.untriaged).toLocaleString()} of {p.listed.toLocaleString()} sorted
            {p.untriaged ? <> · <a href="/documents?type=untriaged" className="underline">{p.untriaged.toLocaleString()} waiting</a> for Haiku triage</> : null}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {p.keep.toLocaleString()} worth reading, {p.high.toLocaleString()} of them must-read
          </p>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <h3 className="text-sm font-medium text-stone-500">3. Reading files</h3>
          <Bar pct={readTotal ? Math.round((handled / readTotal) * 100) : 0} />
          <p className="mt-2 text-sm">
            {handled.toLocaleString()} of {readTotal.toLocaleString()} done
            {p.to_read ? <> · about {duration(p.to_read * READ_SECONDS)} to go</> : null}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {p.read} read, {p.linked} already stored, {p.skipped} skipped
            {p.errors ? <span className="text-red-700">, {p.errors} failed</span> : null} · last {ago(p.last_read)}
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-stone-200 bg-white">
        <h3 className="border-b border-stone-100 px-4 py-2 text-sm font-medium text-stone-500">
          Recent activity <span className="font-normal text-stone-400">· the last 20 files the worker touched, newest first.
          IDs with no file (deleted long ago or never used) leave no line.</span>
        </h3>
        {activity.length === 0 ? <p className="px-4 py-3 text-sm text-stone-500">Nothing yet.</p> : (
          <ul className="divide-y divide-stone-100 text-sm">
            {activity.map((a) => (
              <li key={`${a.source}:${a.item_id}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-1.5">
                <span className="w-28 shrink-0 text-xs text-stone-500" title={new Date(a.at).toLocaleString()}>{ago(a.at)}</span>
                <span className={`w-20 shrink-0 text-xs font-medium ${EVENT_TONE[a.event] ?? "text-stone-600"}`}>{EVENT_LABEL[a.event] ?? a.event}</span>
                <span className="w-16 shrink-0 text-right text-xs tabular-nums text-stone-400">{a.source === "archive" ? "archive" : `#${a.item_id}`}</span>
                <a href={a.url} className="min-w-0 flex-1 truncate text-[var(--brand)] hover:underline">{a.title}</a>
                <span className="text-xs text-stone-500">
                  {a.high_value ? "must-read" : a.keep ? "worth reading" : a.keep === false ? "skip" : a.doc_type ? "" : "not sorted"}
                  {a.doc_type ? `${a.keep !== null ? " · " : ""}${a.doc_type.replace("_", " ")}` : ""}
                  {(a.event === "skipped" || a.event === "error") && a.fetch_note ? ` · ${a.fetch_note}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

const EVENT_LABEL: Record<string, string> = {
  listed: "listed", rechecked: "rechecked", removed: "removed", read: "read", linked: "already stored", skipped: "skipped", error: "failed",
};
const EVENT_TONE: Record<string, string> = {
  listed: "text-green-700", read: "text-green-700", removed: "text-amber-700", skipped: "text-amber-700", error: "text-red-700",
};

function Bar({ pct }: { pct: number }) {
  return (
    <div className="mt-2 h-2 overflow-hidden rounded bg-stone-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full bg-[var(--brand)] transition-all" style={{ width: `${pct}%` }} />
    </div>
  );
}
