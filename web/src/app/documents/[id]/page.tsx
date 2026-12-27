import Link from "next/link";
import { dayOfStamp } from "@/lib/dates";
import { notFound } from "next/navigation";
import { dbId } from "@/lib/db";
import { Suspense } from "react";
import { Icon } from "@/components/visual";
import { ScrollTo } from "@/components/scroll-to";
import { getDocumentRead } from "@/lib/data";
import { countHits, Hl, HlQuote, parseN, parseQ, quoteHits } from "@/lib/highlight";
import { originalOf } from "@/lib/original";
import { safeFrom } from "@/lib/source";
import { PagePicture, SideWindow } from "@/components/original-link";
import { PostReader } from "./post";
import { getEditor } from "@/lib/auth";
import { getCardScope, getDocumentCorrections } from "@/lib/corrections";
import { CorrectionNotes } from "@/components/correction-notes";
import { CorrectSource, UndoCorrection } from "@/components/corrections";
import { StatusPill } from "@/components/visual";
import { hasPicture, pictureInfo } from "@/lib/page-pictures";
import { readable } from "@/lib/reader-text";

export const metadata = { title: "Document page" };

export default function DocumentPage({ params, searchParams }: PageProps<"/documents/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <Reader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Reader({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const id = dbId((await params).id);
  if (id == null) notFound();
  const sp = await searchParams;
  const doc = await getDocumentRead(id);
  if (!doc || !doc.pages.length) notFound();
  const n = parseN(sp.n);
  const from = safeFrom(sp.from);
  const want = Number(Array.isArray(sp.page) ? sp.page[0] : sp.page);
  const idx = Math.max(0, doc.pages.findIndex((p) => p.n === want));
  const page = doc.pages[idx];
  const quote = parseQ(sp.q);
  // School newsletters are summarized, not republished: only the quoted passage, student names hidden.
  if (doc.republish === false) return <PostReader doc={doc} quote={quote} from={from} />;
  const shown = page.text;
  const hits = quote ? quoteHits(shown, quote) : countHits(shown, n);
  const [editor, allCorrections, pics] = await Promise.all([getEditor(), getDocumentCorrections(id), pictureInfo(id)]);
  // The page itself beside its text (wide screens) or as a tab (phones). Phones open on the text when a figure or
  // quote is marked there, otherwise on the page.
  const pic = hasPicture(pics, page.n);
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const view = pic ? (one(sp.view) === "page" || one(sp.view) === "text" ? one(sp.view)! : n != null || quote ? "text" : "page") : "text";
  const printed = one(sp.layout) === "print";
  const editing = !!editor && sp.edit === "1";
  const here = allCorrections.filter((c) => c.page === page.n);
  const scope = editing ? await getCardScope(id, page.n) : [];
  const keep = (p: number, o: { view?: string; layout?: string } = {}) => {
    const u = new URLSearchParams({ page: String(p) });
    const v = o.view ?? one(sp.view), l = o.layout ?? one(sp.layout);
    if (v) u.set("view", v);
    if (l === "print") u.set("layout", l);
    if (n != null) u.set("n", String(n));
    if (quote) u.set("q", quote);
    if (from) u.set("from", from.href.split("#")[0]);
    return `/documents/${id}?${u}#hl`;
  };
  const original = originalOf(doc, page, quote);
  const lastPage = doc.pages[doc.pages.length - 1].n;
  const openLabel = original.lands === "words" ? "Go to this passage in the original" : original.lands === "page" && lastPage > 1 ? `Open the original at page ${page.n}` : "Open the original";
  const checking = quote != null || n != null;
  const nav = "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100";

  return (
    <article className="space-y-5 pb-16 md:pb-0">
      <div>
        {from
          ? <Link href={from.href} className="text-sm text-stone-500 hover:underline">← Back to {from.label}</Link>
          : <Link href="/documents" className="text-sm text-stone-500 hover:underline">← Documents</Link>}
        <h1 className="mt-2 flex items-start gap-2.5 text-xl font-semibold md:text-2xl">
          <Icon name="FileText" size={24} className="mt-1 shrink-0" />{doc.title ?? "Document"}
        </h1>
        <p className="text-sm text-stone-600">
          {doc.board && doc.meeting_id && <><Link href={`/meetings/${doc.meeting_id}`} className="hover:underline">{doc.board}, {doc.meeting_date}</Link> · </>}
          Page {page.n} of {doc.pages[doc.pages.length - 1].n}
        </p>
      </div>

      {hits > 0 && <ScrollTo id="hl" />}
      <section aria-label="Check the source" className={`rounded-xl border p-4 ${checking && hits ? "border-amber-300 bg-amber-50" : "border-stone-200 bg-white"}`}>
        {checking && (
          <div className="mb-3 flex items-start gap-2.5">
            <Icon name={hits ? "SearchCheck" : "CircleAlert"} size={18} className="mt-0.5 text-stone-700" />
            <div className="min-w-0 text-sm text-stone-800">
              <p className="font-medium text-stone-900">
                {hits ? (quote ? "The words you came to check are marked below" : `The figure you came to check is marked below${hits > 1 ? ` (${hits} places)` : ""}`)
                  : quote ? "The quoted words are not in this page's text" : "The figure is not in this page's text"}
              </p>
              {quote && hits > 0 && <p className="mt-1 line-clamp-2 text-stone-700">“{quote}”</p>}
              {!hits && <p className="mt-0.5">Scanned pages can be misread, so check the original.</p>}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {checking && hits > 0 && <a href="#hl" className={`${nav} inline-flex items-center gap-1.5`}><Icon name="ChevronDown" size={15} />Jump to the mark</a>}
          <a href={original.href} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--brand)] px-3 py-1.5 text-sm font-medium text-white hover:bg-[var(--brand-ink)]">
            <Icon name="ExternalLink" size={15} />{openLabel}
          </a>
          <SideWindow href={original.href} className={`${nav} hidden items-center gap-1.5 lg:inline-flex`} />
          {original.host && <span className="text-xs text-stone-500">{original.host}{original.lands === "start" && page.n > 1 ? `, opens at the start: go to page ${page.n}` : ""}</span>}
        </div>
      </section>

      {doc.pages.length > 1 && (
        <div className="hidden items-center gap-2 md:flex">
          {idx > 0 && <Link href={keep(doc.pages[idx - 1].n)} className={nav}>← Page {doc.pages[idx - 1].n}</Link>}
          {idx < doc.pages.length - 1 && <Link href={keep(doc.pages[idx + 1].n)} className={nav}>Page {doc.pages[idx + 1].n} →</Link>}
        </div>
      )}

      {here.some((c) => c.status === "live") && (
        <div className="rounded-md border border-stone-200 bg-white px-3 py-1">
          <p className="pt-1 text-xs text-stone-500">The AI&apos;s summary of this page (its document card) was corrected:</p>
          <CorrectionNotes notes={here.filter((c) => c.status === "live").map((c) => ({ id: c.id, action: c.action, wrong: c.wrong ?? "",
            right: c.right_text ?? "", reason: c.reason, cite: c.cite, page: c.page }))} />
        </div>
      )}

      {editor && (
        <div className="space-y-2 rounded-lg border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-sm text-stone-600">
          <div className="flex flex-wrap items-center gap-3">
            <Link href={`/documents/${id}?page=${page.n}${editing ? "" : "&edit=1"}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 font-medium text-stone-800 hover:bg-stone-50">
              <Icon name="PencilLine" size={14} />{editing ? "Done editing" : "Correct the AI's reading of this page"}
            </Link>
            <span>{editing ? "The page text is the town's record and isn't changed; you correct what the AI's card says about it."
              : `Only editors see this.${allCorrections.length ? ` ${allCorrections.length} correction${allCorrections.length === 1 ? "" : "s"} in this document.` : ""}`}</span>
          </div>
          {editing && (scope.length ? scope.map((p) => (
            <div key={p.part} className="rounded-md border border-stone-200 bg-white p-3 text-xs text-stone-700">
              <p className="font-medium text-stone-900">What the AI&apos;s card says about this page</p>
              <p className="mt-1"><strong>{p.headline}</strong> {p.summary}</p>
              {p.sections.map((x, i) => (
                <div key={i} className="mt-2">
                  <p className="font-medium">{x.name}</p>
                  <p>{x.summary}</p>
                  {(x.metrics ?? []).length > 0 && <p className="text-stone-500">{x.metrics!.map((m) => `${m.label}: ${m.value.toLocaleString("en-US")} ${m.unit}`).join(" · ")}</p>}
                  {(x.money ?? []).length > 0 && <p className="text-stone-500">{x.money!.map((m) => `${m.label ?? ""}: $${(m.amount_usd ?? 0).toLocaleString("en-US")}`).join(" · ")}</p>}
                </div>
              ))}
            </div>
          )) : <p className="text-xs">No AI card covers this page, so there is nothing to correct here.</p>)}
          {editing && scope.length > 0 && <CorrectSource target={{ document_id: id, page: page.n }} label="Correct the card for this page" />}
          {editing && here.length > 0 && (
            <ul className="space-y-1.5 text-xs">
              {here.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {c.status === "needs_review" ? <StatusPill kind="attention">Needs review</StatusPill> : <StatusPill kind="done">Applied</StatusPill>}
                  <span>“{c.wrong}” → “{c.right_text}”. {c.reason} ({c.author}, {dayOfStamp(c.created_at)}){c.review_note ? `. ${c.review_note}` : ""}</span>
                  <UndoCorrection id={c.id} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {page.ocr && (
        <p className="text-xs text-stone-500">This page was a scan. Its text was read by OCR, so names and numbers may contain errors.</p>
      )}
      {pic && (
        <div role="tablist" aria-label="How to show this page" className="flex w-fit rounded-lg border border-stone-300 bg-white p-0.5 text-sm lg:hidden">
          {(["page", "text"] as const).map((v) => (
            <Link key={v} role="tab" aria-selected={view === v} href={keep(page.n, { view: v })} scroll={false}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 ${view === v ? "bg-[var(--brand)] text-white" : "text-stone-700 hover:bg-stone-100"}`}>
              <Icon name={v === "page" ? "Image" : "FileText"} size={15} />{v === "page" ? "Page" : "Text"}
            </Link>
          ))}
        </div>
      )}

      <div className={pic ? "lg:grid lg:grid-cols-2 lg:items-start lg:gap-5" : ""}>
        {pic && (
          <figure className={`${view === "page" ? "block" : "hidden"} lg:sticky lg:top-4 lg:block`}>
            <PagePicture key={page.n} src={`/api/page-image/${id}/${page.n}`} alt={`Page ${page.n} of ${doc.title ?? "the document"}`}
              title={`${doc.title ?? "Document"}, page ${page.n}`} original={original.href} originalLabel={openLabel} />
            <figcaption className="mt-1.5 text-xs text-stone-500">
              The page as printed.{n != null || quote ? " The marked words are in the text." : ""}
            </figcaption>
          </figure>
        )}
        <div className={`${view === "text" ? "block" : "hidden"} lg:block`}>
            <div className="mb-1.5 flex items-center justify-between text-xs text-stone-500">
              <span>{page.ocr ? "Text read from the scan" : "Text of the page"}</span>
              <Link href={keep(page.n, { layout: printed ? "read" : "print", view: "text" })} scroll={false} className="text-[var(--brand)] hover:underline">
                {printed ? "Easier to read" : "Line breaks as printed"}
              </Link>
            </div>
            {printed ? (
              <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-stone-200 bg-white p-4 font-mono text-[13px] leading-relaxed text-stone-800">
                {quote ? <HlQuote text={shown} quote={quote} first="hl" /> : <Hl text={shown} n={n} first="hl" />}
              </pre>
            ) : (
              <div className="whitespace-pre-wrap break-words rounded-lg border border-stone-200 bg-white p-4 text-[15px] leading-7 text-stone-800 md:p-6">
                {quote ? <HlQuote text={readable(shown)} quote={quote} first="hl" /> : <Hl text={readable(shown)} n={n} first="hl" />}
              </div>
            )}
          </div>
      </div>

      {/* Phones: page controls stay under the thumb. */}
      {doc.pages.length > 1 && <nav aria-label="Pages" className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 px-3 py-2 backdrop-blur md:hidden">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2 text-sm">
          {idx > 0
            ? <Link href={keep(doc.pages[idx - 1].n)} className="rounded-md border border-stone-300 px-3 py-2" aria-label={`Page ${doc.pages[idx - 1].n}`}>← {doc.pages[idx - 1].n}</Link>
            : <span className="w-14" />}
          <form action={`/documents/${id}`} className="flex items-center gap-1.5 text-stone-600">
            {n != null && <input type="hidden" name="n" value={n} />}
            {quote && <input type="hidden" name="q" value={quote} />}
            {from && <input type="hidden" name="from" value={from.href.split("#")[0]} />}
            {one(sp.view) && <input type="hidden" name="view" value={one(sp.view)} />}
            <label htmlFor="pg">Page</label>
            <input id="pg" name="page" type="number" inputMode="numeric" min={doc.pages[0].n} max={doc.pages[doc.pages.length - 1].n}
              defaultValue={page.n} className="w-14 rounded-md border border-stone-300 px-2 py-1.5 text-center" />
            <span>of {doc.pages[doc.pages.length - 1].n}</span>
          </form>
          {idx < doc.pages.length - 1
            ? <Link href={keep(doc.pages[idx + 1].n)} className="rounded-md border border-stone-300 px-3 py-2" aria-label={`Page ${doc.pages[idx + 1].n}`}>{doc.pages[idx + 1].n} →</Link>
            : <span className="w-14" />}
        </div>
      </nav>}
    </article>
  );
}
