import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Icon } from "@/components/visual";
import { ScrollTo } from "@/components/scroll-to";
import { getDocumentRead } from "@/lib/data";
import { countHits, Hl, parseN } from "@/lib/highlight";
import { safeFrom } from "@/lib/source";

export const metadata = { title: "Document page" };

export default function DocumentPage({ params, searchParams }: PageProps<"/documents/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Loading…</p>}>
      <Reader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Reader({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const sp = await searchParams;
  const doc = await getDocumentRead(id);
  if (!doc || !doc.pages.length) notFound();
  const n = parseN(sp.n);
  const from = safeFrom(sp.from);
  const want = Number(Array.isArray(sp.page) ? sp.page[0] : sp.page);
  const idx = Math.max(0, doc.pages.findIndex((p) => p.n === want));
  const page = doc.pages[idx];
  const hits = countHits(page.text, n);
  const keep = (p: number) => {
    const u = new URLSearchParams({ page: String(p) });
    if (n != null) u.set("n", String(n));
    if (from) u.set("from", from.href.split("#")[0]);
    return `/documents/${id}?${u}#hl`;
  };
  const pdf = /\.pdf(\?|$)/i.test(doc.url) ? `${doc.url}#page=${page.n}` : doc.url;
  const nav = "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100";

  return (
    <article className="space-y-5">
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

      <div className="flex flex-wrap items-center gap-2">
        {idx > 0 && <Link href={keep(doc.pages[idx - 1].n)} className={nav}>← Page {doc.pages[idx - 1].n}</Link>}
        {idx < doc.pages.length - 1 && <Link href={keep(doc.pages[idx + 1].n)} className={nav}>Page {doc.pages[idx + 1].n} →</Link>}
        <a href={pdf} target="_blank" rel="noreferrer" className={`${nav} inline-flex items-center gap-1.5`}>
          <Icon name="Files" size={15} />Original{doc.url.match(/\.pdf(\?|$)/i) ? `, page ${page.n}` : ""}
        </a>
      </div>

      {hits > 0 && <ScrollTo id="hl" />}
      {n != null && (
        <p className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${hits ? "border-amber-300 bg-amber-50 text-stone-800" : "border-stone-300 bg-stone-50 text-stone-700"}`}>
          <Icon name="SearchCheck" size={15} />
          {hits ? `The figure you came to check is marked below${hits > 1 ? ` (${hits} places)` : ""}.`
            : "The figure is not on this page's text. Scanned pages can be misread, so check the original page."}
        </p>
      )}

      {page.ocr && (
        <p className="text-xs text-stone-500">This page was a scan. Its text was read by OCR, so names and numbers may contain errors.</p>
      )}
      <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-stone-200 bg-white p-4 font-mono text-[13px] leading-relaxed text-stone-800">
        <Hl text={page.text} n={n} first="hl" />
      </pre>
    </article>
  );
}
