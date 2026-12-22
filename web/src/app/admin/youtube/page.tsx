import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { Icon, StatusPill } from "@/components/visual";
import { fmtAgo, fmtDay, fmtWhen } from "@/lib/sources";
import type { StatusKind } from "@/lib/visual";
import { getYouTubeStatus, type QueueEvent, type QueueVideo, type YouTubeStatus } from "@/lib/youtube-admin";
import { AutoRefresh } from "../auto-refresh";
import { EndPause, VideoActions } from "./queue-forms";

export const metadata = { title: "YouTube" };

const td = "px-3 py-2 align-top text-sm";
const SHOWN = 15;

const EVENTS: Record<QueueEvent, { kind: StatusKind; label: string }> = {
  fetched: { kind: "done", label: "Fetched" },
  listed: { kind: "quiet", label: "Channel listed" },
  pending: { kind: "quiet", label: "No captions yet" },
  no_captions: { kind: "open", label: "No captions" },
  refused: { kind: "attention", label: "Captions refused" },
  error: { kind: "urgent", label: "Failed" },
  paused: { kind: "attention", label: "YouTube paused us" },
  resumed: { kind: "active", label: "Pause ended" },
  edited: { kind: "quiet", label: "Changed by an editor" },
};
const STUCK: Record<string, { kind: StatusKind; label: string }> = {
  failed: { kind: "urgent", label: "Gave up" },
  no_captions: { kind: "open", label: "No captions" },
  skipped: { kind: "quiet", label: "Skipped" },
};

export default function YouTubePage() {
  return (
    <Suspense fallback={<Loading />}>
      <YouTube />
    </Suspense>
  );
}

