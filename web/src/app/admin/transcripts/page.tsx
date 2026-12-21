import Link from "next/link";
import { Suspense } from "react";
import { CopyText } from "@/components/copy-text";
import { CleanupTranscript } from "@/components/cleanup-transcript";
import { FlagTranscript } from "@/components/flag-transcript";
import { Loading } from "@/components/ui";
import { Icon, StatusPill } from "@/components/visual";
import { fmtDay } from "@/lib/sources";
import { clockOf } from "@/lib/video";
import { getFlagged, getImported, getOutputs, type FlagRow, type ImportedRow, type OutputRow } from "@/lib/transcripts-admin";

export const metadata = { title: "Transcripts" };

const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-stone-500";
const td = "px-3 py-2 align-top text-sm";

type Stage = "waiting" | "review" | "imported";
type Row = { stage: Stage; meeting_id?: number; board?: string | null; date?: string | null; key: string;
  flag?: FlagRow; out?: OutputRow; imp?: ImportedRow };

const STAGES: { id: Stage; label: string; icon: "Flag" | "UserCheck" | "Check" }[] = [
  { id: "waiting", label: "Waiting for the Mac", icon: "Flag" },
  { id: "review", label: "Transcribed, ready to review", icon: "UserCheck" },
  { id: "imported", label: "Imported", icon: "Check" },
];

export default function TranscriptsPage({ searchParams }: PageProps<"/admin/transcripts">) {
  return (
    <Suspense fallback={<Loading />}>
      <Transcripts searchParams={searchParams} />
    </Suspense>
  );
}

