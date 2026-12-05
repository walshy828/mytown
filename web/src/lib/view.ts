import "server-only";
import { cookies } from "next/headers";

export type View = "basics" | "deep";

/** The reader's chosen level of detail (request-time; render inside <Suspense>). */
export async function getView(): Promise<View> {
  return (await cookies()).get("view")?.value === "deep" ? "deep" : "basics";
}

export type Dollars = "nominal" | "real";

/** Whether dollar charts are shown as reported ("nominal") or adjusted for inflation ("real"). */
export async function getDollars(): Promise<Dollars> {
  return (await cookies()).get("dollars")?.value === "real" ? "real" : "nominal";
}
