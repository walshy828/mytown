import { redirect } from "next/navigation";
import { Suspense } from "react";

/** The review opens over the review queue; old links land there. */
export default function ReviewItemPage({ params, searchParams }: PageProps<"/admin/topics/review/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-stone-400">Opening the review…</p>}>
      <Forward params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Forward({ params, searchParams }: {
  params: PageProps<"/admin/topics/review/[id]">["params"]; searchParams: PageProps<"/admin/topics/review/[id]">["searchParams"];
}): Promise<never> {
  const { id } = await params;
  const sp = await searchParams;
  const u = new URLSearchParams({ item: id });
  if (typeof sp.sort === "string") u.set("sort", sp.sort);
  if (typeof sp.q === "string") u.set("words", sp.q);
  redirect(`/admin/topics/review?${u}`);
}
