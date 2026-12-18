"use client";

import { startTransition, useActionState, useRef } from "react";
import { Icon, StatusPill } from "@/components/visual";
import { saveSpeaker, undoSpeaker } from "@/lib/speaker-actions";
import type { SpeakerHints } from "@/lib/speaking";

export type EditableSpeaker = {
  id: string; label: string; name: string | null; role: string | null; role_kind: string | null;
  role_source: string | null; seconds: number; sample: { at: string; secs: number; text: string } | null;
  hints?: SpeakerHints | null;
};
export type SpeakerLogRow = {
  id: number; speaker: string; before: string; after: string; reason: string | null; author: string; created_at: string;
};

const KINDS: [string, string][] = [
  ["member", "Member of this board"], ["chair", "Chair of this board"], ["liaison", "Liaison"], ["staff", "Town or school staff"],
  ["official_guest", "From another board"], ["applicant", "Applicant or their team"], ["public", "Resident or the public"],
  ["other", "Other"],
];
const SOURCE: Record<string, string> = {
  editor: "set by an editor", agent: "from what they said (AI, checked)", minutes: "from the minutes",
  "board-page": "from the board page", roster: "from the Town Clerk roster", "schools.yaml": "from the school plan file",
};
const input = "mt-1 w-full rounded border border-stone-300 bg-white px-2 py-1 text-sm";
const lab = "block text-xs font-medium text-stone-700";
const mins = (s: number) => (s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);

/**
 * Editors fix who is speaking in an enhanced transcript: one row per voice the diarizer found, with its first line.
 * Saving renders the transcript again (worker speaker_edits), so names change everywhere on the page; a new name means
 * the meeting is summarized again on the next run.
 */
