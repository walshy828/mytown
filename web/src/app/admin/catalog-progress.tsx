import { getCatalogActivity, getCatalogProgress, getOcrQueue, type CatalogActivity, type OcrQueue } from "@/lib/catalog";
import { AutoRefresh } from "./auto-refresh";
import { CatalogControls } from "./catalog-controls";

const PACE_SECONDS = 3;          // the town site's request pace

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
  const [p, activity, ocr] = await Promise.all([getCatalogProgress(), getCatalogActivity(), getOcrQueue()]);
  const active = p.running.length > 0;
  const reading = ocr.running > 0 || (ocr.queued > 0 && ocr.workers.length > 0);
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
  const readTotal = handled + p.queued + p.to_read;
  const downloaded = handled + p.queued;
  const perHour = ocr.done_hour;   // files read in the last hour, all workers
  // Rate over the time the workers have actually been busy (at most the last hour), once there is enough to go on.
  const perSecond = ocr.busy_seconds >= 120 && ocr.done_hour >= 3 ? ocr.done_hour / ocr.busy_seconds : null;

  return (
    <section>
      <AutoRefresh active={active || reading} seconds={5} />
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 className="text-lg font-semibold">Status</h2>
        {stalled ? (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
            run #{p.running[0].id} shows as running, but nothing has happened since {ago(p.last_activity)}. It may have
            stopped (a worker restart ends a run); the next worker start marks it interrupted.
          </span>
        ) : active ? (
          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-xs text-sky-900">
            running{p.stage && p.stage !== "idle" ? `: ${p.stage}` : ""} · started {ago(p.running[0].started_at)} · refreshes every 5s
            {p.running.length > 1 ? ` · ${p.running.length} runs at once` : ""}
          </span>
        ) : (
          <span className="text-sm text-stone-500">{p.stage === "stopped" ? "stopped" : "idle"} · last activity {ago(p.last_activity)}</span>
        )}
      </div>

      <CatalogControls running={active && !stalled} listLeft={listingDone ? 0 : left ?? 0} toRead={p.to_read} />
      {active && !stalled && <Now a={activity} />}

      <div className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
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
            {p.untriaged ? <> · <a href="#sorting" className="underline">{p.untriaged.toLocaleString()} waiting</a></> : null}
            {p.to_check ? <> · <a href="#sorting" className="underline">{p.to_check.toLocaleString()} to check</a></> : null}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {p.keep.toLocaleString()} worth reading, {p.high.toLocaleString()} of them must-read
          </p>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <h3 className="text-sm font-medium text-stone-500">3. Downloading</h3>
          <Bar pct={readTotal ? Math.round((downloaded / readTotal) * 100) : 0} />
          <p className="mt-2 text-sm">
            {downloaded.toLocaleString()} of {readTotal.toLocaleString()} downloaded
            {p.to_read ? <> · about {duration(p.to_read * PACE_SECONDS)} to go at the {PACE_SECONDS}-second pace</> : null}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {p.to_read.toLocaleString()} waiting, {p.skipped} skipped (not a PDF, too large) · last {ago(p.last_read)}
          </p>
        </div>

        <div className="rounded-lg border border-stone-200 bg-white p-4">
          <h3 className="text-sm font-medium text-stone-500">4. Reading (OCR)</h3>
          <Bar pct={downloaded ? Math.round(((p.read + p.linked + p.skipped) / downloaded) * 100) : 0} />
          <p className="mt-2 text-sm">
            {(p.read + p.linked).toLocaleString()} read, {p.queued.toLocaleString()} in the queue
            {p.queued && perSecond ? <> · about {duration(p.queued / perSecond)} to go at the current rate</> : null}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            {p.read} read, {p.linked} already stored
            {p.errors ? <span className="text-red-700">, {p.errors} failed</span> : null} · {perHour} files
            ({ocr.pages_hour.toLocaleString()} pages) in the last hour
          </p>
        </div>
      </div>

      <Workers ocr={ocr} queued={p.queued} />

      <Feed a={activity} />
    </section>
  );
}

