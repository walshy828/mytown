import Link from "next/link";
import { Suspense } from "react";
import { CopyText } from "@/components/copy-text";
import { CleanupTranscript } from "@/components/cleanup-transcript";
import { FlagTranscript } from "@/components/flag-transcript";
import { FilterList } from "@/components/filter-list";
import { Loading } from "@/components/ui";
import { Icon, StatusPill } from "@/components/visual";
import { fmtDay } from "@/lib/sources";
import { clockOf } from "@/lib/video";
import { AdminHeader, BTN, BTN_MAIN } from "../admin-header";
import { NextUp } from "../next-up";
import { getFlagged, getImported, getOutputs, type FlagRow, type ImportedRow, type OutputRow } from "@/lib/transcripts-admin";

export const metadata = { title: "Transcripts" };

const ROW = "lg:grid lg:grid-cols-[minmax(0,1fr)_12rem_10rem_18rem] lg:items-center lg:gap-x-4";

/** The Mac tool, pointed at this site's worker as the Mac reaches it (MYTOWN_SERVER in .env when the site runs on another machine). */
const MAC = `tools/mac-transcribe/mac-transcribe --server ${process.env.MYTOWN_SERVER || "http://localhost:8077"}`;

type Stage = "waiting" | "review" | "imported";
type Row = { stage: Stage; meeting_id?: number; board?: string | null; date?: string | null; key: string;
  flag?: FlagRow; out?: OutputRow; imp?: ImportedRow };

const STAGES: { id: Stage; label: string; icon: "Flag" | "UserCheck" | "Check" }[] = [
  { id: "review", label: "Ready to review", icon: "UserCheck" },
  { id: "waiting", label: "Waiting for the Mac", icon: "Flag" },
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
  const order: Record<Stage, number> = { review: 0, waiting: 1, imported: 2 };
  rows.sort((a, b) => order[a.stage] - order[b.stage] || String(b.date).localeCompare(String(a.date)));
  const waiting = rows.filter((r) => r.stage === "waiting").length;
  const cleanable = rows.filter((r) => r.out?.cleanable_bytes);
  const orphans = outputs.ok ? outputs.data.orphans ?? [] : [];      // working folders whose output file is gone
  const cleanCount = cleanable.length + orphans.length;
  const cleanBytes = cleanable.reduce((a, r) => a + (r.out?.cleanable_bytes ?? 0), 0) + orphans.reduce((a, o) => a + o.bytes, 0);
  const broken = files.filter((o) => o.error);

  const first = rows.find((r) => r.stage === "review")?.out;

  return (
    <div className="space-y-5">
      <AdminHeader title="Transcripts" intro={<>Better transcripts, with speakers named, for chosen meetings. <strong>Flag</strong> a meeting on its page, transcribe it
        on the Mac, <strong>name</strong> who is speaking here, then <strong>import</strong>.</>}
        actions={first && <Link href={`/admin/transcripts/review?file=${encodeURIComponent(first.file)}`} className={BTN_MAIN}>Start with the first<Icon name="ArrowRight" size={15} /></Link>} />
      {sp.finished && !first && <NextUp after="transcripts" clear="Every transcript is reviewed." />}

      {!outputs.ok && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{outputs.error}</p>}

      {waiting > 0 && (
        <details open={!first} className="rounded-lg border border-stone-200 bg-white p-3 text-sm">
          <summary className="cursor-pointer font-medium text-stone-800">Transcribe the {waiting} waiting on the Mac: two commands</summary>
          <p className="mt-1 text-xs text-stone-500">Run them in Terminal, from the project folder (<code>mytown</code>).</p>
          <ol className="mt-2 space-y-3">
            <MacStep n={1} title="List the flagged meetings" cmd={`${MAC} --flagged --list`}>
              Shows each flagged meeting with its length. It changes nothing: check the list before you start.
            </MacStep>
            <MacStep n={2} title="Transcribe them" cmd={`${MAC} --flagged --no-push`}>
              Downloads the audio and transcribes every meeting on that list. <code>--no-push</code> keeps the output on the Mac, in{" "}
              <code>data/enhanced-transcripts/remote</code>, so you can review it here first; leave it off to import straight away.
              To do only one, replace <code>--flagged</code> with <code>--meeting</code> and the number after the row number in the list.
            </MacStep>
          </ol>
        </details>
      )}

      {cleanCount > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 bg-white p-3 text-sm">
          <span className="text-stone-700">
            {cleanCount} imported {cleanCount === 1 ? "run still has" : "runs still have"} working files (audio, word chunks, names and
            digests). The site keeps the full output and the transcript, so they are not needed again.
          </span>
          <CleanupTranscript bytes={cleanBytes} count={cleanCount} />
        </div>
      )}

      <FilterList url noun="transcripts" placeholder="Search by board or date"
        filters={STAGES.map((s) => ({ id: s.id, label: s.label, tag: s.id, icon: <Icon name={s.icon} size={13} /> }))}
        empty={rows.length === 0 ? <>Nothing yet. Open a meeting while signed in and press <em>Flag for enhanced transcript</em>.</> : "No transcript matches."}
        head={<div className={`px-4 py-2 ${ROW}`}><span>Meeting</span><span>Stage</span><span>Speakers named</span><span /></div>}
        items={rows.map((r) => ({ key: r.key, tags: [r.stage], text: `${r.board ?? ""} ${r.date ?? ""} ${r.date ? fmtDay(r.date) : ""} ${r.flag?.note ?? ""}`, node: <RowView r={r} first={r.out === first} /> }))} />

      {broken.length > 0 && (
        <ul className="space-y-1 text-xs text-red-700">
          {broken.map((o) => <li key={o.file}><span className="font-mono">{o.file}</span> {o.error}</li>)}
        </ul>
      )}
    </div>
  );
}

