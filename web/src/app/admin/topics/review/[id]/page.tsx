import { redirect } from "next/navigation";

/** The review now opens as a modal on the Topics page; old links land there. */
export default async function ReviewItemPage({ params, searchParams }: PageProps<"/admin/topics/review/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const u = new URLSearchParams({ review: id });
  for (const k of ["sort", "q"]) if (typeof sp[k] === "string") u.set(k, sp[k]);
  redirect(`/admin/topics?${u}`);
}
