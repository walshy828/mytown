import "server-only";
import { cookies } from "next/headers";

export type View = "basics" | "deep";

/** The reader's chosen level of detail (request-time; render inside <Suspense>). */
export async function getView(): Promise<View> {
  return (await cookies()).get("view")?.value === "deep" ? "deep" : "basics";
}
