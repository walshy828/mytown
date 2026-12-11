import { type NextRequest, NextResponse } from "next/server";
import { readSession, SESSION_COOKIE } from "@/lib/session";

/**
 * Admin pages need a signed-in editor. This is the quick check (signature and expiry, no database); the admin
 * layout and every admin server action confirm the editor in the database (lib/auth.ts).
 */
export async function proxy(req: NextRequest) {
  if (await readSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  const login = new URL("/login", req.nextUrl);
  login.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
