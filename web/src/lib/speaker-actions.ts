"use server";

import { send, type CurateState } from "@/lib/worker";

/** Name a speaker in an enhanced transcript, set or clear their role, or mark them not identified. The worker renders
 * the transcript again from its Whisper output, so the text, the voice library and the roles agree. */
export async function saveSpeaker(_prev: CurateState, f: FormData): Promise<CurateState> {
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const unknown = s("op") === "unknown";
  return send({
    action: "speaker_save", document_id: Number(s("document_id")), speaker: s("speaker"),
    name: unknown ? "" : s("name"), role: unknown ? "" : s("role"), role_kind: s("role_kind"), reason: s("reason"),
  }, unknown ? "Marked not identified. The transcript was updated." : "Saved. The transcript was updated.");
}

export async function undoSpeaker(_prev: CurateState, f: FormData): Promise<CurateState> {
  return send({ action: "speaker_undo", id: Number(f.get("id")) }, "Undone: the speaker is back as before.");
}
