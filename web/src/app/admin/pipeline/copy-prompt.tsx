"use client";

import { useState } from "react";

export function CopyPrompt({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={() => { navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); }}
      className="mt-1 rounded border border-stone-300 px-2 py-0.5 text-xs hover:bg-stone-100">
      {done ? "Copied" : "Copy prompt for Claude Code"}
    </button>
  );
}
