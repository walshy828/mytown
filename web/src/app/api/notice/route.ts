import { cookies } from "next/headers";

/** Remember that this reader closed Home's disclaimer box, for 90 days (components/site-notice.tsx). */
export async function POST() {
  (await cookies()).set("noticed", "1", { path: "/", maxAge: 90 * 86_400, sameSite: "lax", httpOnly: true });
  return new Response(null, { status: 204 });
}
