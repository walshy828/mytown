"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useMemo, useRef, useState } from "react";
import { MeetingVideo } from "@/components/meeting-video";
import { Icon, StatusPill } from "@/components/visual";
import { importOutput, saveName } from "@/lib/transcript-actions";
import type { Person, Review, ReviewSpeaker } from "@/lib/transcripts-admin";
import { clockOf, seekLink } from "@/lib/video";

const KINDS: [string, string][] = [
  ["member", "Member of this board"], ["chair", "Chair of this board"], ["liaison", "Liaison"], ["staff", "Town or school staff"],
  ["official_guest", "From another board"], ["applicant", "Applicant or their team"], ["public", "Resident or the public"],
  ["other", "Other"],
];
const input = "mt-1 w-full rounded border border-stone-300 bg-white px-2 py-1 text-sm";
const lab = "block text-xs font-medium text-stone-700";
const btn = "inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 text-xs font-medium hover:bg-stone-50 disabled:opacity-50";
const mins = (s: number) => (s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);
const SHOW = 120;

/**
 * Admin → Transcripts → Review speakers: the meeting video beside every voice the diarizer found. Pick a speaker to see
 * each time they spoke (click a time to play it), name them, and the name goes into the names file beside the
 * transcribe-out file. Import then stores the transcript with those names (worker/towndigest/transcript_review.py).
 */
export type NextFile = { file: string; label: string } | null;

