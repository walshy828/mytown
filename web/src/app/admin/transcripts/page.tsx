import Link from "next/link";
import { Suspense } from "react";
import { CopyText } from "@/components/copy-text";
import { FlagTranscript } from "@/components/flag-transcript";
import { Loading } from "@/components/ui";
import { Icon, StatusPill } from "@/components/visual";
import { fmtDay } from "@/lib/sources";
import { clockOf } from "@/lib/video";
import { getFlagged, getOutputs, type OutputRow } from "@/lib/transcripts-admin";

export const metadata = { title: "Transcripts" };

const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-stone-500";
const td = "px-3 py-2 align-top text-sm";

export default function TranscriptsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Transcripts />
    </Suspense>
  );
}

async function Transcripts() {
  const [flagged, outputs] = await Promise.all([getFlagged(), getOutputs()]);
  const rows = outputs.ok ? outputs.data.outputs : [];
  return (
    <div className="space-y-8">
      <p className="max-w-3xl text-sm text-stone-600">
        Enhanced transcripts (Whisper with speaker labels) in three steps. <strong>1. Flag</strong> a meeting on its page.{" "}
        <strong>2. Transcribe</strong> the flagged ones on the Mac. <strong>3. Review</strong> who is speaking, with the video
        beside you, then <strong>import</strong>.
      </p>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--brand)]">
          <Icon name="Flag" size={18} />1. Flagged, waiting for the Mac
        </h2>
        {flagged.length === 0 ? (
          <p className="text-sm text-stone-600">
            Nothing flagged. Open a meeting while signed in and press <em>Flag for enhanced transcript</em>.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
              <table className="min-w-full divide-y divide-stone-100">
                <thead><tr><th className={th}>Meeting</th><th className={th}>Length</th><th className={th}>Flagged by</th><th className={th}><span className="sr-only">Remove</span></th></tr></thead>
                <tbody className="divide-y divide-stone-100">
                  {flagged.map((f) => (
                    <tr key={f.meeting_id}>
                      <td className={td}>
                        <Link href={`/meetings/${f.meeting_id}`} className="font-medium text-[var(--brand)] hover:underline">{f.board}</Link>
                        <span className="text-stone-600"> · {fmtDay(f.date)}</span>
                        {f.note && <p className="text-xs text-stone-500">{f.note}</p>}
                      </td>
                      <td className={`${td} tabular-nums`}>{f.hours ? `${f.hours.toFixed(1)} h` : "?"}</td>
                      <td className={`${td} text-stone-600`}>{f.flagged_by}</td>
                      <td className={td}><FlagTranscript meetingId={f.meeting_id} flagged /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm">
              <p className="font-medium text-stone-800">On the Mac, transcribe all {flagged.length} flagged:</p>
              <p className="mt-1 flex flex-wrap items-center gap-2">
                <code className="rounded bg-white px-2 py-1 text-xs">tools/mac-transcribe/mac-transcribe --server $MYTOWN_SERVER --flagged --no-push</code>
                <CopyText text="tools/mac-transcribe/mac-transcribe --server $MYTOWN_SERVER --flagged --no-push" label="Copy" />
              </p>
              <p className="mt-1 text-xs text-stone-500">
                <code>--no-push</code> keeps the output on the Mac so you can review it here first; leave it off to import straight away.
                Put the output folder under <code>data/enhanced-transcripts/</code> (the default is <code>remote/</code>) and it shows up below.
              </p>
            </div>
          </>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--brand)]">
          <Icon name="UserCheck" size={18} />2. Transcribed, ready to review
        </h2>
        {!outputs.ok ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{outputs.error}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-stone-600">
            No <code>transcribe-out-*.json</code> files under <code>data/enhanced-transcripts/</code> yet.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
            <table className="min-w-full divide-y divide-stone-100">
              <thead><tr><th className={th}>Meeting</th><th className={th}>Speakers named</th><th className={th}>Status</th><th className={th}><span className="sr-only">Open</span></th></tr></thead>
              <tbody className="divide-y divide-stone-100">{rows.map((r) => <OutputRowView key={r.file} r={r} />)}</tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-stone-500">
          Already imported ones are on the meeting page: <em>Correct</em> there fixes speakers in the live transcript.
        </p>
      </section>
    </div>
  );
}

function OutputRowView({ r }: { r: OutputRow }) {
  if (r.error) {
    return <tr><td className={td} colSpan={4}><span className="font-mono text-xs">{r.file}</span> <span className="text-red-700">{r.error}</span></td></tr>;
  }
  const all = r.speakers ?? 0, named = r.named ?? 0;
  return (
    <tr>
      <td className={td}>
        <Link href={`/meetings/${r.meeting_id}`} className="font-medium text-[var(--brand)] hover:underline">{r.board}</Link>
        <span className="text-stone-600"> · {r.date ? fmtDay(r.date) : ""}</span>
        <p className="font-mono text-[11px] text-stone-400">{r.file}</p>
      </td>
      <td className={`${td} tabular-nums`}>
        {named} of {all}
        {r.unnamed_s ? <span className="text-xs text-stone-500"> · {clockOf(r.unnamed_s)} unnamed talk</span> : null}
      </td>
      <td className={td}>
        {r.state === "imported" ? <StatusPill kind="done">Imported</StatusPill>
          : r.state === "newer" ? <StatusPill kind="attention" icon="TriangleAlert">New run, not imported</StatusPill>
          : <StatusPill kind="open">Not imported</StatusPill>}
      </td>
      <td className={td}>
        <Link href={`/admin/transcripts/review?file=${encodeURIComponent(r.file)}`}
          className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium hover:bg-stone-50">
          <Icon name="Video" size={14} />Review speakers
        </Link>
      </td>
    </tr>
  );
}
