"use server";

import { send, type CurateState } from "@/lib/worker";

/** Add a correction to a meeting summary item or deadline, or to what a document card says about a page. The worker checks it. */
export async function saveCorrection(_prev: CurateState, f: FormData): Promise<CurateState> {
  const s = (k: string) => String(f.get(k) ?? "").trim();
  const action = s("correction_action") || "correct";
  const target = s("meeting_id")
    ? { meeting_id: Number(s("meeting_id")), ...(s("deadline_idx") ? { deadline_idx: Number(s("deadline_idx")) } : { item_idx: Number(s("item_idx")) }) }
    : { document_id: Number(s("document_id")), page: Number(s("page")) };
  return send({ action: "correction_save", ...target, correction_action: action, wrong: s("wrong"), right: s("right"),
    cite: s("cite"), reason: s("reason") },
  action === "remove" ? "Removed everywhere this meeting is used." : "Corrected everywhere this source is used.");
}

export async function revokeCorrection(_prev: CurateState, f: FormData): Promise<CurateState> {
  return send({ action: "correction_revoke", id: Number(f.get("id")) }, "Undone: back to the AI's version.");
}