function RowView({ r, first }: { r: Row; first: boolean }) {
  const o = r.out;
  const named = o ? `${o.named ?? 0} of ${o.speakers ?? 0}` : r.imp ? `${r.imp.named} of ${r.imp.speakers}` : null;
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm ${ROW}`}>
      <div className="min-w-0 basis-full lg:basis-auto">
        <Link href={`/meetings/${r.meeting_id}`} className="font-medium text-[var(--brand)] hover:underline">{r.board}</Link>
        <span className="text-stone-600">, {r.date ? fmtDay(r.date) : ""}</span>
        {r.flag?.note && <p className="text-xs text-stone-500">{r.flag.note}</p>}
        {r.flag && <p className="text-xs text-stone-500">{r.flag.hours ? `${r.flag.hours.toFixed(1)} h, ` : ""}flagged by {r.flag.flagged_by}</p>}
      </div>
      <div>
        {r.stage === "waiting" ? <StatusPill kind="open" icon="Flag">Waiting for the Mac</StatusPill>
          : r.stage === "imported" ? <StatusPill kind="done">Imported</StatusPill>
          : o?.state === "newer" ? <StatusPill kind="attention">New run, not imported</StatusPill>
          : <StatusPill kind="attention" icon="UserCheck">Ready to review</StatusPill>}
      </div>
      <p className="tabular-nums text-stone-700">
        {named ? <>{named}<span className="lg:hidden"> speakers named</span></> : <span className="hidden text-stone-500 lg:inline">Not transcribed yet</span>}
        {o?.unnamed_s ? <span className="block text-xs text-stone-500">{clockOf(o.unnamed_s)} of unnamed talk</span> : null}
      </p>
      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
        {r.flag && <FlagTranscript meetingId={r.flag.meeting_id} flagged />}
        {o && (
          <Link href={`/admin/transcripts/review?file=${encodeURIComponent(o.file)}`} className={first && r.stage === "review" ? BTN_MAIN : BTN}>
            {r.stage === "imported" ? "Open review" : "Name speakers"}
          </Link>
        )}
        {r.stage === "imported" && <Link href={`/meetings/${r.meeting_id}?edit=1`} className={BTN}><Icon name="PencilLine" size={14} />Fix speakers</Link>}
        {o?.cleanable_bytes ? <CleanupTranscript file={o.file} bytes={o.cleanable_bytes} /> : null}
      </div>
    </div>
  );
}

function MacStep({ n, title, cmd, children }: { n: number; title: string; cmd: string; children: React.ReactNode }) {
  return (
    <li>
      <p className="font-medium text-stone-800">Step {n}. {title}</p>
      <p className="mt-1 flex flex-wrap items-center gap-2">
        <code className="min-w-0 break-all rounded bg-stone-100 px-2 py-1 text-xs">{cmd}</code>
        <CopyText text={cmd} label="Copy" />
      </p>
      <p className="mt-1 text-xs text-stone-500">{children}</p>
    </li>
  );
}
