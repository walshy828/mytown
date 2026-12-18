"use client";

import { useEffect, useRef, useState } from "react";
import type { Progress } from "@/lib/admin";

const TONE = { info: "text-stone-300", warn: "text-amber-300", error: "text-red-400" } as const;
const clock = (t: string) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** The run's on-screen log, plus what the AI provider is doing about limits: a retry countdown, retry and quota counts. */
export function RunLog({ progress, live }: { progress: Progress; live: boolean }) {
  const log = progress.log ?? [];
  const stats = progress.stats;
  const box = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);
  // Keep the newest line in view unless the reader has scrolled up to read.
  useEffect(() => {
    const el = box.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight;
  }, [log.length]);
  const left = live && progress.wait ? Math.ceil((new Date(progress.wait.until).getTime() - now) / 1000) : 0;
  const call = live ? progress.call : null;
  const waited = call ? Math.max(0, Math.floor((now - new Date(call.started_at).getTime()) / 1000)) : 0;
  const slow = call?.timeout ? waited > call.timeout : false;
  if (!log.length && !progress.wait && !call) return null;
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-stone-600">Log</span>
        {stats && stats.retries > 0 && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">⟳ {stats.retries} retr{stats.retries === 1 ? "y" : "ies"}</span>}
        {stats && stats.quota > 0 && <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-900">✕ {stats.quota} quota / key problem{stats.quota === 1 ? "" : "s"}</span>}
        {stats && stats.retries === 0 && stats.quota === 0 && <span className="text-stone-400">no rate limits or retries</span>}
      </div>
      {call && (
        <p className={`rounded border px-3 py-2 text-sm ${slow ? "border-red-300 bg-red-50 text-red-900" : "border-sky-200 bg-sky-50 text-sky-950"}`} role="status">
          <strong>⏳ Waiting on {call.who ?? "the model"} for {Math.floor(waited / 60)}m {String(waited % 60).padStart(2, "0")}s</strong>
          {" "}— about {Math.round((call.size ?? 0) / 1000)}k characters sent
          {call.attempt && call.attempts ? `, try ${call.attempt} of ${call.attempts}` : ""}
          {call.timeout ? `; gives up after ${call.timeout}s and moves to the next account` : ""}
          {slow ? " (past that; this account may not support a cutoff)" : ""}
        </p>
      )}
      {left > 0 && (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
          <strong>Waiting {left}s</strong> — {progress.wait!.why}
        </p>
      )}
      <div ref={box} className="max-h-64 overflow-y-auto rounded bg-stone-900 p-3 font-mono text-xs leading-relaxed" tabIndex={0} aria-label="Run log">
        {log.map((l, i) => (
          <div key={i} className={TONE[l.level] ?? TONE.info}>
            <span className="mr-2 text-stone-500">{clock(l.t)}</span>{l.msg}
          </div>
        ))}
      </div>
    </div>
  );
}
