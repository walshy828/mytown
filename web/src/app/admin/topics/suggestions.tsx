"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Icon } from "@/components/visual";
import type { IconName } from "@/lib/visual";
import type { Suggestion } from "@/lib/topics-admin";
import { approveAllTerms, decideSuggestion, type TopicState } from "./actions";

const KIND: Record<Suggestion["kind"], { icon: IconName; word: string; yes: string; no: string }> = {
  move: { icon: "ArrowRight", word: "Move items here", yes: "Move the ticked items", no: "They stay where they are" },
  close: { icon: "Check", word: "Close", yes: "Close it", no: "Keep it open" },
  reopen: { icon: "ArrowRight", word: "Reopen", yes: "Reopen it", no: "Keep it closed" },
  terms: { icon: "Search", word: "Search terms", yes: "Use these terms", no: "No terms" },
};

/** Changes the weekly check suggests for topics we already have. Nothing happens until an editor answers. */
export function Suggestions({ rows }: { rows: Suggestion[] }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(approveAllTerms, null);
  const terms = rows.filter((r) => r.kind === "terms").length;
  return (
    <>
    {terms > 1 && (
      <form action={action} className="flex flex-wrap items-center gap-3 text-sm">
        <button disabled={pending} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-100 disabled:opacity-40">Use all {terms} sets of search terms as drafted</button>
        {state && <span role="status" className={state.ok ? "text-stone-600" : "text-red-700"}>{state.message}</span>}
      </form>
    )}
    <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
      {rows.map((s) => <Row key={s.id} s={s} />)}
    </ul>
    </>
  );
}

function Row({ s }: { s: Suggestion }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(decideSuggestion, null);
  const k = KIND[s.kind], p = s.payload;
  return (
    <li className="px-4 py-3">
      <form action={action} className="space-y-2">
        <input type="hidden" name="id" value={s.id} />
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-stone-600"><Icon name={k.icon} size={13} />{k.word}</span>
          <Link href={`/topics/${s.topic_id}`} className="font-medium hover:underline">{s.title}</Link>
          {p.why && <span className="text-stone-600">{p.why}</span>}
        </p>
        {s.kind === "move" && <input type="hidden" name="choose" value="1" />}
        {!!p.items?.length && (
          <ul className="space-y-1.5">
            {p.items.map((i, n) => (
              <li key={n} className="flex items-start gap-2 text-sm">
                {s.kind === "move" && <input type="checkbox" name="ref" value={i.ref} defaultChecked aria-label={`Move: ${i.title}`} className="mt-1" />}
                <span className="min-w-0">
                  <Link href={`/meetings/${i.meeting_id}`} className="hover:underline">{i.title}</Link>
                  <span className="block text-xs text-stone-500">{i.board}, {i.date}{i.from_title && <> · now in {i.from_title}</>}{i.reason && <> · {i.reason}</>}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {!!p.questions?.length && <p className="text-xs text-stone-600"><span className="font-medium">Still open on its page:</span> {p.questions.join(" · ")}</p>}
        {s.kind === "terms" && (
          <label className="block text-xs text-stone-500">Passages found: {p.terms?.map((t) => `${t.term} (${t.hits})`).join(", ")}
            <input name="terms" defaultValue={p.terms?.map((t) => t.term).join(", ")} className="mt-1 w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-900" />
          </label>
        )}
        <p className="flex flex-wrap items-center gap-2">
          <button name="decision" value="approve" disabled={pending} className="rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">{k.yes}</button>
          <button name="decision" value="dismiss" disabled={pending} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-40">{k.no}</button>
          {state && !state.ok && <span role="status" className="text-sm text-red-700">{state.message}</span>}
        </p>
      </form>
    </li>
  );
}
