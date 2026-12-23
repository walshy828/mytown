"use client";

import { useActionState } from "react";
import { radarAction } from "./actions";

const BTN = "rounded-md border px-2 py-0.5 text-xs font-medium disabled:opacity-50";
const TONE = { pin: "border-stone-300 bg-white text-stone-800 hover:bg-stone-50", hide: "border-stone-300 bg-white text-stone-800 hover:bg-stone-50",
  clear: "border-stone-300 bg-white text-stone-600 hover:bg-stone-50", rebuild: "border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-50" };
const LABEL = { pin: "Pin", hide: "Hide", clear: "Clear", rebuild: "Pick this week's cards again" };

/** One button (pin, hide, clear or rebuild) with an optional reason, and the worker's answer beside it. */
export function RadarButton({ op, refId, withReason = false }: { op: "pin" | "hide" | "clear" | "rebuild"; refId?: string; withReason?: boolean }) {
  const [state, act, pending] = useActionState(radarAction, null);
  return (
    <form action={act} className="inline-flex flex-wrap items-center gap-1.5">
      <input type="hidden" name="op" value={op} />
      {refId && <input type="hidden" name="ref" value={refId} />}
      {withReason && <input name="reason" placeholder="Reason (optional)" aria-label="Reason"
        className="w-40 rounded-md border border-stone-300 px-1.5 py-0.5 text-xs" />}
      <button type="submit" disabled={pending} className={`${BTN} ${TONE[op]}`}>{pending ? "Working…" : LABEL[op]}</button>
      {state && <span role="status" className={`text-xs ${state.ok ? "text-stone-600" : "text-red-700"}`}>{state.message}</span>}
    </form>
  );
}