export function SpeakerReview({ review, next, left }: { review: Review; next: NextFile; left: number }) {
  const { speakers, turns, video_id: video } = review;
  const firstUnnamed = speakers.find((s) => !s.name && s.seconds >= 20) ?? speakers.find((s) => !s.name) ?? speakers[0];
  const [sel, setSel] = useState(firstUnnamed?.id ?? "");
  const [onlyOpen, setOnlyOpen] = useState(true);
  const current = speakers.find((s) => s.id === sel) ?? speakers[0];
  // "Speaker 3" for voices with no name, numbered by first appearance like the imported transcript does
  const labels = useMemo(() => {
    const m = new Map<string, string>();
    [...speakers].sort((a, b) => a.first_s - b.first_s).forEach((s, i) => m.set(s.id, s.name ?? `Speaker ${i + 1}`));
    return m;
  }, [speakers]);
  const named = speakers.filter((s) => s.name).length;
  const open = speakers.filter((s) => !s.name);
  const shown = onlyOpen ? open : speakers;
  // the next voice with no name after this one in the list (most talk first), wrapping round
  const nextOpen = (from: string) => {
    const i = speakers.findIndex((s) => s.id === from);
    return [...speakers.slice(i + 1), ...speakers.slice(0, i)].find((s) => !s.name)?.id;
  };
  const [done, setDone] = useState(false);
  const advance = () => { const n = current ? nextOpen(current.id) : undefined; if (n) { setSel(n); setDone(false); } else setDone(true); };
  const people = review.people ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold">
          <Link href={`/meetings/${review.meeting_id}`} className="text-[var(--brand)] hover:underline">{review.board}</Link>
          <span className="font-normal text-stone-600"> · {review.date}</span>
        </h2>
        <span className="text-sm text-stone-600">{named} of {speakers.length} voices named</span>
        <span className="font-mono text-[11px] text-stone-400">{review.names_file}</span>
      </div>

      {!review.diarized && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          This run has no speaker labels (it was made with <code>--no-diarize</code>), so there is nobody to name. You can still import it.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        {/* Left stays in view while the right scrolls: play a clip, type the name, save, and the next voice loads. */}
        <div className="space-y-3 lg:sticky lg:top-2 lg:max-h-[calc(100vh-1rem)] lg:overflow-y-auto">
          <MeetingVideo videos={[{ id: video, label: "Meeting" }]} chapters={[]} />
          {current && (
            <section className="space-y-3 rounded-lg border border-stone-200 bg-white p-3">
              <h3 className="flex flex-wrap items-center gap-1.5 text-base font-semibold text-stone-900">
                <Icon name={current.name ? "UserCheck" : "CircleHelp"} size={16} />{labels.get(current.id)}
                <span className="text-xs font-normal text-stone-500">{mins(current.seconds)} · {current.turns} turns</span>
                <span className="font-mono text-xs font-normal text-stone-400">{current.id}</span>
              </h3>
              <NameForm key={current.id} file={review.file} video={video} s={current} people={people}
                taken={speakers.filter((x) => x.name && x.id !== current.id).map((x) => x.name as string)}
                allNamed={speakers.filter((x) => x.name).map((x) => x.name as string)}
                townMeeting={!!review.town_meeting} onSaved={advance} onSkip={advance} />
              {done && <p role="status" className="text-xs text-stone-600">That was the last voice with no name. Import below when you are ready.</p>}
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <div className="flex max-h-60 flex-col rounded-lg border border-stone-200 bg-white">
            <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-3 py-2 text-xs text-stone-500">
              <span className="flex items-center gap-1.5"><Icon name="Users" size={13} />Voices, most talk first</span>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />Not named yet ({open.length})
              </label>
            </div>
            <ul className="flex-1 divide-y divide-stone-100 overflow-y-auto">
              {shown.length === 0 && <li className="px-3 py-3 text-sm text-stone-600">Everyone has a name.</li>}
              {shown.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => { setSel(s.id); setDone(false); }} aria-current={s.id === current?.id ? "true" : undefined}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-stone-50 ${s.id === current?.id ? "bg-[var(--brand)]/10" : ""}`}>
                    <Icon name={s.name ? "UserCheck" : "CircleHelp"} size={14} className={s.name ? "text-[var(--brand)]" : "text-stone-400"} />
                    <span className="min-w-0 flex-1 truncate">
                      <span className={s.name ? "font-medium text-stone-900" : "italic text-stone-600"}>{labels.get(s.id)}</span>
                      {s.role && <span className="text-stone-500"> · {s.role}</span>}
                      {s.hints?.conflict && <span className="ml-1.5 inline-flex align-middle"><StatusPill kind="attention" icon="TriangleAlert">Conflict</StatusPill></span>}
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-stone-500">{mins(s.seconds)} · {s.turns}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {current && <Turns key={current.id} video={video} s={current} turns={turns} labels={labels}
            duration={review.duration_s ?? turns.at(-1)?.[2] ?? 0} />}
        </div>
      </div>

      <ImportBar review={review} named={named} next={next} left={left} />
    </div>
  );
}

function Turns({ video, s, turns, labels, duration }: {
  video: string; s: ReviewSpeaker; turns: Review["turns"]; labels: Map<string, string>; duration: number;
}) {
  const [all, setAll] = useState(false);
  const mine = useMemo(() => turns.map((t, i) => ({ t, i })).filter(({ t }) => t[0] === s.id), [turns, s.id]);
  const list = all ? mine : mine.slice(0, SHOW);
  return (
    <section className="min-w-0 rounded-lg border border-stone-200 bg-white p-3">
      <p className="flex items-center gap-1.5 text-sm font-medium text-stone-800">
        <Icon name="ListChecks" size={14} />Every time they spoke ({mine.length})
        <span className="text-xs font-normal text-stone-500">· click a time to play it</span>
      </p>
      {/* where in the meeting: one tick per turn */}
      <div className="relative mt-2 h-3 rounded bg-stone-100" aria-hidden>
        {mine.map(({ t }, k) => (
          <a key={k} {...seekLink(video, Math.max(0, t[1] - 2))} tabIndex={-1}
            className="absolute top-0 h-3 w-[3px] bg-[var(--brand)]/70 hover:bg-[var(--brand)]"
            style={{ left: `${Math.min(99.5, (t[1] / Math.max(duration, 1)) * 100)}%` }} />
        ))}
      </div>
      <ul className="mt-2 max-h-[32rem] space-y-1.5 overflow-y-auto pr-1 text-sm">
        {list.map(({ t, i }) => {
          const prev = i > 0 ? turns[i - 1][0] : null;
          return (
            <li key={i} className="flex gap-3">
              <a {...seekLink(video, Math.max(0, t[1] - 2))} className="shrink-0 font-mono text-xs leading-6 text-[var(--brand)] hover:underline">{clockOf(t[1])}</a>
              <span className="min-w-0 text-stone-700">
                {prev && prev !== s.id && <span className="mr-1 text-xs text-stone-400">after {labels.get(prev) ?? prev}:</span>}
                {t[3]}
              </span>
            </li>
          );
        })}
      </ul>
      {!all && mine.length > SHOW && (
        <button type="button" onClick={() => setAll(true)} className={`${btn} mt-2`}>Show all {mine.length}</button>
      )}
    </section>
  );
}

function NameForm({ file, video, s, people, taken, allNamed, townMeeting, onSaved, onSkip }: {
  file: string; video: string; s: ReviewSpeaker; people: Person[]; taken: string[]; allNamed: string[]; townMeeting: boolean;
  onSaved: () => void; onSkip: () => void;
}) {
  const [state, action, pending] = useActionState(saveName, null);
  // saved: go straight to the next voice with no name
  const advanced = useRef(false);
  useEffect(() => {
    if (state?.ok && !advanced.current) { advanced.current = true; onSaved(); }
  }, [state, onSaved]);
  const nameLow = (n: string) => n.toLowerCase();
  const takenSet = new Set(taken.map(nameLow));
  // same person: same full name, or same last name and first initial (Bob / Robert is left for a person to judge)
  const key = (n: string) => { const w = n.toLowerCase().split(/\s+/).filter(Boolean); return `${w.at(-1) ?? ""}|${w[0]?.[0] ?? ""}`; };
  const namedKeys = new Set(allNamed.map(key));
  const heard = (p: Person) => namedKeys.has(key(p.name));
  const away = people.filter((p) => p.group === "member" && p.absent && !heard(p));
  const quiet = people.filter((p) => p.group === "member" && !p.absent && !heard(p));
  const pick = (p: Person) => fill(p.name, p.group === "member" ? "" : (p.role ?? ""), p.group === "member" ? "member" : "staff");
  const nameRef = useRef<HTMLInputElement>(null);
  const roleRef = useRef<HTMLInputElement>(null);
  const kindRef = useRef<HTMLSelectElement>(null);
  const h = s.hints;
  function fill(name: string, role?: string, kind?: string) {
    if (nameRef.current && name) nameRef.current.value = name;
    if (roleRef.current && role !== undefined) roleRef.current.value = role;
    if (kindRef.current && kind) kindRef.current.value = kind;
    nameRef.current?.focus();
  }
  return (
    <>
      {h && (h.conflict || h.voice?.length || h.ai || h.clips?.length) && (
        <div className="space-y-1.5 rounded border border-stone-200 bg-stone-50 p-2.5 text-xs">
          {h.conflict && <p className="flex items-center gap-1.5 font-medium text-amber-800"><Icon name="TriangleAlert" size={13} />Conflict: {h.conflict}</p>}
          {h.note && <p className="text-stone-600">{h.note}</p>}
          {h.voice && h.voice.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-stone-500">Voice matches{s.voice_filled ? " (strong one filled in below)" : ""}:</span>
              {h.voice.map((v) => (
                <button key={v.name} type="button" onClick={() => fill(v.name)} className={btn}>{v.name} ({v.score.toFixed(2)})</button>
              ))}
            </div>
          )}
          {h.ai?.name && (
            <div className="flex flex-wrap items-center gap-1.5 text-stone-700">
              <span className="text-stone-500">AI ({h.ai.confidence ?? "suggested"}):</span>
              <button type="button" onClick={() => fill(h.ai?.name ?? "", h.ai?.role, h.ai?.role_kind)} className={btn}>
                Use {h.ai.name}{h.ai.role ? ` · ${h.ai.role}` : ""}
              </button>
              {h.ai.quote && <span className="italic text-stone-500">“{h.ai.quote}”</span>}
            </div>
          )}
          {h.clips && h.clips.length > 0 && (
            <div className="space-y-1 pt-1">
              <p className="font-medium text-stone-600">Best clips to check:</p>
              {h.clips.map((c, k) => (
                <p key={k} className="text-stone-600">
                  <a {...seekLink(video, c.secs)} className="font-mono text-[var(--brand)] hover:underline">{c.at}</a>{" "}
                  <span className="text-stone-400">({c.why})</span> {c.before ? `…${c.before} ` : ""}“{c.turn}”
                </p>
              ))}
            </div>
          )}
        </div>
      )}
      {/* Submitted by hand so a refused change keeps what was typed (React resets a form after its action). */}
      <form onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(async () => { action(fd); });
      }} className="grid gap-2">
        <input type="hidden" name="file" value={file} />
        <input type="hidden" name="speaker" value={s.id} />
        <label className={lab}>Name
          <input ref={nameRef} name="name" defaultValue={s.name ?? ""} maxLength={80} className={input} placeholder="First and last name"
            list="usual-people" autoFocus autoComplete="off" />
          <datalist id="usual-people">{people.map((p) => <option key={p.name} value={p.name}>{p.role ?? ""}</option>)}</datalist>
        </label>
        <label className={lab}>Role at this meeting (optional)
          <input ref={roleRef} name="role" defaultValue={s.role ?? ""} maxLength={80} className={input} placeholder="e.g. Engineer for the applicant" />
        </label>
        <label className={lab}>Kind of role
          <select ref={kindRef} name="role_kind" defaultValue={s.role_kind ?? "public"} className={input}>
            {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <p className="text-[11px] text-stone-500">Leave the role empty for board members and staff: it comes from the rosters and minutes.</p>
        <div className="flex flex-wrap gap-2">
          <button name="op" value="save" disabled={pending} className="inline-flex items-center gap-1.5 rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50"><Icon name="Check" size={14} />{pending ? "Saving…" : "Save and next voice"}</button>
          {s.name && <button name="op" value="unknown" disabled={pending} className={btn}><Icon name="CircleHelp" size={12} />Not identified</button>}
          <button type="button" onClick={onSkip} className={btn}>Skip for now</button>
        </div>
        {state && <p role="status" className={`text-xs ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</p>}
      </form>
      <details open className="rounded border border-stone-200 bg-stone-50 text-xs">
        <summary className="flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 font-medium text-stone-700">
          <Icon name="Users" size={13} />Who usually attends
        </summary>
        <div className="space-y-2 px-2.5 pb-2.5">
          {townMeeting && <p className="text-stone-600">Town Meeting is mostly residents, so there is no usual list. Name the moderator, board members and town staff you recognize; leave the rest as “Resident”.</p>}
          {!townMeeting && people.length === 0 && <p className="text-stone-600">No members or attendees found for this board on this date.</p>}
          {people.length > 0 && !townMeeting && (
            quiet.length === 0
              ? <p className="flex items-center gap-1.5 text-stone-700"><Icon name="Check" size={13} />Every board member has a voice.</p>
              : <p className="flex items-start gap-1.5 text-amber-900"><Icon name="TriangleAlert" size={13} className="mt-0.5 shrink-0" />
                  <span>No voice matched yet for {quiet.map((p) => p.name).join(", ")}. They may have been absent, spoken little, or be one of the unnamed voices.</span></p>
          )}
          {away.length > 0 && <p className="flex items-start gap-1.5 text-stone-700"><Icon name="CircleHelp" size={13} className="mt-0.5 shrink-0" />
            <span>Absent according to the minutes: {away.map((p) => p.name).join(", ")}.</span></p>}
          {(["member", "staff"] as const).map((g) => {
            const list = people.filter((p) => p.group === g);
            if (!list.length) return null;
            return (
              <div key={g}>
                <p className="mb-1 text-stone-500">{g === "member" ? "Board members" : "Staff and others listed in the minutes"} · click to fill the name{g === "staff" ? " and role" : ""}</p>
                <div className="flex flex-wrap gap-1">
                  {list.map((p) => (
                    <button key={p.name} type="button" onClick={() => pick(p)} title={p.sources.join(", ")}
                      className={`${btn} ${takenSet.has(nameLow(p.name)) ? "bg-stone-100 text-stone-400" : g === "member" && !heard(p) && !p.absent ? "border-amber-400" : ""}`}>
                      {takenSet.has(nameLow(p.name)) && <Icon name="Check" size={11} />}{p.name}
                      {p.role && <span className="font-normal text-stone-500">· {p.role}</span>}
                      {p.absent && <span className="font-normal text-stone-500">· absent</span>}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          {people.length > 0 && <p className="text-stone-500">Greyed with a check: already given to another voice here (the same person can be split in two; use the same spelling).</p>}
        </div>
      </details>
    </>
  );
}

function ImportBar({ review, named, next, left }: { review: Review; named: number; next: NextFile; left: number }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(importOutput, null);
  const goNext = useRef(false);
  const open = review.speakers.filter((s) => !s.name);
  const openSecs = open.reduce((a, s) => a + s.seconds, 0);
  const nextHref = next ? `/admin/transcripts/review?file=${encodeURIComponent(next.file)}` : "/admin/transcripts?stage=review";
  useEffect(() => { if (state?.ok && goNext.current) { goNext.current = false; router.push(nextHref); } }, [state, nextHref, router]);
  const primary = "inline-flex items-center gap-1.5 rounded-md bg-[var(--brand)] px-3 py-1.5 font-medium text-white hover:brightness-110 disabled:opacity-50";
  return (
    <form action={action} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-stone-300 bg-stone-50 p-3 text-sm">
      <input type="hidden" name="file" value={review.file} />
      <span className="flex items-center gap-1.5 font-medium text-stone-800"><Icon name="Files" size={15} />Import into the site</span>
      <span className="text-stone-600">
        {named} named{open.length > 0 ? `, ${open.length} not named (${mins(openSecs)} of talk shows as “Speaker N”)` : ""}.
        {review.state === "imported" && " Already imported: this replaces it."}
        {review.state === "newer" && " A newer run than the imported one."}
      </span>
      <label className="flex cursor-pointer items-center gap-1.5 text-stone-700">
        <input type="checkbox" name="summarize" defaultChecked />Write the meeting summary again now
      </label>
      <label className="flex cursor-pointer items-center gap-1.5 text-stone-700" title="Audio, word chunks, names and digests of this run. The site keeps the full output.">
        <input type="checkbox" name="cleanup" defaultChecked />Delete working files after import
      </label>
      <span className="flex flex-wrap items-center gap-2">
        <button disabled={pending} onClick={() => { goNext.current = false; }} className={next ? "inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-1.5 font-medium hover:bg-stone-50 disabled:opacity-50" : primary}>
          <Icon name="Check" size={14} />{pending && !goNext.current ? "Importing…" : "Import transcript"}
        </button>
        {next && (
          <button disabled={pending} onClick={() => { goNext.current = true; }} className={primary} title={`Next: ${next.label}`}>
            <Icon name="Check" size={14} />{pending && goNext.current ? "Importing…" : `Import and next (${left} left)`}
          </button>
        )}
      </span>
      {next && <p className="w-full text-xs text-stone-500">Next in the list: {next.label}.</p>}
      {state && <p role="status" className={`w-full text-xs ${state.ok ? "text-green-700" : "text-red-700"}`}>
        {state.message}{state.ok && !goNext.current && <> <Link href={`/meetings/${review.meeting_id}`} className="underline">Open the meeting</Link>
          {" · "}<Link href={nextHref} className="underline">{next ? "Review the next one" : "Back to the list"}</Link>.</>}
      </p>}
    </form>
  );
}
