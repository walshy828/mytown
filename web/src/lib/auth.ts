import "server-only";
import { scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { q, rawQuery } from "@/lib/db";
import { passwordFingerprint, readSession, SESSION_COOKIE, SESSION_DAYS, sessionSecret, signSession } from "@/lib/session";

export type Editor = { id: number; email: string; name: string; role: "admin" | "editor" };

type Row = Editor & { password_hash: string | null; disabled_at: string | null };

function scrypt(pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((res, rej) => scryptCb(pw, salt, len, { ...opts, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));
}

/** Checks a password against "scrypt$N$r$p$salt$hash" (written by `towndigest editors`, worker/towndigest/editors.py). */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64");
  try {
    const got = await scrypt(password, Buffer.from(salt, "base64"), want.length, { N: Number(n), r: Number(r), p: Number(p) });
    return got.length === want.length && timingSafeEqual(got, want);
  } catch {
    return false;
  }
}

/** The signed-in editor, confirmed in the database (not disabled, password unchanged since sign-in), or null. */
export async function getEditor(): Promise<Editor | null> {
  await connection();
  return editorOf((await cookies()).get(SESSION_COOKIE)?.value);
}

/** The editor behind a session cookie's value. Also used by src/proxy.ts, so it runs outside a page render. */
export async function editorOf(cookie: string | undefined): Promise<Editor | null> {
  const s = await readSession(cookie);
  if (!s) return null;
  const [e] = await rawQuery<Row>("SELECT id, email, name, role, password_hash, disabled_at FROM editors WHERE id=$1", [s.eid]);
  if (!e || e.disabled_at || !e.password_hash || (await passwordFingerprint(e.password_hash)) !== s.pv) return null;
  return { id: e.id, email: e.email, name: e.name, role: e.role };
}

/** For admin pages: the editor, or a redirect to the sign-in page. */
export async function requireEditor(next = "/admin"): Promise<Editor> {
  const e = await getEditor();
  if (!e) redirect(`/login?next=${encodeURIComponent(next)}`);
  return e;
}

export const SIGNED_OUT = "You're signed out. Sign in again (Admin → sign in) and retry.";

/** For server actions, which can be called from anywhere: the editor, or null (refuse the action). */
export async function actionEditor(): Promise<Editor | null> {
  return getEditor();
}

// Failed sign-ins per email and per address: 5 in 15 minutes, then wait. In memory (one web process).
const failures = new Map<string, number[]>();
const WINDOW = 15 * 60 * 1000, LIMIT = 5;

function tooMany(keys: string[]): boolean {
  const now = Date.now();
  return keys.some((k) => (failures.get(k) ?? []).filter((t) => now - t < WINDOW).length >= LIMIT);
}

function fail(keys: string[]) {
  const now = Date.now();
  if (failures.size > 5000) for (const [k, ts] of failures) if (now - ts[ts.length - 1] >= WINDOW) failures.delete(k);
  for (const k of keys) failures.set(k, [...(failures.get(k) ?? []).filter((t) => now - t < WINDOW), now]);
}

/** Checked when the email has no editor, so an unknown address takes as long to refuse as a wrong password. */
const NO_EDITOR = `scrypt$16384$8$1$${Buffer.alloc(16).toString("base64")}$${Buffer.alloc(64).toString("base64")}`;

export type SignInResult = { ok: true } | { ok: false; message: string };

export async function signIn(email: string, password: string, ip: string): Promise<SignInResult> {
  if (!sessionSecret()) return { ok: false, message: "Sign-in isn't set up: ADMIN_SESSION_SECRET is missing from the server's settings." };
  const addr = email.trim().toLowerCase();
  if (addr.length > 254 || password.length > 1024) return { ok: false, message: "That email and password don't match an editor." };
  const keys = [`e:${addr}`, `ip:${ip}`];
  if (tooMany(keys)) return { ok: false, message: "Too many tries. Wait 15 minutes and try again." };
  fail(keys);   // counted before the check, so a burst of tries sent at once can't all slip in under the limit
  const [e] = await q<Row>("SELECT id, email, name, role, password_hash, disabled_at FROM editors WHERE email=$1", [addr]);
  const matches = await verifyPassword(password, e?.password_hash ?? NO_EDITOR);
  if (!matches || !e?.password_hash || e.disabled_at) {
    return { ok: false, message: "That email and password don't match an editor." };
  }
  for (const k of keys) failures.delete(k);
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const value = await signSession({ eid: e.id, pv: await passwordFingerprint(e.password_hash), exp });
  (await cookies()).set(SESSION_COOKIE, value, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86400,
    // Secure (HTTPS-only) when the site's public address is https; the homelab LAN address is plain http.
    secure: (process.env.WEB_URL ?? "").startsWith("https://"),
  });
  await q("UPDATE editors SET last_login_at=now() WHERE id=$1", [e.id]);
  return { ok: true };
}

export async function signOut() {
  (await cookies()).delete(SESSION_COOKIE);
}
