import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { Icon } from "@/components/visual";
import { listExplainers } from "@/lib/learn";
import type { IconName } from "@/lib/visual";

/** One icon per guide (docs/visual-language.md); a new guide gets the book. */
const GUIDE_ICON: Record<string, IconName> = {
  "how-government-works": "Landmark", "budget-cycle": "CalendarDays", "prop-2-5": "Scale", "town-meeting": "Vote",
  "money-terms": "BookOpen", "land-and-housing": "House", "get-involved": "Users",
};

export const metadata = { title: "Learn" };

export default function LearnPage() {
  const items = listExplainers();
  return (
    <div>
      <PageHeader title="Learn" intro="Short, plain-English guides to how town government and town money work in Massachusetts." />
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((e) => (
          <li key={e.slug}>
            <Link href={`/learn/${e.slug}`} className="flex h-full gap-3 rounded-lg border border-stone-200 bg-white p-4 hover:border-stone-300">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--brand)]/10">
                <Icon name={GUIDE_ICON[e.slug] ?? "BookOpen"} size={18} className="text-[var(--brand)]" />
              </span>
              <span>
                <span className="block font-medium text-stone-900">{e.title}</span>
                <span className="mt-1 block text-sm text-stone-600">{e.summary}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
