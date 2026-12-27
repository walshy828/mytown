"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/lib/auth";

export type LoginState = { message: string } | null;

/** Only same-site paths: never redirect to another host after sign-in. */
function safeNext(v: unknown): string {
  // Parsed the way a browser will: it drops tabs and newlines and reads "\\" as "/", so "/<tab>/evil.com" is another host.
  const here = "http://here.invalid";
  try {
    const u = new URL(String(v ?? "") || "/admin", here);
    return u.origin === here && !u.pathname.startsWith("//") ? u.pathname + u.search + u.hash : "/admin";
  } catch {
    return "/admin";
  }
}

export async function login(_prev: LoginState, f: FormData): Promise<LoginState> {
  const h = await headers();
  // The last address is the one our own reverse proxy added; earlier ones are whatever the visitor sent.
  const ip = (h.get("x-forwarded-for") ?? "").split(",").at(-1)?.trim() || "local";
  const r = await signIn(String(f.get("email") ?? ""), String(f.get("password") ?? ""), ip);
  if (!r.ok) return { message: r.message };
  redirect(safeNext(f.get("next")));
}

export async function logout() {
  await signOut();
  redirect("/");
}
