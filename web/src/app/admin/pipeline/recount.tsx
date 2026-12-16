"use client";

import { useActionState } from "react";
import { recountBudget, type RunState } from "../actions";

export function RecountButton({ inline = false }: { inline?: boolean }) {
  const [state, action, pending] = useActionState<RunState, FormData>(recountBudget, null);
  return (
    <form action={action} className={inline ? "inline" : "mt-2"}>
      <button disabled={pending} className={inline ? "text-[var(--brand)] hover:underline disabled:opacity-50"
        : "rounded-md border border-stone-300 px-3 py-1 text-sm hover:bg-stone-50 disabled:opacity-50"}>
        {pending ? "Starting…" : "Count again"}
      </button>
      {state && <span className={`ml-2 text-xs ${state.ok ? "text-stone-600" : "text-red-700"}`}>{state.message}</span>}
    </form>
  );
}
