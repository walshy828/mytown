"use server";

import { type CurateState, send } from "@/lib/worker";

/** Pin, hide or clear an Under the radar card, or rebuild this week's picks; the worker rebuilds the week after each change. */
export async function radarAction(_prev: CurateState, form: FormData): Promise<CurateState> {
  const op = String(form.get("op") ?? "");
  const ref = String(form.get("ref") ?? "");
  const reason = String(form.get("reason") ?? "").trim() || null;
  const done = { pin: "Pinned. This week's cards were picked again.", hide: "Hidden. This week's cards were picked again.",
    clear: "Cleared. This week's cards were picked again.", rebuild: "This week's cards were picked again." }[op];
  if (!done) return { ok: false, message: "Unknown action" };
  return send({ action: "radar", op, ref, reason }, done);
}
