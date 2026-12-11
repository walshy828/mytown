"use server";

import { refresh } from "next/cache";
import { actionEditor, SIGNED_OUT } from "@/lib/auth";
import { TOWN } from "@/lib/db";

export type CurateState = { ok: boolean; message: string } | null;

const WORKER = () => process.env.WORKER_URL ?? "http://localhost:8077";

/** Remove/hide/undo go through the worker (towndigest.curation), the same rules the AI passes and MCP use. */
async function send(body: Record<string, unknown>, done: string): Promise<CurateState> {
  const editor = await actionEditor();
  if (!editor) return { ok: false, message: SIGNED_OUT };
  try {
    const res = await fetch(`${WORKER()}/topics?town=${encodeURIComponent(TOWN)}`, {
      method: "POST", cache: "no-store",
      headers: { "x-api-token": process.env.WORKER_API_TOKEN ?? "", "content-type": "application/json" },
      body: JSON.stringify({ ...body, author: editor.email }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, message: out.error ?? `Worker returned HTTP ${res.status}` };
    refresh();
    return { ok: true, message: done };
  } catch {
    return { ok: false, message: "Couldn't reach the worker. Is `towndigest serve` running?" };
  }
}

/** One remove or hide. The form carries the target as JSON (built by the page) plus action and reason. */
export async function curate(_prev: CurateState, f: FormData): Promise<CurateState> {
  let target: Record<string, unknown>;
  try {
    target = JSON.parse(String(f.get("target") ?? "{}"));
  } catch {
    return { ok: false, message: "Bad target." };
  }
  const action = String(f.get("action") ?? "");
  // "action" is the worker's route; the editor's choice (remove/hide) travels as curate_action.
  return send({ ...target, action: "curate", curate_action: action, reason: String(f.get("reason") ?? "").trim() },
  action === "remove" ? "Removed. Future AI rewrites will leave it out." : "Hidden from this page.");
}

export async function uncurate(_prev: CurateState, f: FormData): Promise<CurateState> {
  return send({ action: "uncurate", id: Number(f.get("id")) }, "Back on the page.");
}
