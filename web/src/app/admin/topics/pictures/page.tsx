import Link from "next/link";
import { Suspense } from "react";
import { FilterList } from "@/components/filter-list";
import { StatusPill } from "@/components/visual";
import { getAllPictures, type TopicPicture } from "@/lib/pictures";
import { getTopicScores } from "@/lib/priority";
import { fmtDay } from "@/lib/sources";
import { AdminHeader } from "../../admin-header";
import { NextUp } from "../../next-up";
import { AddPicture, DecideForm } from "./forms";

export const metadata = { title: "Topic pictures" };

export default function PicturesPage({ searchParams }: PageProps<"/admin/topics/pictures">) {
  return <Suspense fallback={<p className="text-sm text-stone-500">Loading…</p>}><Pictures searchParams={searchParams} /></Suspense>;
}

async function Pictures({ searchParams }: { searchParams: PageProps<"/admin/topics/pictures">["searchParams"] }) {
  const [all, topics, sp] = await Promise.all([getAllPictures(), getTopicScores(), searchParams]);
  const topicId = typeof sp.topic === "string" ? sp.topic : undefined;
  const waiting = all.filter((p) => p.status === "proposed"), decided = all.filter((p) => p.status !== "proposed");
  return (
    <div className="space-y-8">
      <AdminHeader title="Topic pictures" intro="Renderings, photos and plans that show what a topic is about. Found ones wait here; nothing is public until you approve it." />
      {waiting.length === 0 ? <NextUp after="pictures" clear="No picture is waiting." /> : (
        <section>
          <h2 className="text-lg font-semibold">Waiting for you ({waiting.length})</h2>
          <p className="mt-0.5 max-w-3xl text-sm text-stone-600">Check that the caption says only what the picture shows, and that a drawing is called a drawing. Change any words before you approve.</p>
          <ol className="mt-3 space-y-4">
            {waiting.map((p) => (
              <li key={p.id} className="grid gap-5 rounded-lg border border-stone-200 bg-white p-4 lg:grid-cols-2">
                <div><Preview p={p} /><From p={p} /></div>
                <DecideForm id={p.id} v={p} />
              </li>
            ))}
          </ol>
        </section>
      )}
      <details id="add" open={!!topicId} className="rounded-lg border border-stone-200 bg-white p-4">
        <summary className="cursor-pointer font-semibold">Add a picture yourself</summary>
        <div className="mt-4 max-w-4xl">
          <AddPicture topicId={topicId} topics={topics.map((t) => ({ id: t.topic_id, title: t.title })).sort((a, b) => a.title.localeCompare(b.title))} />
        </div>
      </details>
      {decided.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">On the site, and declined</h2>
          <FilterList noun="pictures" placeholder="Search pictures" items={decided.map((p) => ({
            key: String(p.id), tags: [], text: `${p.topic_title} ${p.caption} ${p.credit} ${p.status}`,
            node: (
              <details className="px-4 py-3 text-sm">
                <summary className="flex cursor-pointer items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element -- stored picture */}
                  <img src={`/api/upload/${p.upload_id}`} alt="" loading="lazy" className="h-12 w-20 shrink-0 rounded object-cover" />
                  <span className="min-w-0 flex-1"><span className="block font-medium">{p.topic_title}</span><span className="block truncate text-stone-600">{p.caption}</span></span>
                  <StatusPill kind={p.status === "approved" ? "done" : "quiet"}>{p.status === "declined" ? "Declined" : p.is_lead ? "Main picture" : "On the site"}</StatusPill>
                </summary>
                <div className="mt-4 grid gap-5 lg:grid-cols-2"><div><Preview p={p} /><From p={p} /></div><DecideForm key={`${p.status}${p.is_lead}${p.on}`} id={p.id} v={p} live={p.status === "approved"} /></div>
              </details>
            ),
          }))} />
        </section>
      )}
    </div>
  );
}

// eslint-disable-next-line @next/next/no-img-element -- stored picture
const Preview = ({ p }: { p: TopicPicture }) => <a href={`/api/upload/${p.upload_id}`} target="_blank" title="Open full size"><img src={`/api/upload/${p.upload_id}`} alt={p.alt} width={p.width} height={p.height} className="h-auto w-full rounded border border-stone-200" /></a>;

const From = ({ p }: { p: TopicPicture }) => (
  <p className="mt-2 text-sm text-stone-600">
    For <Link href={`/topics/${encodeURIComponent(p.topic_id)}`} className="font-medium text-[var(--brand)] hover:underline">{p.topic_title}</Link>
    {p.document_id && p.page ? <>, from <Link href={`/documents/${p.document_id}?page=${p.page}`} className="text-[var(--brand)] hover:underline">{p.doc_title ?? `document ${p.document_id}`}, page {p.page}</Link></> : ", uploaded"}
    <span className="block text-xs text-stone-500">{p.status === "proposed" ? `Found by ${p.proposed_by}` : `Decided by ${p.reviewed_by}`}, {fmtDay(p.on)}. {p.width} × {p.height}</span>
    {p.rights && <span className="mt-1 block text-xs text-stone-700">This document says &quot;all rights reserved&quot;. The town posted it as a public record, but the drawing still belongs to its maker: approve it only if you are comfortable showing it here with credit.</span>}
  </p>
);
