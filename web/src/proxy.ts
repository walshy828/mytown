import { type NextRequest, NextResponse } from "next/server";
import { editorOf } from "@/lib/auth";
import { SESSION_COOKIE } from "@/lib/session";

/**
 * Admin pages need a signed-in editor, confirmed in the database (not disabled, password unchanged). It is checked here
 * because a browser can ask for one page's data without its layout, which skips the layout's own check. Server actions
 * can be called from any page, so each one checks again (lib/auth.ts).
 */
export async function proxy(req: NextRequest) {
  if (await editorOf(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  const login = new URL("/login", req.nextUrl);
  login.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
