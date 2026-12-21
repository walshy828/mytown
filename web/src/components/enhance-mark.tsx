"use client";

import { useActionState } from "react";
import { Icon } from "@/components/visual";
import { flagMeeting } from "@/lib/transcript-actions";
import type { EnhanceState } from "@/lib/transcripts-admin";

/** Editors only, on the meetings list: does this meeting have an enhanced transcript, and a one-click flag for the ones that don't. */
export function EnhanceMark({ meetingId, state }: { meetingId: number; state: EnhanceState }) {
  const [res, action, pending] = useActionState(flagMeeting, null);
  if (state === "enhanced") {
    return <span title="Has an enhanced transcript (editors only)" className="inline-flex items-center gap-1 text-xs text-emerald-700">
      <Icon name="Check" size={14} label="Has an enhanced transcript" />Enhanced</span>;
  }
  if (state === "none") {
    return <span title="No video captions to improve on (editors only)" className="inline-flex items-center gap-1 text-xs text-stone-400">
      <Icon name="CircleDashed" size={14} label="No video transcript" />No video</span>;
  }
  const flagged = state === "flagged";
  return (
    <form action={action} className="inline-flex items-center gap-1" title="Only editors see this">
      <input type="hidden" name="meeting_id" value={meetingId} />
      <button name="op" value={flagged ? "unflag" : "flag"} disabled={pending}
        aria-label={flagged ? "Flagged for enhanced transcript: remove flag" : "Flag for enhanced transcript"}
        title={flagged ? "Flagged for the Mac transcription run. Click to remove." : "Flag for enhanced transcript"}
        className={`inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 text-xs font-medium disabled:opacity-50 ${
          flagged ? "border-[var(--brand)] bg-white text-[var(--brand)]" : "border-stone-400 bg-stone-50 text-stone-700 hover:bg-white"}`}>
        <Icon name="Flag" size={13} />{flagged ? "Flagged" : "Flag"}
      </button>
      {res && !res.ok && <span role="status" className="text-xs text-red-700">{res.message}</span>}
    </form>
  );
}
