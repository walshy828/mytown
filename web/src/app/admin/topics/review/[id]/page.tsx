import { redirect } from "next/navigation";
import { Suspense } from "react";

/** The review now opens as a modal on the Topics page; old links land there. */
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
  const u = new URLSearchParams({ review: id });
  for (const k of ["sort", "q"]) if (typeof sp[k] === "string") u.set(k, sp[k]);
  redirect(`/admin/topics?${u}`);
}
