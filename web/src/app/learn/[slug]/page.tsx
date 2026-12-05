import Link from "next/link";
import { notFound } from "next/navigation";
import { getExplainer, listExplainers, Markdown } from "@/lib/learn";

export function generateStaticParams() {
  return listExplainers().map((e) => ({ slug: e.slug }));
}

export async function generateMetadata({ params }: PageProps<"/learn/[slug]">) {
  const e = getExplainer((await params).slug);
  return { title: e?.title ?? "Learn" };
}

export default async function ExplainerPage({ params }: PageProps<"/learn/[slug]">) {
  const { slug } = await params;
  const e = getExplainer(slug);
  if (!e) notFound();
  const all = listExplainers();
  const i = all.findIndex((x) => x.slug === slug);
  const next = all[i + 1];
  return (
    <article className="mx-auto max-w-3xl">
      <Link href="/learn" className="text-sm text-stone-500 hover:underline">← Learn</Link>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">{e.title}</h1>
      <p className="mt-2 text-lg text-stone-600">{e.summary}</p>
      <div className="mt-8"><Markdown source={e.body} /></div>
      <p className="mt-10 border-t border-stone-200 pt-4 text-xs text-stone-500">
        General information, not legal advice. Rules and local practice change; check the Town Clerk or the state&apos;s Division of Local Services for specifics.
      </p>
      {next && (
        <Link href={`/learn/${next.slug}`} className="mt-6 block rounded-lg border border-stone-200 bg-white p-4 hover:border-stone-300">
          <span className="text-xs text-stone-500">Next</span>
          <span className="block font-medium">{next.title} →</span>
        </Link>
      )}
    </article>
  );
}
