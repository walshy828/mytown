"use client";

import { useActionState } from "react";
import { Icon } from "@/components/visual";
import { saveRange } from "@/lib/transcript-actions";
import { clockOf, seekLink } from "@/lib/video";
import type { MeetingRange } from "@/lib/transcripts-admin";

/** Editors only: where the meeting really starts and ends in its video. Music and room noise before a Town Meeting
 *  (sometimes 30+ minutes) is left out of the enhanced transcript, the speaker list and the summary. */
export function MeetingRangeEditor({ meetingId, videoId, range }: { meetingId: number; videoId: string | null; range: MeetingRange }) {
  const [res, action, pending] = useActionState(saveRange, null);
  const set = range.start != null || range.end != null;
  const label = set
    ? `Meeting runs ${range.start != null ? clockOf(range.start) : "from the start"} to ${range.end != null ? clockOf(range.end) : "the end"}`
    : "Meeting range: whole video";
  const field = "w-24 rounded border border-stone-300 bg-white px-2 py-1 tabular-nums";
  return (
    <details className="rounded-md border border-dashed border-stone-400 bg-stone-50 px-3 py-2 text-sm" title="Only editors see this">
      <summary className="cursor-pointer font-medium text-stone-800">
        <Icon name="Clock" size={14} className="mr-1.5 inline" />{label}
        {set && <span className="ml-1.5 font-normal text-stone-600">({range.by === "human" ? "set by an editor" : "found from the captions"})</span>}
      </summary>
      <form action={action} className="mt-2 flex flex-wrap items-end gap-3">
        <input type="hidden" name="meeting_id" value={meetingId} />
        <label className="grid gap-0.5 text-xs text-stone-700">Starts at
          <input name="start" defaultValue={range.start != null ? clockOf(range.start) : ""} placeholder="0:37:56" className={field} />
        </label>
        <label className="grid gap-0.5 text-xs text-stone-700">Ends at
          <input name="end" defaultValue={range.end != null ? clockOf(range.end) : ""} placeholder="end of video" className={field} />
        </label>
        <label className="grid min-w-48 flex-1 gap-0.5 text-xs text-stone-700">Note (optional)
          <input name="reason" defaultValue={range.by === "human" ? range.reason ?? "" : ""} className="rounded border border-stone-300 bg-white px-2 py-1" />
        </label>
        <button name="op" value="save" disabled={pending} className="inline-flex items-center gap-1 rounded-md border border-stone-400 bg-white px-2.5 py-1 font-medium disabled:opacity-50">
          <Icon name="Check" size={14} />Save range</button>
        <button name="op" value="detect" disabled={pending} className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 disabled:opacity-50">
          <Icon name="SearchCheck" size={14} />Suggest from captions</button>
        {set && <button name="op" value="clear" disabled={pending} className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 disabled:opacity-50">
          <Icon name="X" size={14} />Use whole video</button>}
      </form>
      {videoId && range.start != null && (
        <p className="mt-2 text-xs text-stone-700">
          <a {...seekLink(videoId, range.start)} className="underline"><Icon name="Play" size={12} className="mr-1 inline" />Check the start in the video</a>
          {range.end != null && <> · <a {...seekLink(videoId, Math.max(0, range.end - 10))} className="underline">Check the end</a></>}
        </p>
      )}
      {range.reason && range.by === "auto" && <p className="mt-1 text-xs text-stone-600">Why: {range.reason}</p>}
      {res && <p role="status" className={`mt-1 text-xs ${res.ok ? "text-stone-700" : "text-red-700"}`}>{res.message}</p>}
    </details>
  );
}
