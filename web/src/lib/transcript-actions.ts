"use server";

import { send } from "@/lib/worker";
import { toSeconds } from "@/lib/video";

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

/** Import the transcribe-out file with its names file; optionally summarize the meeting again at once and delete the run's working files. */
export async function importOutput(_prev: unknown, f: FormData) {
  const summarize = f.get("summarize") === "on";
  const cleanup = f.get("cleanup") === "on";
  return send({ action: "transcribe_import", file: String(f.get("file") ?? ""), summarize, cleanup }, (r) => {
    const c = r.cleanup as { removed: number; freed_bytes: number; kept: { why: string }[] } | undefined;
    const tail = !cleanup ? "" : c?.kept?.length ? ` Working files kept: ${c.kept[0].why}.`
      : ` Working files deleted (${((c?.freed_bytes ?? 0) / 1e9).toFixed(2)} GB freed).`;
    return (summarize ? "Imported. The transcript replaced the YouTube captions, and the summary is being written again."
      : "Imported. The transcript replaced the YouTube captions; the summary is redone on the next run.") + tail;
  }, { refresh: false });   // the review page must stay mounted (its file may be gone after cleanup) until you move on
}

/** Where the meeting starts and ends inside its video (blank = no limit on that side). */
export async function saveRange(_prev: unknown, f: FormData) {
  const id = Number(f.get("meeting_id"));
  const op = String(f.get("op") ?? "save");
  const t = (k: string) => { const v = String(f.get(k) ?? "").trim(); return v && /^\d{1,2}(:\d{1,2}){0,2}$/.test(v) ? toSeconds(v) : v ? NaN : null; };
  if (op === "detect") return send({ action: "range_detect", meeting_id: id }, "Looked at the captions. Any range found is shown above; a range an editor set is never replaced.");
  const start = op === "clear" ? null : t("start"), end = op === "clear" ? null : t("end");
  if (Number.isNaN(start) || Number.isNaN(end)) return { ok: false, message: "Write times like 37:56 or 1:02:30." };
  return send({ action: "range_save", meeting_id: id, start_s: start, end_s: end, reason: String(f.get("reason") ?? "") },
    start == null && end == null ? "Range cleared: the whole video counts."
      : "Saved. An existing enhanced transcript was redone for this range; the Mac run only transcribes this part.");
}

/** Delete the Mac run's working files (audio, word chunks, names, digests) of imported transcripts. The worker checks first
 *  that the site holds the full output; one file, or `all` imported ones. */
export async function cleanupOutputs(_prev: unknown, f: FormData) {
  const all = f.get("all") === "1";
  const r = await send(all ? { action: "transcribe_cleanup", all: true }
    : { action: "transcribe_cleanup", file: String(f.get("file") ?? "") }, "Working files deleted.");
  return r;
}
