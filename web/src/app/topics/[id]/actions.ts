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

/** Add or change one editor item (summary, note, key number, timeline event). The worker checks every cite and figure. */
export async function saveContent(_prev: CurateState, f: FormData): Promise<CurateState> {
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const kind = s("kind");
  const data = kind === "key_number"
    ? { label: s("label"), value: s("value").replace(/[$,\s]/g, ""), unit: s("unit"), as_of: s("as_of") || null, is_estimate: f.get("is_estimate") === "on" }
    : kind === "timeline_event" ? { date: s("date"), body: s("board") || null }
    : kind === "slides" ? { doc: s("doc"), pages: s("pages") }
    : kind === "chart" ? { form: s("form"), unit: s("unit"), rows: s("rows") }
    : kind === "image" ? { upload_id: s("upload_id") ? Number(s("upload_id")) : undefined, alt: s("alt"), caption: s("caption"), credit: s("credit") }
    : {};
  // A picture travels to the worker as base64; the worker checks what it is (PNG, JPEG or WebP) and its size.
  const file = f.get("file");
  let upload: { name: string; b64: string } | undefined;
  if (kind === "image" && file instanceof File && file.size > 0) {
    if (file.size > 5 * 1024 * 1024) return { ok: false, message: `The picture is ${(file.size / 1048576).toFixed(1)} MB; the limit is 5 MB.` };
    upload = { name: file.name, b64: Buffer.from(await file.arrayBuffer()).toString("base64") };
  }
  return send({
    action: "content_save", id: s("id") ? Number(s("id")) : undefined, topic_id: s("topic_id"), kind,
    title: s("title"), body: s("body"), data, citations: s("citations"), feeds_ai: f.get("feeds_ai") === "on",
    also_on: f.getAll("also_on").map(String), upload,
  }, s("id") ? "Saved." : "Added. The next AI rewrite of this page builds on it.");
}

export async function archiveContent(_prev: CurateState, f: FormData): Promise<CurateState> {
  return send({ action: "content_archive", id: Number(f.get("id")) }, "Taken down.");
}
