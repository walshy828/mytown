"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { decideProposal, type TopicState } from "./actions";
import { TOPIC_LIST } from "./forms";

type Rec = { action: "merge" | "create" | "reject"; into: string | null; title: string | null } | null;

const input = "rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm";

/** After a successful decision, move on by itself: a beat to read what happened, then the next item (or back to the queue). */
function useAdvance(ok: boolean | undefined, to: string) {
  const router = useRouter();
  useEffect(() => {
    if (!ok) return;
    const t = setTimeout(() => router.replace(to, { scroll: false }), 900);
    return () => clearTimeout(t);
  }, [ok, to, router]);
}

/**
 * The decision bar pinned to the bottom of the review modal: three outcomes side by side, the one the AI
 * recommends marked, and Skip to leave the item for later.
 */
export function DecisionBar({ id, title, mergeInto, rec, next, skipHref, hasNext, decided }: {
  id: number; title: string; mergeInto: string | null; rec: Rec; next: string; skipHref: string | null; hasNext: boolean;
  /** Set when the item was already decided before this page opened. */
  decided: string | null;
}) {
  const [state, action, pending] = useActionState<TopicState, FormData>(decideProposal, null);
  const router = useRouter();
  const [into, setInto] = useState(mergeInto ?? "");
  useAdvance(state?.ok, next);
  if (state?.ok) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-emerald-800">
        <span aria-hidden>✓</span> {state.message} <span className="text-stone-500">{hasNext ? "Opening the next item…" : "That was the last one."}</span>
      </p>
    );
  }
  const mark = (a: "merge" | "create" | "reject") => rec?.action === a
    ? <span className="rounded bg-sky-100 px-1.5 text-[11px] font-medium text-sky-900">AI suggests</span> : null;
  if (decided) {
    return (
      <div className="flex items-center justify-between gap-3 text-sm">
        <span>Already decided: <strong>{decided}</strong>.</span>
        <button type="button" onClick={() => router.push(next, { scroll: false })} className="rounded-md bg-[var(--brand)] px-3 py-1.5 font-medium text-white">{hasNext ? "Next item →" : "Back to the queue"}</button>
      </div>
    );
  }
  const card = (a: "merge" | "create" | "reject") =>
    `space-y-1.5 rounded-lg border bg-white p-2.5 ${rec?.action === a ? "border-sky-400 ring-1 ring-sky-300" : "border-stone-200"}`;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-2 md:grid-cols-[1.3fr_1.3fr_auto]">
        <div className={card("merge")}>
          <p className="flex items-center justify-between gap-2 text-xs font-semibold text-sky-900">Merge into an existing topic {mark("merge")}</p>
          <div className="flex gap-2">
            <input name="into" list={TOPIC_LIST} value={into} onChange={(e) => setInto(e.target.value)} placeholder="topic id (or pick one on the right)…"
              className={`${input} min-w-0 flex-1`} aria-label="Merge into" />
            <button name="decision" value="merge" disabled={pending || !into}
              className="rounded-md bg-sky-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">Merge</button>
          </div>
        </div>
        <div className={card("create")}>
          <p className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-900">Make it a new topic {mark("create")}</p>
          <div className="flex gap-2">
            <input name="title" defaultValue={title} className={`${input} min-w-0 flex-1`} aria-label="Title for a new topic" />
            <button name="decision" value="create" disabled={pending}
              className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">Create</button>
          </div>
        </div>
        <div className={`${card("reject")} flex flex-col justify-between`}>
          <p className="flex items-center justify-between gap-2 text-xs font-semibold text-stone-700">Not a real topic {mark("reject")}</p>
          <button name="decision" value="reject" disabled={pending}
            className="rounded-md border border-stone-400 bg-white px-3 py-1.5 text-sm font-medium text-stone-800 hover:bg-red-50 hover:text-red-800 disabled:opacity-40">Not a topic</button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
        <span aria-live="polite">{state && !state.ok ? <span className="text-sm text-red-700">{state.message}</span>
          : pending ? "Saving…" : "← → step through items without deciding"}</span>
        {skipHref
          ? <button type="button" onClick={() => router.push(skipHref, { scroll: false })} className="rounded-md border border-stone-300 bg-white px-3 py-1 text-sm hover:bg-stone-100">Skip for now →</button>
          : <span>This is the last item.</span>}
      </div>
    </form>
  );
}

/** One-click merge from a candidate topic card; then on to the next item. */
export function MergeIntoButton({ id, into, next, hasNext }: { id: number; into: string; next: string; hasNext: boolean }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(decideProposal, null);
  useAdvance(state?.ok, next);
  if (state?.ok) return <span role="status" className="text-sm text-emerald-800">✓ {state.message} {hasNext ? "Opening the next item…" : ""}</span>;
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="into" value={into} />
      <button name="decision" value="merge" disabled={pending}
        className="rounded-md bg-sky-700 px-2.5 py-1 text-sm font-medium text-white disabled:opacity-50">{pending ? "Merging…" : "Merge into this one"}</button>
      {state && !state.ok && <span role="status" className="text-sm text-red-700">{state.message}</span>}
    </form>
  );
}
