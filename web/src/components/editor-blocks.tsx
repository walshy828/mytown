/**
 * How editor items look wherever they appear (topic pages, Schools, Money): docs/admin-curation-design.md.
 * Server components. Editor content is identity, not status: a plain mark with an icon and a word, no status color.
 */
import Link from "next/link";
import { Icon } from "@/components/visual";
import { Rich } from "@/components/rich";
import { fmtDate } from "@/components/ui";
import type { Cite, EditorItem } from "@/lib/curation";
import { docHref } from "@/lib/source";
import { EditorChart, type ChartData } from "@/components/editor-chart";

const short = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });

/** Marks what the site's editor wrote, so readers can tell it from the AI summaries (identity, not status: no color). */
export function EditorMark({ kind }: { kind: EditorItem["kind"] }) {
  const label = kind === "summary" ? "Editor summary" : kind === "note" ? "Editor's note" : kind === "slides" ? "Slides picked by the editor" : kind === "chart" ? "Chart made by the editor" : kind === "image" ? "Graphic made by the editor" : "Added by the editor";
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-stone-300 bg-stone-50 px-2 py-0.5 text-xs font-medium text-stone-700">
      <Icon name="NotebookPen" size={12} />{label}
    </span>
  );
}

/** Paragraphs split on blank lines; lines starting "- " become a list; glossary terms via Rich. */
export function EditorText({ text }: { text: string }) {
  return (
    <div className="mt-2 space-y-3 leading-relaxed text-stone-800">
      {text.split(/\n\s*\n/).map((block, i) => {
        const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
        return lines.length && lines.every((l) => l.startsWith("- "))
          ? <ul key={i} className="list-disc space-y-1 pl-5">{lines.map((l, j) => <li key={j}><Rich>{l.slice(2)}</Rich></li>)}</ul>
          : <p key={i}><Rich>{lines.join(" ")}</Rich></p>;
      })}
    </div>
  );
}

export type CiteTitles = { docs: Map<number, string>; meetings: Map<number, string> };

/** Links to the pages an editor item cites (the in-site reader; a key number opens with its figure marked). */
export function CiteLinks({ cites, titles, n, from }: { cites: Cite[]; titles: CiteTitles; n?: number; from?: string }) {
  if (!cites.length) return null;
  const link = "inline-flex items-start gap-1.5 text-[var(--brand)] hover:underline";
  return (
    <div className="mt-2 space-y-1 border-t border-stone-100 pt-2 text-xs">
      {cites.map((c, i) => "doc" in c ? (
        <Link key={i} href={n != null ? docHref(c.doc, c.page, n, from) : `/documents/${c.doc}?page=${c.page}`} className={link}>
          <Icon name="FileText" size={13} className="mt-px shrink-0" /><span><span className="font-medium">Page {c.page}:</span> {titles.docs.get(c.doc) ?? `Document ${c.doc}`}</span>
        </Link>
      ) : (
        <Link key={i} href={`/meetings/${c.meeting}`} className={link}>
          <Icon name="ListChecks" size={13} className="mt-px shrink-0" /><span><span className="font-medium">Meeting:</span> {titles.meetings.get(c.meeting) ?? `Meeting ${c.meeting}`}</span>
        </Link>
      ))}
    </div>
  );
}


/** Pages of a PDF the editor picked, as pictures; each opens that page in the site's reader. */
export function Slides({ item }: { item: EditorItem }) {
  const doc = item.data.doc!;
  return (
    <ul className="mt-3 grid gap-4 sm:grid-cols-2">
      {item.data.pages!.map((p) => (
        <li key={p.page}>
          <figure className="overflow-hidden rounded-xl border border-stone-200 bg-white">
            <Link href={`/documents/${doc}?page=${p.page}`} className="block bg-stone-100" title={`Open page ${p.page} in the reader`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- stored page pictures, served as-is */}
              <img src={`/api/page-image/${doc}/${p.page}`} alt={p.caption || `Page ${p.page}`} loading="lazy"
                width={p.width} height={p.height} className="h-auto w-full" />
            </Link>
            <figcaption className="px-3 py-2 text-sm text-stone-700">
              {p.caption && <span className="block">{p.caption}</span>}
              <span className="text-xs text-stone-500">Page {p.page}</span>
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}

/** A summary, note or slides block as a card. `children` holds edit controls, when editing. */
export function EditorCard({ item, titles, topicLink, children }: {
  item: EditorItem; titles: CiteTitles; topicLink?: boolean; children?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-5 md:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <EditorMark kind={item.kind} />
        {topicLink && item.topic_id && (
          <Link href={`/topics/${encodeURIComponent(item.topic_id)}`} className="text-xs text-[var(--brand)] hover:underline">
            From the topic: {item.topic_title} →
          </Link>
        )}
      </div>
      {item.kind !== "chart" && item.title && <h3 className="mt-2 font-display text-xl font-semibold text-stone-900">{item.title}</h3>}
      {item.body && <EditorText text={item.body} />}
      {item.kind === "image" && (
        <figure className="mt-3 overflow-hidden rounded-lg border border-stone-200 bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element -- an editor's upload, served as stored */}
          <img src={`/api/upload/${item.data.upload_id}`} alt={item.data.alt} loading="lazy" width={item.data.width} height={item.data.height}
            className="h-auto w-full" />
          <figcaption className="px-3 py-2 text-sm text-stone-700">
            {item.data.caption}
            <span className="mt-0.5 block text-xs text-stone-500">{item.data.credit}</span>
          </figcaption>
        </figure>
      )}
      {item.kind === "chart" && (
        <EditorChart title={item.title ?? ""} data={{ form: item.data.form!, unit: item.data.unit as ChartData["unit"], series: item.data.series ?? [], rows: item.data.rows ?? [] }} />
      )}
      {item.kind === "slides" ? (
        <>
          <Slides item={item} />
          <p className="mt-2 text-xs text-stone-500">From {titles.docs.get(item.data.doc!) ?? `document ${item.data.doc}`}</p>
        </>
      ) : <CiteLinks cites={item.citations} titles={titles} />}
      <p className="mt-2 text-xs text-stone-400">Updated {short(item.updated_at)}</p>
      {children}
    </div>
  );
}
