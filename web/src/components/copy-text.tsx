"use client";

import { useState } from "react";
import { Icon } from "@/components/visual";

/** The older copy path, for browsers or frames that block the Clipboard API. */
function legacyCopy(text: string): boolean {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  ta.remove();
  return ok;
}

/** A small "Copy" button for a piece of text (a question to send a board). Says "Copied" for a moment. */
export function CopyText({ text, label = "Copy the question" }: { text: string; label?: string }) {
  const [state, setState] = useState<"idle" | "done" | "blocked">("idle");
  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = legacyCopy(text);
    }
    setState(ok ? "done" : "blocked");
    setTimeout(() => setState("idle"), ok ? 1800 : 4000);
  };
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={copy}
        className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2 py-0.5 text-xs font-medium text-stone-700 hover:bg-stone-50">
        <Icon name={state === "done" ? "Check" : "File"} size={13} />{state === "done" ? "Copied" : label}
      </button>
      {state === "blocked" && <span role="status" className="text-xs text-stone-500">This browser blocked copying: select the question and copy it.</span>}
    </span>
  );
}
