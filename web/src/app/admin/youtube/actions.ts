"use server";

import { refresh } from "next/cache";
import { actionEditor, SIGNED_OUT } from "@/lib/auth";
import { changeYouTubeQueue } from "@/lib/youtube-admin";

export type QueueState = { ok: boolean; message: string } | null;

const DONE: Record<string, string> = {
  first: "Next in line.", retry: "Back in the queue.", skip: "Skipped.", resume: "Pause ended. One video is tried first.",
};

export async function changeQueue(_prev: QueueState, form: FormData): Promise<QueueState> {
  if (!(await actionEditor())) return { ok: false, message: SIGNED_OUT };
  const action = String(form.get("action"));
  if (!(action in DONE)) return { ok: false, message: "Unknown action." };
  const out = await changeYouTubeQueue({
    action, source_id: String(form.get("source_id") ?? ""), video_id: String(form.get("video_id") ?? ""),
  });
  if (!out.ok) return { ok: false, message: out.error ?? "That didn't work." };
  refresh();
  return { ok: true, message: DONE[action] };
}