async function Transcripts({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const want = (Array.isArray(sp.stage) ? sp.stage[0] : sp.stage) as Stage | undefined;
  const [flagged, outputs, imported] = await Promise.all([getFlagged(), getOutputs(), getImported()]);
  const files = outputs.ok ? outputs.data.outputs : [];

  // One row per meeting-run: a Mac output file (ready to review, or imported with its files still on disk), a flagged
  // meeting the Mac hasn't done, or an imported transcript with nothing left on disk.
  const rows: Row[] = [];
  const seen = new Set<number>();
  for (const o of files) {
    if (o.error || !o.meeting_id) continue;
    seen.add(o.meeting_id);
    rows.push({ stage: o.state === "imported" ? "imported" : "review", key: o.file, meeting_id: o.meeting_id, board: o.board, date: o.date, out: o });
  }
  for (const f of flagged) {
    if (seen.has(f.meeting_id)) continue;
    rows.push({ stage: "waiting", key: `f${f.meeting_id}`, meeting_id: f.meeting_id, board: f.board, date: f.date, flag: f });
  }
  for (const i of imported) {
    if (seen.has(i.meeting_id)) continue;
    rows.push({ stage: "imported", key: `i${i.meeting_id}`, meeting_id: i.meeting_id, board: i.board, date: i.date, imp: i });
  }
  const order: Record<Stage, number> = { waiting: 0, review: 1, imported: 2 };
  rows.sort((a, b) => order[a.stage] - order[b.stage] || String(b.date).localeCompare(String(a.date)));
  const count = (st: Stage) => rows.filter((r) => r.stage === st).length;
  const shown = want && STAGES.some((s) => s.id === want) ? rows.filter((r) => r.stage === want) : rows;
  const waiting = rows.filter((r) => r.stage === "waiting").length;
  const cleanable = rows.filter((r) => r.out?.cleanable_bytes);
  const cleanBytes = cleanable.reduce((a, r) => a + (r.out?.cleanable_bytes ?? 0), 0);
  const broken = files.filter((o) => o.error);

  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-sm text-stone-600">
        Enhanced transcripts (Whisper with speaker labels), every meeting in one list. <strong>Flag</strong> a meeting on its page,
        <strong> transcribe</strong> it on the Mac, <strong>review</strong> who is speaking, then <strong>import</strong>. After an import the
        Mac run&rsquo;s working files can go.
      </p>

      <nav className="flex flex-wrap gap-2 text-sm" aria-label="Stage">
        <Link href="/admin/transcripts" className={`rounded-full border px-3 py-1 ${!want ? "border-[var(--brand)] bg-white font-medium text-[var(--brand)]" : "border-stone-300 text-stone-600 hover:bg-stone-50"}`}>
          All <span className="tabular-nums text-stone-500">{rows.length}</span>
        </Link>
        {STAGES.map((s) => (
          <Link key={s.id} href={`/admin/transcripts?stage=${s.id}`}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${want === s.id ? "border-[var(--brand)] bg-white font-medium text-[var(--brand)]" : "border-stone-300 text-stone-600 hover:bg-stone-50"}`}>
            <Icon name={s.icon} size={13} />{s.label} <span className="tabular-nums text-stone-500">{count(s.id)}</span>
          </Link>
        ))}
      </nav>

      {!outputs.ok && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{outputs.error}</p>}

      {waiting > 0 && (want === undefined || want === "waiting") && (
        <div className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm">
          <p className="font-medium text-stone-800">On the Mac, transcribe all {waiting} waiting:</p>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <code className="rounded bg-white px-2 py-1 text-xs">tools/mac-transcribe/mac-transcribe --server $MYTOWN_SERVER --flagged --no-push</code>
            <CopyText text="tools/mac-transcribe/mac-transcribe --server $MYTOWN_SERVER --flagged --no-push" label="Copy" />
          </p>
          <p className="mt-1 text-xs text-stone-500">
            <code>--no-push</code> keeps the output on the Mac so you can review it here first; leave it off to import straight away.
            Put the output folder under <code>data/enhanced-transcripts/</code> and it shows up as ready to review.
          </p>
        </div>
      )}

      {cleanable.length > 0 && (want === undefined || want === "imported") && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 bg-white p-3 text-sm">
          <span className="text-stone-700">
            {cleanable.length} imported {cleanable.length === 1 ? "run still has" : "runs still have"} working files (audio, word chunks, names and
            digests). The site keeps the full output and the transcript, so they are not needed again.
          </span>
          <CleanupTranscript bytes={cleanBytes} count={cleanable.length} />
        </div>
      )}

      {shown.length === 0 ? (
        <p className="text-sm text-stone-600">
          {rows.length === 0 ? <>Nothing yet. Open a meeting while signed in and press <em>Flag for enhanced transcript</em>.</> : "Nothing at this stage."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
          <table className="min-w-full divide-y divide-stone-100">
            <thead><tr><th className={th}>Meeting</th><th className={th}>Stage</th><th className={th}>Speakers named</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-stone-100">{shown.map((r) => <RowView key={r.key} r={r} />)}</tbody>
          </table>
        </div>
      )}

      {broken.length > 0 && (
        <ul className="space-y-1 text-xs text-red-700">
          {broken.map((o) => <li key={o.file}><span className="font-mono">{o.file}</span> {o.error}</li>)}
        </ul>
      )}
    </div>
  );
}

const btn = "inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium hover:bg-stone-50";

function RowView({ r }: { r: Row }) {
  const o = r.out;
  const named = o ? `${o.named ?? 0} of ${o.speakers ?? 0}` : r.imp ? `${r.imp.named} of ${r.imp.speakers}` : "–";
  return (
    <tr>
      <td className={td}>
        <Link href={`/meetings/${r.meeting_id}`} className="font-medium text-[var(--brand)] hover:underline">{r.board}</Link>
        <span className="text-stone-600"> · {r.date ? fmtDay(r.date) : ""}</span>
        {r.flag?.note && <p className="text-xs text-stone-500">{r.flag.note}</p>}
        {r.flag && <p className="text-xs text-stone-500">{r.flag.hours ? `${r.flag.hours.toFixed(1)} h · ` : ""}flagged by {r.flag.flagged_by}</p>}
        {o && <p className="font-mono text-[11px] text-stone-400">{o.file}</p>}
      </td>
      <td className={td}>
        {r.stage === "waiting" ? <StatusPill kind="open" icon="Flag">Waiting for the Mac</StatusPill>
          : r.stage === "imported" ? <StatusPill kind="done">Imported</StatusPill>
          : o?.state === "newer" ? <StatusPill kind="attention" icon="TriangleAlert">New run, not imported</StatusPill>
          : <StatusPill kind="open" icon="UserCheck">Ready to review</StatusPill>}
      </td>
      <td className={`${td} tabular-nums`}>
        {named}
        {o?.unnamed_s ? <span className="text-xs text-stone-500"> · {clockOf(o.unnamed_s)} unnamed talk</span> : null}
      </td>
      <td className={td}>
        <div className="flex flex-wrap items-center gap-2">
          {r.flag && <FlagTranscript meetingId={r.flag.meeting_id} flagged />}
          {o && (
            <Link href={`/admin/transcripts/review?file=${encodeURIComponent(o.file)}`} className={btn}>
              <Icon name="Video" size={14} />{r.stage === "imported" ? "Open review" : "Review speakers"}
            </Link>
          )}
          {r.stage === "imported" && <Link href={`/meetings/${r.meeting_id}?edit=1`} className={btn}><Icon name="PencilLine" size={14} />Fix speakers</Link>}
          {o?.cleanable_bytes ? <CleanupTranscript file={o.file} bytes={o.cleanable_bytes} /> : null}
        </div>
      </td>
    </tr>
  );
}
