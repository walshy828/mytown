import Link from "next/link";
import { Icon } from "@/components/visual";
import { getYourTasks } from "@/lib/admin-attention";
import type { AdminPageId } from "@/lib/admin-nav";
import { BTN, BTN_MAIN } from "./admin-header";

/** The end of a review queue: says it's clear and leads to the next one that isn't. */
export async function NextUp({ after, clear, done }: { after: AdminPageId; clear: string; done?: string | null }) {
  const next = (await getYourTasks()).find((t) => t.flow && t.page !== after);
  return (
    <section aria-label="What's next" className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-stone-200 bg-white p-5">
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-semibold"><Icon name="Check" size={18} className="text-[var(--status-done)]" />{clear}</p>
        <p className="mt-1 text-sm text-stone-600">
          {done && <span role="status">{done} </span>}
          {next ? <>Next: {next.title}.</> : "No other reviews are waiting."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/admin" className={next ? BTN : BTN_MAIN}>Back to Overview</Link>
        {next && <Link href={next.href} className={BTN_MAIN}>{next.cta}<Icon name="ArrowRight" size={15} /></Link>}
      </div>
    </section>
  );
}
