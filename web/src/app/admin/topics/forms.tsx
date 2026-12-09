"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { createTopic, decideProposal, matchTopic, mergeTopic, setIgnoredFigures, type TopicState, updateTopic } from "./actions";
import type { UsdFigure } from "@/lib/topics-admin";
import { AreaPicker } from "./grouping-forms";

const msg = (s: TopicState) => s && <span role="status" className={`text-sm ${s.ok ? "text-green-700" : "text-red-700"}`}>{s.message}</span>;
const input = "w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm";
const label = "block text-xs font-medium text-stone-600";
const btn = "rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50";
const btn2 = "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium disabled:opacity-50";

export type TopicFormValues = {
  topic_id?: string; title?: string; brief?: string | null; search_terms?: string[]; exclude_terms?: string[];
  parent_topic_id?: string | null; status?: string; boost?: number; boost_reason?: string | null; boost_until?: string | null;
  featured?: boolean; hidden?: boolean; area_id?: string | null; also_area_ids?: string[];
  usd_ignore?: string[]; figures?: UsdFigure[];
};
type AreaOpt = { area_id: string; title: string };

export const BOOSTS = [
  { v: 0, label: "None" }, { v: 10, label: "Nudge · +10" }, { v: 20, label: "Raise · +20" }, { v: 35, label: "Priority · +35" },
];

/** Create (no topic_id given) or edit a topic. */
export const TOPIC_LIST = "topic-ids";

/** One list of topic ids for every "choose a topic" box on the page (instead of a dropdown per row). */
export function TopicList({ options }: { options: { id: string; title: string }[] }) {
  return <datalist id={TOPIC_LIST}>{options.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}</datalist>;
}