export function SpeakerEditor({ documentId, videoId, speakers, log }:
  { documentId: number; videoId: string; speakers: EditableSpeaker[]; log: SpeakerLogRow[] }) {
  return (
    <div className="mb-3 rounded-lg border border-dashed border-stone-400 bg-white p-3 text-sm">
      <p className="flex items-center gap-1.5 font-medium text-stone-800">
        <Icon name="UserCheck" size={15} />Fix who is speaking
        <span className="font-normal text-stone-500">· only editors see this</span>
      </p>
      <p className="mt-1 text-xs text-stone-500">
        Listen to the first line, then name the voice. Leave the role empty to take it from the rosters and minutes.
        A new name rewrites the transcript, and the summary is written again on the next run.
      </p>
      <ul className="mt-2 divide-y divide-stone-100">
        {speakers.map((s) => <SpeakerRow key={s.id} s={s} documentId={documentId} videoId={videoId} />)}
      </ul>
      {log.length > 0 && (
        <div className="mt-3 border-t border-stone-200 pt-2">
          <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-stone-600">
            <Icon name="History" size={13} />Changes
          </p>
          <ul className="mt-1 space-y-1 text-xs text-stone-700">
            {log.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-stone-500">{e.speaker}</span>
                <span>{e.before} → <strong>{e.after}</strong></span>
                <span className="text-stone-500">{e.author}, {e.created_at}{e.reason ? ` · ${e.reason}` : ""}</span>
                <UndoSpeaker id={e.id} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function SpeakerRow({ s, documentId, videoId }: { s: EditableSpeaker; documentId: number; videoId: string }) {
  const [state, action, pending] = useActionState(saveSpeaker, null);
  const nameRef = useRef<HTMLInputElement>(null);
  const roleRef = useRef<HTMLInputElement>(null);
  const kindRef = useRef<HTMLSelectElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const hand = s.role_source === "editor" || s.role_source === "agent";
  const hints = s.hints;
  const fillSuggestion = (name: string, why: string, role?: string, roleKind?: string) => {
    if (nameRef.current && name) nameRef.current.value = name;
    if (roleRef.current && role !== undefined) roleRef.current.value = role;
    if (kindRef.current && roleKind) kindRef.current.value = roleKind;
    if (reasonRef.current && !reasonRef.current.value) reasonRef.current.value = why;
  };
  return (
    <li className="py-1.5">
      <details>
        <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-2 [&::-webkit-details-marker]:hidden">
          <Icon name="PencilLine" size={12} className="self-center text-stone-400" />
          <span className={s.name ? "font-medium text-stone-900" : "italic text-stone-500"}>{s.label}</span>
          {s.role && <span className="text-stone-600">· {s.role}</span>}
          <span className="text-xs text-stone-500">{mins(s.seconds)}</span>
          {hints?.conflict && <StatusPill kind="attention" icon="TriangleAlert">Conflict</StatusPill>}
          {!s.name && !hints?.conflict && hints?.status === "maybe" && <StatusPill kind="open" icon="CircleHelp">Check match</StatusPill>}
          {s.sample && (
            <span className="min-w-0 flex-1 truncate text-xs text-stone-500">
              <a href={`https://www.youtube.com/watch?v=${videoId}&t=${s.sample.secs}s`} target="_blank" rel="noreferrer"
                onClick={(e) => e.stopPropagation()} className="font-mono text-[var(--brand)] hover:underline">{s.sample.at}</a>{" "}
              “{s.sample.text}”
            </span>
          )}
        </summary>
        {/* Submitted by hand so a refused change keeps what was typed (React resets a form after its action). */}
        <form onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
          startTransition(() => action(fd));
        }} className="mt-2 grid max-w-2xl gap-2 rounded-md border border-stone-200 bg-stone-50 p-3 sm:grid-cols-2">
          <input type="hidden" name="document_id" value={documentId} />
          <input type="hidden" name="speaker" value={s.id} />
          {hints && (hints.conflict || hints.voice?.length || hints.ai || hints.clips?.length) && (
            <div className="space-y-1.5 rounded border border-stone-200 bg-white p-2.5 text-xs sm:col-span-2">
              {hints.conflict && (
                <p className="flex items-center gap-1.5 font-medium text-amber-800">
                  <Icon name="TriangleAlert" size={13} />Conflict: {hints.conflict}
                </p>
              )}
              {hints.note && <p className="text-stone-600">{hints.note}</p>}
              {hints.voice && hints.voice.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-stone-500">Voice matches:</span>
                  {hints.voice.map((v) => (
                    <button key={v.name} type="button"
                      onClick={() => fillSuggestion(v.name, `voice match ${v.score.toFixed(2)}`)}
                      className="rounded border border-stone-300 bg-stone-50 px-1.5 py-0.5 font-medium text-stone-800 hover:bg-stone-100">
                      {v.name} ({v.score.toFixed(2)})
                    </button>
                  ))}
                </div>
              )}
              {hints.ai && (
                <div className="flex flex-wrap items-center gap-1.5 text-stone-700">
                  <span className="text-stone-500">AI ({hints.ai.confidence ?? "suggested"}):</span>
                  {hints.ai.name && (
                    <button type="button"
                      onClick={() => fillSuggestion(hints.ai?.name ?? "", `AI quote: "${hints.ai?.quote ?? ""}"`, hints.ai?.role, hints.ai?.role_kind)}
                      className="rounded border border-stone-300 bg-stone-50 px-1.5 py-0.5 font-medium text-stone-800 hover:bg-stone-100">
                      Use {hints.ai.name}{hints.ai.role ? ` · ${hints.ai.role}` : ""}
                    </button>
                  )}
                  {hints.ai.quote && <span className="italic text-stone-500">“{hints.ai.quote}”</span>}
                </div>
              )}
              {hints.clips && hints.clips.length > 0 && (
                <div className="space-y-1 pt-1">
                  <p className="font-medium text-stone-600">Best video clips to check:</p>
                  {hints.clips.map((c, idx) => (
                    <p key={idx} className="text-stone-600">
                      <a href={`https://www.youtube.com/watch?v=${videoId}&t=${c.secs}s`} target="_blank" rel="noreferrer"
                        className="font-mono text-[var(--brand)] hover:underline">{c.at}</a>{" "}
                      <span className="text-stone-400">({c.why})</span>{" "}
                      {c.before ? `…${c.before} ` : ""}“{c.turn}”
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
          <label className={lab}>Name<input ref={nameRef} name="name" defaultValue={s.name ?? ""} maxLength={80} className={input} placeholder="First and last name" /></label>
          <label className={lab}>Role at this meeting
            <input ref={roleRef} name="role" defaultValue={hand ? s.role ?? "" : ""} maxLength={80} className={input}
              placeholder={s.role && !hand ? `Now: ${s.role}` : "e.g. Engineer for the applicant"} />
          </label>
          <label className={lab}>Kind of role
            <select ref={kindRef} name="role_kind" defaultValue={hand ? s.role_kind ?? "other" : "public"} className={input}>
              {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label className={lab}>Why (kept in the log)<input ref={reasonRef} name="reason" maxLength={500} className={input} placeholder="e.g. introduces himself at 0:12:04" /></label>
          <p className="text-[11px] text-stone-500 sm:col-span-2">
            {s.role ? <>Role now: {s.role}{s.role_source ? `, ${SOURCE[s.role_source] ?? s.role_source}` : ""}. </> : null}
            The kind of role is used only when you type a role.
          </p>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button name="op" value="save" disabled={pending}
              className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 text-xs font-medium disabled:opacity-50">
              <Icon name="Check" size={12} />{pending ? "Saving…" : "Save"}
            </button>
            {s.name && (
              <button name="op" value="unknown" disabled={pending}
                className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 text-xs font-medium disabled:opacity-50">
                <Icon name="CircleHelp" size={12} />Not identified
              </button>
            )}
          </div>
          {state && <p role="status" className={`text-xs sm:col-span-2 ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</p>}
        </form>
      </details>
    </li>
  );
}

function UndoSpeaker({ id }: { id: number }) {
  const [state, action, pending] = useActionState(undoSpeaker, null);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button disabled={pending} className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-1.5 py-0.5 font-medium disabled:opacity-50">
        <Icon name="Undo2" size={11} />Undo
      </button>
      {state && !state.ok && <span role="status" className="ml-1 text-red-700">{state.message}</span>}
    </form>
  );
}
