import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { Icon } from "@/components/visual";
import { getReview } from "@/lib/transcripts-admin";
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
  return (
    <div className="space-y-4">
      {back}
      <SpeakerReview review={r.data} />
    </div>
  );
}
