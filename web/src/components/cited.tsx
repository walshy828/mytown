import Link from "next/link";
import { notesFor, runs, type SourceCtx } from "@/lib/sentence-cites";
import { isoInText } from "@/lib/dates";
import { Icon } from "./visual";

/**
 * Text with a numbered source mark after each sentence the writer traced to the record. A mark opens the meeting item
 * or document page (marked); `SourceNotes` under the block names every number, so the marks never carry the only copy.
 */
export function Cited({ text, field, index = null, ctx, plain = false }: { text: string; field: string; index?: number | null; ctx: SourceCtx; /** Simple view: the sentences with no marks. */ plain?: boolean }) {
  if (plain) return <>{isoInText(text)}</>;
  return (
    <>
      {runs(text, field, index, ctx).map((r, i) => (
        <span key={i}>
          {isoInText(r.text)}
          {r.marks.map((m) => (
            <Link key={m.n} href={m.href} aria-label={`Source ${m.n}: ${m.label}`} title={m.label}
              className="relative -top-[0.45em] ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-[var(--brand)]/10 px-1 align-baseline text-[10px] font-semibold not-italic leading-none text-[var(--brand-ink)] no-underline before:absolute before:-inset-2 before:content-[''] hover:bg-[var(--brand)] hover:text-white">
              {m.n}
            </Link>
          ))}
        </span>
      ))}
    </>
  );
}

/** "Sources: 1 Select Board, Nov 4, 2026 · 2 Annual report, page 96", for the fields shown in one block. */
export function SourceNotes({ ctx, fields, className = "" }: { ctx: SourceCtx; fields: string[]; className?: string }) {
  const notes = notesFor(ctx, fields);
  if (!notes.length) return null;
  return (
    <details className={`group text-xs text-stone-500 ${className}`}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 hover:text-[var(--brand)]">
        <Icon name="ListChecks" size={13} />Sources for this section ({notes.length})
        <Icon name="ChevronDown" size={12} className="transition group-open:rotate-180" />
      </summary>
      <ol className="mt-2 space-y-1">
        {notes.map((m) => (
          <li key={m.n} className="flex gap-2">
            <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded bg-[var(--brand)]/10 px-1 text-[10px] font-semibold text-[var(--brand-ink)]">{m.n}</span>
            <Link href={m.href} className="text-[var(--brand)] hover:underline">{m.label}</Link>
          </li>
        ))}
      </ol>
    </details>
  );
}
