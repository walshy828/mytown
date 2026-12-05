import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { listExplainers } from "@/lib/learn";

export const metadata = { title: "Learn" };

export default function LearnPage() {
  const items = listExplainers();
  return (
    <div>
      <PageHeader title="Learn" intro="Short, plain-English guides to how town government and town money work in Massachusetts." />
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((e) => (
          <li key={e.slug}>
            <Link href={`/learn/${e.slug}`} className="block h-full rounded-lg border border-stone-200 bg-white p-4 hover:border-stone-300">
              <p className="font-medium text-stone-900">{e.title}</p>
              <p className="mt-1 text-sm text-stone-600">{e.summary}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
