"use server";

import { send } from "@/lib/worker";

/** Flag a meeting (or take the flag off) for an enhanced transcript: the queue the Mac tool reads. */
export async function flagMeeting(_prev: unknown, f: FormData) {
  const id = Number(f.get("meeting_id"));
  const off = f.get("op") === "unflag";
  return send(off ? { action: "transcribe_unflag", meeting_id: id }
    : { action: "transcribe_flag", meeting_id: id, note: String(f.get("note") ?? "") },
  off ? "Flag removed." : "Flagged. It is in the queue for the Mac transcription run.");
}

/** Put one speaker's name (and role) in the names file beside the transcribe-out file. */
export async function saveName(_prev: unknown, f: FormData) {
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const unknown = s("op") === "unknown";
  return send({
    action: "transcribe_names_save", file: s("file"), speaker: s("speaker"),
    name: unknown ? "" : s("name"), role: unknown ? "" : s("role"), role_kind: s("role_kind"),
  }, unknown ? "Marked not identified in the names file." : "Saved to the names file.");
}

/** Import the transcribe-out file with its names file; optionally summarize the meeting again at once. */
export async function importOutput(_prev: unknown, f: FormData) {
  const summarize = f.get("summarize") === "on";
  return send({ action: "transcribe_import", file: String(f.get("file") ?? ""), summarize },
    summarize ? "Imported. The transcript replaced the YouTube captions, and the summary is being written again."
      : "Imported. The transcript replaced the YouTube captions; the summary is redone on the next run.");
}
