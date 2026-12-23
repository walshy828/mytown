import Link from "next/link";
import { Suspense } from "react";
import { UndoCorrection } from "@/components/corrections";
import { FilterList } from "@/components/filter-list";
import { Icon, StatusPill } from "@/components/visual";
import { getAllCorrections, type CorrectionRow } from "@/lib/corrections";
import { fmtDay } from "@/lib/sources";
import { AdminHeader, BTN, BTN_MAIN } from "../admin-header";
import { NextUp } from "../next-up";

export const metadata = { title: "Corrections" };

export default function CorrectionsPage() {
  return <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><Corrections /></Suspense>;
}

const where = (c: CorrectionRow) => c.meeting_id ? `/meetings/${c.meeting_id}?edit=1` : `/documents/${c.document_id}?page=${c.page}&edit=1`;

/** Fixes editors made to the AI's reading of a source: the ones that stopped fitting first, then all that apply. */
async function Corrections() {
  const all = await getAllCorrections();
  const check = all.filter((c) => c.status === "needs_review"), live = all.filter((c) => c.status === "live");
  return (
    <div className="space-y-8">
      <AdminHeader title="Corrections" intro="Fixes editors made to what the AI read from a meeting or document. When the AI rewrites that source and the fix no longer fits, it waits here." />
      {check.length === 0 ? <NextUp after="corrections" clear="No correction needs checking." /> : (
        <section>
          <h2 className="text-lg font-semibold">To check again</h2>
          <p className="mt-0.5 max-w-3xl text-sm text-stone-600">Open the source and see what the AI says now. If it is still wrong, correct it there. Either way, come back and drop the old fix to clear it.</p>
          <ol className="mt-3 space-y-3">
            {check.map((c, i) => (
              <li key={c.id} className="grid gap-4 rounded-lg border border-stone-200 bg-white p-4 text-sm lg:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0 space-y-2">
                  <p className="font-medium">{c.source}</p>
                  <Fix c={c} />
                  <p><StatusPill kind="attention">{c.review_note ?? "The AI rewrote the source."}</StatusPill></p>
                  <Made c={c} />
                </div>
                <div className="flex flex-wrap items-start gap-2 lg:flex-col lg:items-stretch">
                  <Link href={where(c)} className={i === 0 ? BTN_MAIN : BTN}>Open the source<Icon name="ArrowRight" size={15} /></Link>
                  <UndoCorrection id={c.id} label="Drop this fix" />
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      {live.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">In effect</h2>
          <FilterList noun="corrections" placeholder="Search corrections" items={live.map((c) => ({
            key: String(c.id), tags: [], text: `${c.source} ${c.wrong ?? ""} ${c.right_text ?? ""} ${c.reason} ${c.author}`,
            node: (
              <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-72 space-y-1"><Link href={where(c)} className="font-medium text-[var(--brand)] hover:underline">{c.source}</Link><Fix c={c} /><Made c={c} /></div>
                <UndoCorrection id={c.id} />
              </div>
            ),
          }))} />
        </section>
      )}
    </div>
  );
}

function Fix({ c }: { c: CorrectionRow }) {
  if (c.action === "remove") return <p>Removed the item{c.wrong ? <>: <q>{c.wrong}</q></> : null}</p>;
  return <p><span className="text-stone-500">Was</span> <q>{c.wrong}</q> <span className="text-stone-500">should be</span> <q className="font-medium">{c.right_text}</q></p>;
}

const Made = ({ c }: { c: CorrectionRow }) => <p className="text-xs text-stone-500">{c.reason}. {c.author}, {fmtDay(c.created_at)}</p>;
