"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/lib/auth";

export type LoginState = { message: string } | null;

/** Only same-site paths: never redirect to another host after sign-in. */
function safeNext(v: unknown): string {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") ? s : "/admin";
}

export async function login(_prev: LoginState, f: FormData): Promise<LoginState> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
  const r = await signIn(String(f.get("email") ?? ""), String(f.get("password") ?? ""), ip);
  if (!r.ok) return { message: r.message };
  redirect(safeNext(f.get("next")));
}

export async function logout() {
  await signOut();
  redirect("/");
}
