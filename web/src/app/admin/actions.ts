"use server";

import { refresh } from "next/cache";
import { DATABANK_REPORTS } from "@/lib/budget-sources";
import { TOWN } from "@/lib/db";

export type RunState = { message: string; ok: boolean } | null;

const WORKER = () => process.env.WORKER_URL ?? "http://localhost:8077";
const HEADERS = () => ({ "x-api-token": process.env.WORKER_API_TOKEN ?? "" });
const UNREACHABLE: RunState = { ok: false, message: "Couldn't reach the worker. Is `towndigest serve` running?" };

/** Ask the worker to start a collect run. The app is private (LAN/VPN) for now; add auth before exposing it.
 * A `sources` field (comma-separated source ids) limits the run, e.g. to re-import the town budget PDFs. */
export async function startRun(_prev: RunState, form: FormData): Promise<RunState> {
  const mode = form.get("mode") === "backfill" ? "backfill" : "manual";
  const params = new URLSearchParams({ town: TOWN, trigger: mode });
  if (mode === "backfill") params.set("since_days", "180");
  const sources = String(form.get("sources") ?? "");
  if (sources) params.set("sources", sources);
  try {
    const res = await fetch(`${WORKER()}/run?${params}`, { method: "POST", headers: HEADERS(), cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    refresh();
    if (res.status === 202) return { ok: true, message: mode === "backfill" ? "Backfill started (180 days)." : sources ? "Import started. Refresh in a minute." : "Run started." };
    return { ok: false, message: body.error ?? `Worker returned HTTP ${res.status}` };
  } catch {
    return UNREACHABLE;
  }
}

const MAX_MB = 20;

/** Send a Databank export to the worker, saved under the report's file name, and import it right away. */
export async function uploadDatabank(_prev: RunState, form: FormData): Promise<RunState> {
  const report = DATABANK_REPORTS.find((r) => r.file === form.get("report"));
  const file = form.get("file");
  if (!report) return { ok: false, message: "Unknown report." };
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose the exported file first." };
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!["csv", "xlsx", "xlsm"].includes(ext)) return { ok: false, message: "Use the Excel (.xlsx) or CSV export." };
  if (file.size > MAX_MB * 1024 * 1024) return { ok: false, message: `File is larger than ${MAX_MB} MB. Export only Southborough.` };
  const params = new URLSearchParams({ town: TOWN, kind: "databank", name: report.file, ext });
  try {
    const res = await fetch(`${WORKER()}/upload?${params}`, {
      method: "POST",
      headers: { ...HEADERS(), "content-type": "application/octet-stream" },
      body: Buffer.from(await file.arrayBuffer()),
      cache: "no-store",
    });
    const body = await res.json().catch(() => ({}));
    refresh();
    if (res.status !== 202) return { ok: false, message: body.error ?? `Worker returned HTTP ${res.status}` };
    return { ok: true, message: body.started ? "Uploaded. Importing now; refresh in a few seconds." : `Uploaded. ${body.note ?? ""}` };
  } catch {
    return UNREACHABLE;
  }
}

/** Start a document catalog run: list up to `list` IDs (walking down to min_id) and read up to `read` kept files.
 * With mode=new, only look for new files: IDs above the highest listed, a recheck, and the Archive Center lists. */
export async function startCatalog(_prev: RunState, form: FormData): Promise<RunState> {
  const newOnly = form.get("mode") === "new";
  const list = Math.max(0, Math.floor(Number(form.get("list") ?? 0)) || 0);
  const read = Math.max(0, Math.floor(Number(form.get("read") ?? 0)) || 0);
  if (!newOnly && list + read === 0) return { ok: false, message: "Set how many IDs to list or files to read, or use Check for new files." };
  const params = new URLSearchParams(newOnly ? { town: TOWN, new_only: "1" } : { town: TOWN, list: String(list), read: String(read) });
  try {
    const res = await fetch(`${WORKER()}/catalog?${params}`, { method: "POST", headers: HEADERS(), cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    refresh();
    if (res.status === 202) return { ok: true, message: newOnly
      ? "Checking for new files (about 2 minutes when there are none)."
      : "Started. It checks for new files first (about 90 seconds), then lists older IDs; the blue box shows each step." };
    return { ok: false, message: body.error ?? `Worker returned HTTP ${res.status}` };
  } catch {
    return UNREACHABLE;
  }
}

/** Ask the running catalog run to stop. It stops before its next request and keeps its place. */
export async function stopCatalog(_prev: RunState): Promise<RunState> {
  try {
    const res = await fetch(`${WORKER()}/catalog/stop?${new URLSearchParams({ town: TOWN })}`,
      { method: "POST", headers: HEADERS(), cache: "no-store" });
    refresh();
    if (res.status === 202) return { ok: true, message: "Stopping. It finishes the current request (a few seconds; longer while reading a big file)." };
    const body = await res.json().catch(() => ({}));
    return { ok: false, message: body.error ?? `Worker returned HTTP ${res.status}` };
  } catch {
    return UNREACHABLE;
  }
}
