"use client";

import { useActionState } from "react";
import { changeQueue } from "./actions";

const LABEL = { first: "Move to front", retry: "Try again", skip: "Skip" } as const;
const btn = "whitespace-nowrap rounded-md border border-stone-300 bg-white px-2 py-0.5 text-xs font-medium hover:bg-stone-50 disabled:opacity-50";

/** The buttons on one video's row. */
export function VideoActions({ source, video, title, actions }: {
  source: string; video: string; title: string; actions: (keyof typeof LABEL)[];
}) {
  const [state, act, busy] = useActionState(changeQueue, null);
  return (
    <form action={act} className="flex flex-wrap items-center justify-end gap-1.5 sm:flex-nowrap">
      <input type="hidden" name="source_id" value={source} />
      <input type="hidden" name="video_id" value={video} />
      {actions.map((a) => (
        <button key={a} name="action" value={a} disabled={busy} aria-label={`${LABEL[a]}: ${title}`} className={btn}>{LABEL[a]}</button>
      ))}
      {state && !state.ok && <span role="alert" className="text-xs text-red-800">{state.message}</span>}
    </form>
  );
}

export function EndPause() {
  const [state, act, busy] = useActionState(changeQueue, null);
  return (
    <form action={act} className="flex flex-wrap items-center gap-2">
      <button name="action" value="resume" disabled={busy}
        className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-50 disabled:opacity-50">
        End the pause now
      </button>
      <span className="text-xs text-stone-600">Tries one video. If YouTube still objects, the next pause is longer.</span>
      {state && !state.ok && <span role="alert" className="text-xs text-red-800">{state.message}</span>}
    </form>
  );
}
