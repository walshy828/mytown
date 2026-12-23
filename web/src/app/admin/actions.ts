"use server";

import { actionEditor, SIGNED_OUT } from "@/lib/auth";

import { refresh } from "next/cache";
import { DATABANK_REPORTS } from "@/lib/budget-sources";
import { TOWN } from "@/lib/db";
import { ENRICH_STEPS } from "@/lib/sources";

export type RunState = { message: string; ok: boolean } | null;

const WORKER = () => process.env.WORKER_URL ?? "http://localhost:8077";
const HEADERS = () => ({ "x-api-token": process.env.WORKER_API_TOKEN ?? "" });
const UNREACHABLE: RunState = { ok: false, message: "Couldn't reach the worker. Is `towndigest serve` running?" };

/** Ask the worker to start a collect run with the daily settings. The app is private (LAN/VPN) for now; add auth
 * before exposing it. A `sources` field (comma-separated source ids) limits the run, e.g. to re-import the town
 * budget PDFs. */
export async function startRun(_prev: RunState, form: FormData): Promise<RunState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const params = new URLSearchParams({ town: TOWN, trigger: "manual" });
  const sources = String(form.get("sources") ?? "");
  if (sources) params.set("sources", sources);
  return post("/run", params, sources ? "Import started. Refresh in a minute." : "Run started. Progress shows below.");
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A custom run: chosen sources over exactly the chosen dates. */
export async function startCustomRun(_prev: RunState, form: FormData): Promise<RunState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const since = String(form.get("since") ?? "");
  const until = String(form.get("until") ?? "");
  const sources = form.getAll("source").map(String).filter(Boolean);
  if (!ISO_DAY.test(since) || !ISO_DAY.test(until)) return { ok: false, message: "Choose a start and an end date." };
  if (since > until) return { ok: false, message: "The start date is after the end date." };
  if (!sources.length) return { ok: false, message: "Choose at least one source." };
  const params = new URLSearchParams({ town: TOWN, trigger: "custom", since, until, sources: sources.join(",") });
  const label = String(form.get("label") ?? "").trim();
  if (label) params.set("label", label.slice(0, 120));
  return post("/run", params, `Custom run started: ${sources.length} source${sources.length > 1 ? "s" : ""}, ${since} to ${until}.`);
}

/** Start an enrichment run (worker/towndigest/enrich.py) with the chosen steps. */
export async function startEnrich(_prev: RunState, form: FormData): Promise<RunState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const steps = form.getAll("step").map(String).filter((s) => ENRICH_STEPS.some((e) => e.id === s));
  if (!steps.length) return { ok: false, message: "Choose at least one step." };
  return post("/enrich", new URLSearchParams({ town: TOWN, steps: steps.join(",") }),
    "Enrichment started. Progress shows on the Overview and in Run history.");
}

/** Recount the AI work budget (enrichment step `budget`: no AI, about half a minute). */
export async function recountBudget(_prev: RunState): Promise<RunState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  return post("/enrich", new URLSearchParams({ town: TOWN, steps: "budget" }),
    "Counting. Reload this page in a minute.");
}

/** Ask a running collection run to stop after the step it is on. */
export async function stopRun(_prev: RunState, form: FormData): Promise<RunState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const run = String(form.get("run") ?? "");
  const params = new URLSearchParams({ town: TOWN });
  if (/^\d+$/.test(run)) params.set("run", run);
  return post("/run/stop", params, "Stopping after the current step (up to a minute while a large file downloads).");
}

async function post(path: string, params: URLSearchParams, okMessage: string): Promise<RunState> {
  try {
    const res = await fetch(`${WORKER()}${path}?${params}`, { method: "POST", headers: HEADERS(), cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    refresh();
    if (res.status === 202) return { ok: true, message: okMessage };
    return { ok: false, message: body.error ?? `Worker returned HTTP ${res.status}` };
  } catch {
    return UNREACHABLE;
  }
}

const MAX_MB = 20;

/** Send a Databank export to the worker, saved under the report's file name, and import it right away. */
export async function uploadDatabank(_prev: RunState, form: FormData): Promise<RunState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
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
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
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
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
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

/** Sort the waiting titles with the API now, and with `download` also fetch what is kept (enrichment steps). */
export async function sortTitles(_prev: RunState, form: FormData): Promise<RunState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const steps = form.get("download") ? "sort-titles,download" : "sort-titles";
  return post("/enrich", new URLSearchParams({ town: TOWN, steps }), "Sorting. A few dozen titles take about 15 seconds; reload to see them.");
}

/** An editor's answer on titles the API sorted: `choice` for one (read | search | out), or accept the listed ones as they are. */
export async function checkSorted(_prev: RunState, form: FormData): Promise<RunState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const choice = String(form.get("choice") ?? ""), keys = form.getAll("key").map(String);
  const body = choice === "accept" ? { accept: keys } : { key: keys[0], choice };
  try {
    const res = await fetch(`${WORKER()}/catalog/sorted?${new URLSearchParams({ town: TOWN })}`, {
      method: "POST", cache: "no-store", headers: { ...HEADERS(), "content-type": "application/json" }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, message: out.error ?? `Worker returned HTTP ${res.status}` };
    refresh();
    return { ok: true, message: "Saved." };
  } catch {
    return UNREACHABLE;
  }
}