/** A topic row whose edit forms are only rendered once it is opened. */
export function EditableRow({ t, summary, highlight, footer, areas }: {
  t: TopicFormValues & { topic_id: string }; summary: React.ReactNode; highlight: boolean; footer: React.ReactNode; areas?: AreaOpt[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className="group" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={`grid cursor-pointer grid-cols-[2.5rem_1fr_auto] items-center gap-3 px-3 py-2 hover:bg-stone-50 md:grid-cols-[2.5rem_1fr_8rem_7rem_9rem] ${highlight ? "bg-amber-50/40" : ""}`}>
        {summary}
      </summary>
      {open && (
        <div className="space-y-4 border-t border-stone-100 bg-stone-50/50 p-4">
          <TopicForm t={t} areas={areas} />
          {!!t.figures?.length && <FiguresForm topicId={t.topic_id} figures={t.figures} ignored={t.usd_ignore ?? []} />}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-3">
            <SearchForm topicId={t.topic_id} hasTerms={!!t.search_terms?.length} />
            <MergeForm from={t.topic_id} />
            {footer}
          </div>
        </div>
      )}
    </details>
  );
}

export function TopicForm({ t, areas }: { t?: TopicFormValues; areas?: AreaOpt[] }) {
  const editing = !!t?.topic_id;
  const [state, action, pending] = useActionState<TopicState, FormData>(editing ? updateTopic : createTopic, null);
  return (
    <form action={action} className="grid gap-3 md:grid-cols-2">
      {editing ? <input type="hidden" name="topic_id" value={t.topic_id} /> : null}
      <label className="md:col-span-1"><span className={label}>Title</span>
        <input name="title" required defaultValue={t?.title ?? ""} className={input} placeholder="e.g. a new development, project or decision" /></label>
      {!editing && (
        <label><span className={label}>Id (optional, made from the title)</span>
          <input name="topic_id" pattern="[a-z0-9]+(-[a-z0-9]+)*" className={input} placeholder="made from the title" /></label>
      )}
      {editing && (
        <label><span className={label}>Status</span>
          <select name="status" defaultValue={t.status ?? "open"} className={input}>
            <option value="open">Open: being worked on</option>
            <option value="watching">Watching: quiet, expected back</option>
            <option value="closed">Closed: decided and done</option>
          </select></label>
      )}
      <label className="md:col-span-2"><span className={label}>Brief: what this topic covers (and what it doesn&apos;t). The AI sees this.</span>
        <textarea name="brief" rows={2} defaultValue={t?.brief ?? ""} className={input}
          placeholder="What it covers: the project, permits, costs, decisions. And what it doesn't." /></label>
      <label><span className={label}>Search terms (comma-separated)</span>
        <input name="search_terms" defaultValue={(t?.search_terms ?? []).join(", ")} className={input} placeholder="names, places, addresses people use for it" /></label>
      <label><span className={label}>Exclude terms</span>
        <input name="exclude_terms" defaultValue={(t?.exclude_terms ?? []).join(", ")} className={input} /></label>
      <label><span className={label}>Part of (parent topic id, optional: only for a sub-project)</span>
        <input name="parent_topic_id" list={TOPIC_LIST} defaultValue={t?.parent_topic_id ?? ""} className={input} /></label>
      {areas && areas.length > 0 && (
        <div><span className={label}>Area (where readers find it) and any others to list it under</span>
          <div className="flex flex-wrap items-center gap-2"><AreaPicker areas={areas} area={t?.area_id ?? null} also={t?.also_area_ids ?? []} /></div>
        </div>
      )}
      <fieldset className="grid grid-cols-[8rem_1fr_9rem] gap-2 md:col-span-2">
        <legend className={label}>Editor&apos;s priority (shown on the site; ends after 30 days unless you set a date)</legend>
        <select name="boost" defaultValue={String(t?.boost ?? 0)} className={input} aria-label="Boost">
          {BOOSTS.map((b) => <option key={b.v} value={b.v}>{b.label}</option>)}
        </select>
        <input name="boost_reason" defaultValue={t?.boost_reason ?? ""} className={input} placeholder="Why (shown to readers)" aria-label="Reason" />
        <input type="date" name="boost_until" defaultValue={t?.boost_until ?? ""} className={input} aria-label="Until" />
      </fieldset>
      <div className="flex flex-wrap items-center gap-4 md:col-span-2">
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="featured" defaultChecked={!!t?.featured} />
          Feature in the Southborough Five</label>
        {editing && <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="hidden" defaultChecked={!!t?.hidden} />
          Hide from the site</label>}
        <button disabled={pending} className={btn}>{pending ? "Saving…" : editing ? "Save" : "Add topic"}</button>
        {msg(state)}
      </div>
    </form>
  );
}

/** The dollar figures a topic's "biggest figure" can come from. Tick one to set it aside (wrong, or about something else). */
export function FiguresForm({ topicId, figures, ignored }: { topicId: string; figures: UsdFigure[]; ignored: string[] }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(setIgnoredFigures, null);
  const known = new Set(figures.map((x) => x.key));
  const fmt = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : `$${Math.round(n).toLocaleString()}`;
  return (
    <form action={action} className="space-y-2 rounded-md border border-stone-200 bg-white p-3">
      <input type="hidden" name="topic_id" value={topicId} />
      {ignored.filter((k) => !known.has(k)).map((k) => <input key={k} type="hidden" name="ignore" value={k} />)}
      <p className={label}>Dollar figures found for this topic. Tick one to set it aside if it is wrong or about something else (the card shows the next biggest).</p>
      <ul className="space-y-1">
        {figures.map((x) => (
          <li key={x.key} className="flex items-baseline gap-2 text-sm">
            <label className="inline-flex items-baseline gap-2">
              <input type="checkbox" name="ignore" value={x.key} defaultChecked={ignored.includes(x.key)} />
              <span className="w-16 font-medium tabular-nums">{fmt(x.usd)}</span>
            </label>
            <a href={x.href} {...(x.external ? { target: "_blank", rel: "noreferrer" } : {})} className="text-[var(--brand)] hover:underline">{x.label}</a>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-3"><button disabled={pending} className={btn2}>{pending ? "Saving…" : "Save figures"}</button>{msg(state)}</div>
    </form>
  );
}

/** Search every stored document for the topic's search terms (no AI; the matches wait to be judged). */
export function SearchForm({ topicId, hasTerms }: { topicId: string; hasTerms: boolean }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(matchTopic, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="topic_id" value={topicId} />
      <button disabled={pending || !hasTerms} className={btn2} title={hasTerms ? undefined : "Add search terms first"}>
        {pending ? "Searching…" : "Search stored documents"}
      </button>
      {msg(state)}
    </form>
  );
}

export function MergeForm({ from }: { from: string }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(mergeTopic, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="from" value={from} />
      <span className="text-sm text-stone-600">Merge this topic into</span>
      <input name="into" required list={TOPIC_LIST} placeholder="topic id" className={`${input} w-auto max-w-xs`} />
      <button disabled={pending} className={btn2}
        onClick={(e) => { if (!confirm("Merge? Its evidence and history move to the other topic; the id is kept as another name for it.")) e.preventDefault(); }}>
        Merge
      </button>
      {msg(state)}
    </form>
  );
}

/** After a decision: what happened, and the way on to the next item when there is one. */
function Decided({ state, next }: { state: TopicState; next?: string | null }) {
  return (
    <span className="flex flex-wrap items-center gap-3">
      {msg(state)}
      {next && <Link href={next} className={btn}>Next item →</Link>}
    </span>
  );
}

export function ProposalActions({ id, title, suggested, next }: { id: number; title: string; suggested: string | null; next?: string | null }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(decideProposal, null);
  if (state?.ok) return <Decided state={state} next={next} />;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input name="into" list={TOPIC_LIST} defaultValue={suggested ?? ""} placeholder="merge into topic id…"
        className={`${input} w-auto max-w-[14rem]`} aria-label="Merge into" />
      <button name="decision" value="merge" disabled={pending} className={btn2}>Merge</button>
      <input name="title" defaultValue={title} className={`${input} w-auto max-w-[14rem]`} aria-label="Title for a new topic" />
      <button name="decision" value="create" disabled={pending} className={btn2}>Create topic</button>
      <button name="decision" value="reject" disabled={pending} className="px-2 text-sm text-stone-500 hover:text-red-700">Not a topic</button>
      {msg(state)}
    </form>
  );
}

/** One-click merge from a related-topic card on the research page. */
export function MergeIntoButton({ id, into, next }: { id: number; into: string; next?: string | null }) {
  const [state, action, pending] = useActionState<TopicState, FormData>(decideProposal, null);
  if (state?.ok) return <Decided state={state} next={next} />;
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="into" value={into} />
      <button name="decision" value="merge" disabled={pending} className={btn2}>{pending ? "Merging…" : "Merge into this"}</button>
      {msg(state)}
    </form>
  );
}
