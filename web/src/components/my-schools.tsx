"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, GraduationCap, School } from "lucide-react";

/**
 * "My schools": the schools a family follows, kept in a cookie (no account) so /schools can open with their merged
 * Five. Toggle buttons, one per school; the page re-renders on the server after each change.
 */
export function MySchoolsPicker({ schools, picked }: { schools: { id: string; short: string; regional?: boolean }[]; picked: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mine, setMine] = useState<string[]>(picked);
  const save = (next: string[]) => {
    const v = next.join(",");
    document.cookie = v ? `myschools=${encodeURIComponent(v)}; path=/; max-age=31536000; samesite=lax`
      : "myschools=; path=/; max-age=0; samesite=lax";
    setMine(next);
    start(() => router.refresh());
  };
  const toggle = (id: string) => save(mine.includes(id) ? mine.filter((x) => x !== id) : schools.map((s) => s.id).filter((s) => s === id || mine.includes(s)));
  return (
    <div role="group" aria-label="My schools" className={`flex flex-wrap items-center gap-2 ${pending ? "opacity-60" : ""}`}>
      <span className="text-sm font-medium text-stone-700">My schools:</span>
      {schools.map((s) => {
        const on = mine.includes(s.id);
        return (
          <button key={s.id} type="button" onClick={() => toggle(s.id)} aria-pressed={on}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm ring-1 transition-colors ${on
              ? "bg-[var(--brand)] font-medium text-white ring-[var(--brand)]"
              : "bg-white text-stone-700 ring-stone-300 hover:bg-stone-50"}`}>
            {on ? <Check size={14} aria-hidden /> : s.regional ? <GraduationCap size={14} aria-hidden /> : <School size={14} aria-hidden />}{s.short}
          </button>
        );
      })}
      {mine.length > 0 && (
        <button type="button" onClick={() => save([])} className="text-xs text-stone-500 underline decoration-stone-300 hover:text-stone-700">Clear</button>
      )}
    </div>
  );
}