const STEPS: { key: string; label: string }[] = [
  { key: "folders", label: "Folders" }, { key: "new files", label: "New files" }, { key: "listing", label: "Older IDs" }, { key: "rechecking", label: "Recheck" },
  { key: "archive center", label: "Archive Center" }, { key: "downloading", label: "Downloading" },
];

const n = (v: unknown) => (typeof v === "number" ? v.toLocaleString() : "?");

/** The step the run is on, in plain words, with its live numbers. */
function explain(a: CatalogActivity): string {
  const i = a.info;
  switch (a.step) {
    case "folders":
      return `Reading the Document Center's folder listings for each file's name, description, folder and date: ` +
        `${n(i.folders)} folders and ${n(i.files)} files so far, ${n(i.queued)} folders to go. ` +
        `Two requests a folder; a walk that does not finish carries on next run.`;
    case "new files":
      return `Checking the IDs above ${n(i.highest)} (the highest listed) for files posted since the last run. ` +
        `${n(i.empty_run)} empty IDs in a row so far; after ${n(i.new_gap)} in a row it decides nothing newer exists and moves on ` +
        `(about ${Math.round(Number(i.new_gap ?? 30) * PACE_SECONDS / 60 * 10) / 10} min when nothing is new). New files found: ${n(i.found)}.`;
    case "listing":
      return `Checking older IDs one at a time, from ${n(i.start)} down toward ${n(i.floor)}, up to ${n(i.limit)} this run. ` +
        `Each ID is one request every ${PACE_SECONDS} seconds; about 1 in 5 is empty (a file deleted long ago).`;
    case "rechecking":
      return `Re-checking ${n(i.total)} files last checked over a week ago, to catch files the town deleted or renamed.`;
    case "archive center":
      return `Re-reading the Archive Center's ${n(i.lists)} lists (annual reports, budgets, newsletters): ${n(i.lists_done ?? 0)} done.`;
    case "downloading":
      return `Downloading file ${n(Number(i.done ?? 0) + 1)} of ${n(i.total)}${i.current ? `: ${i.current}` : ""}, ` +
        `one every ${PACE_SECONDS} seconds, into the read queue. The OCR workers read them at the same time.`;
    default:
      return "Starting up.";
  }
}

