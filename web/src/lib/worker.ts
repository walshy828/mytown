import "server-only";
import { refresh } from "next/cache";
import { actionEditor, SIGNED_OUT } from "@/lib/auth";
import { TOWN } from "@/lib/db";

export type CurateState = { ok: boolean; message: string } | null;

const WORKER = () => process.env.WORKER_URL ?? "http://localhost:8077";

/** Editor changes go through the worker (curation, editor_content, corrections), the same rules the AI passes and MCP use. Checks the signed-in editor first. */
export async function send(body: Record<string, unknown>, done: string | ((result: Record<string, unknown>) => string), opts: { refresh?: boolean } = {}): Promise<CurateState> {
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
    if (opts.refresh !== false) refresh();
    return { ok: true, message: typeof done === "function" ? done((out.result ?? {}) as Record<string, unknown>) : done };
  } catch {
    return { ok: false, message: "Couldn't reach the worker. Is `towndigest serve` running?" };
  }
}

