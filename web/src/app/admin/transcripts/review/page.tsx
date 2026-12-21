import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { Icon } from "@/components/visual";
import { getOutputs, getReview } from "@/lib/transcripts-admin";
import { SpeakerReview } from "./speaker-review";

export const metadata = { title: "Review speakers" };

export default function ReviewPage({ searchParams }: PageProps<"/admin/transcripts/review">) {
  return (
    <Suspense fallback={<Loading />}>
      <Review searchParams={searchParams} />
    </Suspense>
  );
}

async function Review({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const file = Array.isArray(sp.file) ? sp.file[0] : sp.file;
  const back = (
    <Link href="/admin/transcripts" className="inline-flex items-center gap-1.5 text-sm text-stone-600 hover:text-[var(--brand)]">
      <Icon name="ArrowUp" size={14} className="-rotate-90" />All transcripts
    </Link>
  );
  if (!file) return <div className="space-y-3">{back}<p className="text-sm text-stone-600">Pick a file from the list.</p></div>;
  const r = await getReview(file);
  if (!r.ok) return <div className="space-y-3">{back}<p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{r.error}</p></div>;
  // The next transcript waiting for review, in the order the list shows them (newest meeting first).
  const outs = await getOutputs();
  const queue = (outs.ok ? outs.data.outputs : []).filter((o) => !o.error && o.state !== "imported")
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const i = queue.findIndex((o) => o.file === file);
  const nx = (i >= 0 ? queue[i + 1] : queue[0]) ?? null;
  const next = nx && nx.file !== file ? { file: nx.file, label: `${nx.board} · ${nx.date}` } : null;
  return (
    <div className="space-y-4">
      {back}
      <SpeakerReview key={file} review={r.data} next={next} left={queue.filter((o) => o.file !== file).length} />
    </div>
  );
}
