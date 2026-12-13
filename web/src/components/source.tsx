/**
 * Where something on the page comes from: one look and one behaviour everywhere (docs/ui-review-2026-12.md §1b).
 * Icon by kind (meeting summary, document page, the town's original file) + a short label. Every link goes through
 * `citeHref`, so it opens the site's reader with the figure or quote marked, and falls back to the original only
 * when we don't hold the text. Server component; no client JavaScript.
 */
import Link from "next/link";
import { Icon } from "@/components/visual";
import { citeHref, citeKind, type CiteMark, type CiteTo } from "@/lib/source";
import type { IconName } from "@/lib/visual";

const KIND: Record<ReturnType<typeof citeKind>, { icon: IconName; word: string; title: string }> = {
  meeting: { icon: "ListChecks", word: "Meeting", title: "Opens the meeting summary at this item" },
  document: { icon: "FileText", word: "Document", title: "Opens the page in the site's reader" },
  web: { icon: "FileText", word: "Document", title: "Opens the page in the site's reader, or the town's original file" },
};

type Props = CiteMark & {
  to: CiteTo;
  /** What the source is: "Select Board, Nov 4: FY28 budget …", "Annual Town Report 2024". */
  label?: React.ReactNode;
  /** Overrides the lead word ("Meeting summary", "Packet page 14"). The page number is added for documents. */
  kind?: string;
  /** chip: a small pill, inline after a sentence or in a row. line: a full-width row under a card. bare: just a link. */
  variant?: "chip" | "line" | "bare";
  icon?: IconName;
  className?: string;
};

export function Source({ to, label, kind, variant = "line", icon, className = "", ...mark }: Props) {
  const k = KIND[citeKind(to)];
  const page = "page" in to && to.page ? to.page : null;
  const lead = kind ?? (page ? `Page ${page}` : k.word);
  const href = citeHref(to, mark);
  const title = mark.n != null || mark.q ? `${k.title}, with the figure marked` : k.title;
  const glyph = <Icon name={icon ?? k.icon} size={13} className="mt-px shrink-0" />;
  if (variant === "chip") {
    return (
      <Link href={href} title={title}
        className={`inline-flex max-w-full items-start gap-1 rounded-lg border border-stone-200 bg-white px-2 py-0.5 align-baseline text-xs leading-snug text-stone-600 hover:border-[var(--brand)] hover:text-[var(--brand)] ${className}`}>
        {glyph}<span><span className="font-medium">{lead}</span>{label ? <> · {label}</> : null}</span>
      </Link>
    );
  }
  if (variant === "bare") return <Link href={href} title={title} className={`text-[var(--brand)] hover:underline ${className}`}>{label}</Link>;
  return (
    <Link href={href} title={title} className={`inline-flex items-start gap-1.5 text-xs text-[var(--brand)] hover:underline ${className}`}>
      {glyph}<span><span className="font-medium">{lead}{label ? ":" : ""}</span>{label ? <> {label}</> : null}</span>
    </Link>
  );
}

/** A stack of sources under a card, with the hairline the key-number cards use. */
export function SourceList({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`mt-2 flex flex-col items-start gap-1 border-t border-stone-100 pt-2 ${className}`}>{children}</div>;
}

/** A cited document on the Money page: `title` and `page` as the page already carries them (see `srcUrl`). */
export type MoneySrc = { title: string; url: string; page: number; document_id?: number | null };

/**
 * The footnote under a chart or table: the sources as chips (they open the site's reader at that page), then what to
 * know about them in plain words. Replaces the grey "Source: ..." line.
 */
export function SourceFoot({ srcs, children, className = "" }: { srcs: MoneySrc[]; children?: React.ReactNode; className?: string }) {
  return (
    <div className={`mt-3 flex flex-wrap items-start gap-x-2 gap-y-1.5 text-xs leading-relaxed text-stone-600 ${className}`}>
      {srcs.map((s) => (
        <Source key={`${s.url}:${s.page}`} variant="chip" to={s.document_id ? { doc: s.document_id, page: s.page } : { url: s.url, page: s.page }} label={s.title} />
      ))}
      {children && <span className="min-w-0 flex-1 basis-60 pt-0.5">{children}</span>}
    </div>
  );
}

/** A source we name but can't open to a page (a state database, a whole set of budget books): same chip, not a link. */
export function SourceTag({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex max-w-full items-start gap-1 rounded-lg border border-stone-200 bg-white px-2 py-0.5 text-xs leading-snug text-stone-600 ${className}`}>
      <Icon name="FileText" size={13} className="mt-px shrink-0" /><span><span className="font-medium">Source</span> · {children}</span>
    </span>
  );
}