function Now({ a }: { a: CatalogActivity }) {
  const cur = STEPS.findIndex((s) => s.key === a.step);
  return (
    <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {STEPS.map((s, k) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className={k === cur ? "rounded bg-sky-700 px-1.5 py-0.5 font-medium text-white"
              : k < cur ? "text-stone-500 line-through decoration-stone-300" : "text-stone-500"}>{k + 1}. {s.label}</span>
            {k < STEPS.length - 1 && <span className="text-stone-300">→</span>}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sky-950">{explain(a)}</p>
      {a.checks[0] && (
        <p className="mt-1 text-xs text-sky-900">
          Last request {ago(a.checks[0].at)}: {a.checks[0].id === "archive" ? "Archive Center" : `ID ${a.checks[0].id}`} →{" "}
          {RESULT[a.checks[0].result]?.label ?? a.checks[0].result}{a.checks[0].title ? ` (${a.checks[0].title})` : ""}
        </p>
      )}
    </div>
  );
}

const RESULT: Record<string, { label: string; tone: string }> = {
  new: { label: "new file listed", tone: "text-green-700" },
  seen: { label: "already listed", tone: "text-stone-600" },
  renamed: { label: "renamed", tone: "text-sky-700" },
  missing: { label: "empty ID", tone: "text-stone-400" },
  gone: { label: "removed from site", tone: "text-amber-700" },
  read: { label: "read", tone: "text-green-700" },
  queued: { label: "downloaded, queued", tone: "text-green-700" },
  linked: { label: "already stored", tone: "text-stone-600" },
  skipped: { label: "skipped", tone: "text-amber-700" },
  error: { label: "failed", tone: "text-red-700" },
};

/** Every request the worker made, newest first, empty IDs included. */
function Feed({ a }: { a: CatalogActivity }) {
  return (
    <div className="mt-4 rounded-lg border border-stone-200 bg-white">
      <h3 className="border-b border-stone-100 px-4 py-2 text-sm font-medium text-stone-500">
        Last requests <span className="font-normal text-stone-400">· each line is one request to the town site, newest first
        (the last {a.checks.length || 25}). An empty ID means no file has that number any more.</span>
      </h3>
      {a.checks.length === 0 ? <p className="px-4 py-3 text-sm text-stone-500">Nothing yet. Lines appear as the next run works.</p> : (
        <ul className="divide-y divide-stone-100 text-sm">
          {a.checks.map((c, k) => {
            const r = RESULT[c.result] ?? { label: c.result, tone: "text-stone-600" };
            return (
              <li key={`${c.at}-${k}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-1.5">
                <span className="w-28 shrink-0 text-xs text-stone-500" title={new Date(c.at).toLocaleString()}>{ago(c.at)}</span>
                <span className="w-24 shrink-0 text-xs text-stone-400">{STEPS.find((s) => s.key === c.step)?.label ?? c.step}</span>
                <span className="w-16 shrink-0 text-right text-xs tabular-nums text-stone-400">{c.id === "archive" ? "archive" : `#${c.id}`}</span>
                <span className={`w-32 shrink-0 text-xs font-medium ${r.tone}`}>{r.label}</span>
                {c.title ? (c.url
                  ? <a href={c.url} className="min-w-0 flex-1 truncate text-[var(--brand)] hover:underline">{c.title}</a>
                  : <span className="min-w-0 flex-1 truncate">{c.title}</span>) : <span className="flex-1" />}
                {c.title && c.id !== "archive" && (
                  <span className="text-xs text-stone-500">
                    {c.high_value ? "must-read" : c.search_only ? "search only" : c.keep ? "worth reading" : c.keep === false ? "skip" : c.doc_type ? "" : "not sorted"}
                    {c.doc_type ? `${c.keep !== null ? " · " : ""}${c.doc_type.replace("_", " ")}` : ""}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The OCR workers alive now and what each is reading. */
function Workers({ ocr, queued }: { ocr: OcrQueue; queued: number }) {
  if (!ocr.workers.length) {
    return queued ? (
      <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        {queued.toLocaleString()} downloaded files are waiting, but no OCR worker is running. Start one with{" "}
        <code>docker compose up -d ocr</code> (add <code>--scale ocr=2</code> for more).
      </p>
    ) : null;
  }
  return (
    <div className="mt-3 rounded-lg border border-stone-200 bg-white">
      <h3 className="border-b border-stone-100 px-4 py-2 text-sm font-medium text-stone-500">
        OCR workers <span className="font-normal text-stone-400">· {ocr.workers.length} running, each reading one file
        at a time, {ocr.workers[0].page_threads ?? 1} scanned pages at once · more: <code>docker compose up -d --scale ocr=N</code></span>
      </h3>
      <ul className="divide-y divide-stone-100 text-sm">
        {ocr.workers.map((w) => (
          <li key={w.name} className="flex flex-wrap items-baseline gap-x-3 px-4 py-1.5">
            <span className="w-40 shrink-0 truncate text-xs text-stone-400">{w.name}</span>
            {w.title ? <>
              <span className="min-w-0 flex-1 truncate">{w.title}</span>
              <span className="text-xs tabular-nums text-stone-500">
                {w.pages_total ? `${w.pages_done ?? 0} of ${w.pages_total} scanned pages` : "text layer"} · started {ago(w.started_at)}
              </span>
            </> : <span className="text-xs text-stone-500">idle, waiting for files</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Bar({ pct }: { pct: number }) {
  return (
    <div className="mt-2 h-2 overflow-hidden rounded bg-stone-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full bg-[var(--brand)] transition-all" style={{ width: `${pct}%` }} />
    </div>
  );
}
