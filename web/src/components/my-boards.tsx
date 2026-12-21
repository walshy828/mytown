"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Check, Pin } from "lucide-react";

/**
 * "My boards": the boards a reader serves on or follows, kept in a cookie (no account), so /boards can open with
 * what other boards said about them. A Follow toggle per board; the page re-renders on the server after each change.
 */
const COOKIE = "myboards";

function save(next: string[]) {
  const v = next.join(",");
  document.cookie = v ? `${COOKIE}=${encodeURIComponent(v)}; path=/; max-age=31536000; samesite=lax`
    : `${COOKIE}=; path=/; max-age=0; samesite=lax`;
}

export function FollowBoard({ slug, picked, small = false }: { slug: string; picked: string[]; small?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const on = picked.includes(slug);
  const toggle = () => {
    save(on ? picked.filter((s) => s !== slug) : [...picked, slug]);
    start(() => router.refresh());
  };
  return (
    <button type="button" onClick={toggle} aria-pressed={on} disabled={pending}
      title={on ? "Stop following this board" : "Add to My boards on the Boards page"}
      className={`inline-flex items-center gap-1.5 rounded-full ring-1 transition-colors ${small ? "px-2.5 py-0.5 text-xs" : "px-3 py-1 text-sm"} ${pending ? "opacity-60" : ""} ${on
        ? "bg-[var(--brand)] font-medium text-white ring-[var(--brand)]"
        : "bg-white text-stone-700 ring-stone-300 hover:bg-stone-50"}`}>
      {on ? <Check size={small ? 12 : 14} aria-hidden /> : <Pin size={small ? 12 : 14} aria-hidden />}{on ? "In My boards" : "Add to My boards"}
    </button>
  );
}
