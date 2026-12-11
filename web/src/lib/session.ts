/**
 * The signed admin session cookie (docs/admin-curation-design.md §6). Web Crypto only, so the route guard
 * (src/proxy.ts) can check it without the database. That check is optimistic; pages and server actions confirm the
 * editor in the database with getEditor() (lib/auth.ts).
 *
 * Cookie value: base64url(JSON {eid, pv, exp}) + "." + base64url(HMAC-SHA256). `pv` is a fingerprint of the editor's
 * password hash, so changing a password ends that person's sessions. Secret: ADMIN_SESSION_SECRET (32+ characters);
 * without it nobody can sign in.
 */
export const SESSION_COOKIE = "td_admin";
export const SESSION_DAYS = 14;

export type Session = { eid: number; pv: string; exp: number };

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function sessionSecret(): string | null {
  const s = process.env.ADMIN_SESSION_SECRET ?? "";
  return s.length >= 32 ? s : null;
}

async function key(secret: string) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signSession(s: Session): Promise<string> {
  const secret = sessionSecret();
  if (!secret) throw new Error("ADMIN_SESSION_SECRET is not set");
  const body = b64url(enc.encode(JSON.stringify(s)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await key(secret), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

/** The session in a cookie value, or null if it is missing, forged or expired. */
export async function readSession(value: string | undefined | null): Promise<Session | null> {
  const secret = sessionSecret();
  if (!secret || !value) return null;
  const [body, sig] = value.split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await key(secret), unb64url(sig) as BufferSource, enc.encode(body));
    if (!ok) return null;
    const s = JSON.parse(new TextDecoder().decode(unb64url(body))) as Session;
    return typeof s.eid === "number" && typeof s.exp === "number" && s.exp > Date.now() / 1000 ? s : null;
  } catch {
    return null;
  }
}

/** A short fingerprint of a password hash (not secret on its own: the hash is salted). */
export async function passwordFingerprint(hash: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(hash)));
  return b64url(d).slice(0, 12);
}
