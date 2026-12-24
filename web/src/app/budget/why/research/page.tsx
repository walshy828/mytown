import Link from "next/link";
import { FamilyHead } from "@/components/family-tabs";
import { PageHeader } from "@/components/ui";
import { readResearch } from "@/lib/tax-why";
import { Markdown, slug } from "./markdown";

export const metadata = { title: "Why taxes rose: full research" };

export default function ResearchPage() {
  // the file's own title is the page header
  const source = readResearch().replace(/^# .*\n/, "");
  const sections = [...source.matchAll(/^##? (.+)$/gm)].map((m) => m[1]);
  return (
    <div>
      <FamilyHead family="money" at="/budget/why" className="pb-4" />
      <div className="max-w-4xl">
      <PageHeader title="Why taxes rose: the full research"
        intro={<Link href="/budget/why" className="text-[var(--brand)] hover:underline">← Back to the summary</Link>} />
      <details className="mb-4 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm" open>
        <summary className="cursor-pointer font-semibold text-stone-900">Contents</summary>
        <ul className="mt-2 gap-6 sm:columns-2">
          {sections.map((s) => <li key={s}><a href={`#${slug(s)}`} className="text-[var(--brand)] hover:underline">{s}</a></li>)}
        </ul>
      </details>
      <Markdown source={source} />
      </div>
    </div>
  );
}