function now(s: YouTubeStatus): { kind: StatusKind; label: string; note: React.ReactNode } {
  const pace = s.batch < s.full_batch
    ? <>It starts with {s.batch} video{s.batch > 1 ? "s" : ""} and doubles after each clean batch, up to {s.full_batch}.</>
    : <>Up to {s.full_batch} videos every {s.every_min} minutes.</>;
  if (s.running) return { kind: "active", label: "Fetching now", note: <>{s.running.detail ?? "Starting"} (<Link className="text-[var(--brand)] hover:underline" href={`/admin/runs/${s.running.id}`}>run #{s.running.id}</Link>)</> };
  if (s.cooldown) return { kind: "attention", label: "Paused by YouTube", note: <>Starts again {fmtWhen(s.cooldown.until)}. {pace}</> };
  if (!s.scheduler) return { kind: "quiet", label: "Not running", note: "This worker was started without its scheduler, so the queue doesn't move." };
  if (!s.active) return { kind: "quiet", label: "Not running here", note: <>{s.why} <Link className="text-[var(--brand)] hover:underline" href="/admin/schedule">Schedule</Link></> };
  if (!s.next_batch_at) return { kind: "done", label: "All caught up", note: "Nothing is waiting." };
  return { kind: "active", label: "Working through the queue", note: <>Next batch {fmtWhen(s.next_batch_at)}. {pace}</> };
}

async function YouTube() {
  const s = await getYouTubeStatus();
  if (!s) {
    return (
      <p className="max-w-2xl text-sm text-stone-700">
        The worker isn&rsquo;t answering, so the queue can&rsquo;t be read. Start it (<code>towndigest serve</code>, or the
        {" "}<code>worker</code> service) and reload. A worker built before this page was added also needs a rebuild.
      </p>
    );
  }
  const state = now(s);
  const done = s.counts.ok ?? 0;
  const total = done + s.due + s.later.length;
  const hours = Math.ceil(((s.due / s.full_batch) * s.every_min) / 60);

  return (
    <div className="space-y-10">
      <AutoRefresh active seconds={s.running ? 10 : 60} />
      <section className="space-y-4">
        <div>
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">YouTube transcripts <StatusPill kind={state.kind}>{state.label}</StatusPill></h2>
          <p className="mt-1 max-w-3xl text-sm text-stone-700">{state.note}</p>
        </div>

        <div className="max-w-3xl">
          <div className="h-2.5 overflow-hidden rounded-full bg-stone-200" role="img" aria-label={`${done} of ${total} videos fetched`}>
            <div className="h-full" style={{ width: `${total ? (done / total) * 100 : 100}%`, background: "var(--status-done)" }} />
          </div>
          <p className="mt-1.5 text-sm text-stone-700">
            <strong className="tabular-nums">{done}</strong> of <span className="tabular-nums">{total}</span> videos fetched,
            {" "}<strong className="tabular-nums">{s.due}</strong> waiting
            {s.later.length > 0 && <>, <span className="tabular-nums">{s.later.length}</span> to ask again later</>}.
            {s.due > 0 && s.active && <> About {hours} hour{hours > 1 ? "s" : ""} of work at full speed, longer if YouTube pauses us.</>}
          </p>
          {s.log.length > 0 && <p className="mt-1 text-xs text-stone-500">
            Last 24 hours: {s.last_24h.fetched ?? 0} fetched · {(s.last_24h.no_captions ?? 0) + (s.last_24h.pending ?? 0)} without captions ·
            {" "}{s.last_24h.refused ?? 0} refused · {s.last_24h.error ?? 0} failed · {s.last_24h.paused ?? 0} pauses
          </p>}
        </div>

        {s.cooldown && (
          <div className="max-w-3xl space-y-3 rounded-lg border border-stone-200 bg-white p-4 text-sm text-stone-700">
            <p>
              Paused for {s.cooldown.hours} hours since {fmtWhen(s.cooldown.at)}
              {s.cooldown.strikes > 1 && <> (pause {s.cooldown.strikes} in a row)</>}
              {s.cooldown.title && <>, while asking for <em>{s.cooldown.title}</em></>}. YouTube said:
              {" "}<q>{s.cooldown.reason.replace(/^ERROR:\s*/, "").split(" Use --cookies")[0]}</q>
            </p>
            <EndPause />
          </div>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold">Up next</h2>
        <p className="mt-1 text-sm text-stone-600">New meetings first, then the backlog by board importance, newest first.</p>
        {s.queue.length === 0 ? <p className="mt-2 text-sm text-stone-500">Nothing is waiting.</p> : (
          <>
            <Videos rows={s.queue.slice(0, SHOWN)} actions={(v) => (v.first ? ["skip"] : ["first", "skip"])} />
            {s.queue.length > SHOWN && (
              <details className="mt-2">
                <summary className="cursor-pointer text-sm font-medium text-[var(--brand)]">See the other {s.queue.length - SHOWN}</summary>
                <Videos rows={s.queue.slice(SHOWN)} actions={() => ["first", "skip"]} />
              </details>
            )}
          </>
        )}
      </section>

      {s.later.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold">Asked, waiting to ask again</h2>
          <p className="mt-1 text-sm text-stone-600">Captions can take a few days to appear. These don&rsquo;t hold up the others.</p>
          <Videos rows={s.later} actions={() => ["retry", "skip"]} />
        </section>
      )}

      <section>
        <h2 className="text-lg font-semibold">Stuck or left out</h2>
        <p className="mt-1 max-w-3xl text-sm text-stone-600">
          The worker won&rsquo;t ask for these again on its own. A meeting with no captions needs its audio transcribed.
        </p>
        {s.stuck.length === 0 ? <p className="mt-2 text-sm text-stone-500">None.</p>
          : <Videos rows={s.stuck} actions={() => ["retry"]} pill={(v) => STUCK[v.status]} />}
      </section>

      <section>
        <h2 className="text-lg font-semibold">What YouTube answered</h2>
        {s.log.length === 0 ? <p className="mt-2 text-sm text-stone-500">Nothing recorded yet. It fills in from the next batch on.</p> : (
          <div className="mt-2 overflow-x-auto rounded-lg border border-stone-200 bg-white">
            <table className="w-full">
              <thead className="sr-only"><tr><th>When</th><th>Result</th><th>Video and detail</th></tr></thead>
              <tbody className="divide-y divide-stone-100">
                {s.log.map((e, i) => (
                  <tr key={`${e.at}-${i}`}>
                    <td className={`${td} whitespace-nowrap text-stone-500`} title={fmtWhen(e.at)}>{fmtAgo(e.at)}</td>
                    <td className={td}><StatusPill kind={EVENTS[e.event]?.kind ?? "quiet"}>{EVENTS[e.event]?.label ?? e.event}</StatusPill></td>
                    <td className={`${td} w-full`}>
                      {e.title ?? e.source_id}
                      {e.detail && <span className="block break-words text-xs text-stone-500">{e.detail.split(" Use --cookies")[0]}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Videos({ rows, actions, pill }: {
  rows: QueueVideo[]; actions: (v: QueueVideo) => ("first" | "retry" | "skip")[]; pill?: (v: QueueVideo) => { kind: StatusKind; label: string };
}) {
  return (
    <div className="mt-2 overflow-x-auto rounded-lg border border-stone-200 bg-white">
      <table className="w-full">
        <thead className="sr-only"><tr><th>Video</th><th>Meeting date</th><th>Actions</th></tr></thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((v) => {
            const p = pill?.(v);
            const notes = [v.reason, v.retry_at && !pill ? `asks again ${fmtWhen(v.retry_at)}` : null, v.source].filter(Boolean);
            return (
              <tr key={v.video_id}>
                <td className={`${td} w-full`}>
                  <a href={v.url} target="_blank" rel="noreferrer" className="text-[var(--brand)] hover:underline">
                    {v.title || v.video_id}<Icon name="ExternalLink" size={12} className="ml-1 inline align-[-1px]" />
                  </a>
                  {p && <StatusPill kind={p.kind} className="ml-2">{p.label}</StatusPill>}
                  {v.first && <StatusPill kind="active" className="ml-2">Moved to front</StatusPill>}
                  <span className="block text-xs text-stone-500">{notes.join(" · ")}</span>
                </td>
                <td className={`${td} whitespace-nowrap text-stone-600`}>{v.meeting_date ? fmtDay(v.meeting_date) : "No date"}</td>
                <td className={td}><VideoActions source={v.source_id} video={v.video_id} title={v.title ?? v.video_id} actions={actions(v)} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
