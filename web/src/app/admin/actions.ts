"use server";

import { refresh } from "next/cache";
import { TOWN } from "@/lib/db";

export type RunState = { message: string; ok: boolean } | null;

/** Ask the worker to start a collect run. The app is private (LAN/VPN) for now; add auth before exposing it. */
export async function startRun(_prev: RunState, form: FormData): Promise<RunState> {
  const mode = form.get("mode") === "backfill" ? "backfill" : "manual";
  const params = new URLSearchParams({ town: TOWN, trigger: mode });
  if (mode === "backfill") params.set("since_days", "180");
  const url = `${process.env.WORKER_URL ?? "http://localhost:8077"}/run?${params}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "x-api-token": process.env.WORKER_API_TOKEN ?? "" },
      cache: "no-store",
    });
    const body = await res.json().catch(() => ({}));
    refresh();
    if (res.status === 202) return { ok: true, message: mode === "backfill" ? "Backfill started (180 days)." : "Run started." };
    return { ok: false, message: body.error ?? `Worker returned HTTP ${res.status}` };
  } catch {
    return { ok: false, message: "Couldn't reach the worker. Is `towndigest serve` running?" };
  }
}
