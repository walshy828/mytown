import Link from "next/link";
import { Icon } from "@/components/visual";
import type { CorrectionNote } from "@/lib/corrections";

/** "Corrected by the editor" lines under an item or a document page: what changed, why, and where it is printed. */
export function CorrectionNotes({ notes }: { notes?: CorrectionNote[] }) {
  if (!notes?.length) return null;
  return (
    <ul className="mt-2 space-y-1 border-t border-stone-100 pt-2 text-xs text-stone-600">
      {notes.map((c) => (
        <li key={c.id} className="flex flex-wrap items-baseline gap-x-1.5">
          <Icon name="PencilLine" size={12} className="relative top-0.5 shrink-0 text-stone-500" />
          <span><strong className="font-medium text-stone-800">Corrected by the editor:</strong>{" "}
            the AI wrote “{c.wrong}”; it should say “{c.right}”. {c.reason}</span>
          {c.cite && (
            <Link href={"doc" in c.cite ? `/documents/${c.cite.doc}?page=${c.cite.page}` : `/meetings/${c.cite.meeting}`}
              className="text-[var(--brand)] hover:underline">
              {"doc" in c.cite ? `Printed on page ${c.cite.page}` : "Where it is recorded"} →
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
