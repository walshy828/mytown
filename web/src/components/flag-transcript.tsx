"use client";

import { useActionState } from "react";
import { Icon } from "@/components/visual";
import { flagMeeting } from "@/lib/transcript-actions";

/** Editors: put this meeting in the queue for an enhanced (Whisper + speakers) transcript, or take it out. */
export function FlagTranscript({ meetingId, flagged }: { meetingId: number; flagged: boolean }) {
  const [state, action, pending] = useActionState(flagMeeting, null);
  return (
    <form action={action} className="inline-flex items-center gap-2" title="Only editors see this">
      <input type="hidden" name="meeting_id" value={meetingId} />
      <button name="op" value={flagged ? "unflag" : "flag"} disabled={pending}
        className={`inline-flex items-center gap-1.5 rounded-md border border-dashed px-2.5 py-1 font-medium disabled:opacity-50 ${
          flagged ? "border-[var(--brand)] bg-white text-[var(--brand)]" : "border-stone-400 bg-stone-50 text-stone-800 hover:bg-white"}`}>
        <Icon name={flagged ? "Check" : "Flag"} size={14} />
        {flagged ? "Flagged for enhanced transcript · remove" : "Flag for enhanced transcript"}
      </button>
      {state && !state.ok && <span role="status" className="text-xs text-red-700">{state.message}</span>}
    </form>
  );
}
