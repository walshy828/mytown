import "server-only";
import { getView } from "@/lib/view";
import { Icon } from "@/components/visual";

/** Children only in Research view. For server-component spots with no `research` prop at hand (docs/visual-language.md §9). */
export async function ResearchOnly({ children }: { children: React.ReactNode }) {
  return (await getView()) === "research" ? <>{children}</> : null;
}

/** Simple view only: one quiet line at the end of a page saying where the detail went. Nothing in Research. */
export function SimpleFoot({ research }: { research: boolean }) {
  if (research) return null;
  return (
    <p className="mt-8 flex items-start gap-1.5 text-xs text-stone-500">
      <Icon name="ListChecks" size={13} className="mt-px shrink-0" />
      <span>Sources, timestamps and every detail are in Research view (top right).</span>
    </p>
  );
}
