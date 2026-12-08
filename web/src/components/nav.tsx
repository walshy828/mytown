"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { Help } from "@/components/help";

const LINKS = [
  { href: "/", label: "Overview" },
  { href: "/decisions", label: "Decisions" },
  { href: "/goals", label: "Goals" },
  { href: "/budget", label: "Budget & taxes" },
  { href: "/about", label: "About" },
  { href: "/topics", label: "Topics" },
  { href: "/meetings", label: "Meetings" },
  { href: "/documents", label: "Documents" },
  { href: "/involved", label: "Get involved" },
  { href: "/learn", label: "Learn" },
];

export function NavLinks() {
  return <NavLinksView path={usePathname()} />;
}

/** Also used as the Suspense fallback (no active highlight) while the pathname streams in. */
export function NavLinksView({ path }: { path: string | null }) {
  return (
    <div className="flex flex-wrap gap-x-1 gap-y-1 text-sm">
      {LINKS.map((l) => {
        const active = path !== null && (l.href === "/" ? path === "/" : path.startsWith(l.href));
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}
            className={`rounded px-2 py-1 ${active ? "bg-white/15 text-white" : "text-white/80 hover:text-white"}`}>
            {l.label}
          </Link>
        );
      })}
    </div>
  );
}

/** Basics / Deep dive. Stored in a cookie so the choice follows the reader across pages. */
export function ViewToggle({ view }: { view: "basics" | "deep" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (v: "basics" | "deep") => {
    document.cookie = `view=${v}; path=/; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  };
  return (
    <div role="group" aria-label="Level of detail" className={`inline-flex rounded-md border border-stone-300 bg-white p-0.5 text-sm ${pending ? "opacity-60" : ""}`}>
      {(["basics", "deep"] as const).map((v) => (
        <button key={v} type="button" onClick={() => set(v)} aria-pressed={view === v}
          className={`rounded px-3 py-1 ${view === v ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>
          {v === "basics" ? "Basics" : "Deep dive"}
        </button>
      ))}
    </div>
  );
}

/** As reported / adjusted for inflation. Also a cookie, so it follows the reader. */
export function DollarsToggle({ dollars }: { dollars: "nominal" | "real" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (v: "nominal" | "real") => {
    document.cookie = `dollars=${v}; path=/; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  };
  return (
    <div className="inline-flex items-center gap-1">
      <div role="group" aria-label="Dollar amounts" className={`inline-flex rounded-md border border-stone-300 bg-white p-0.5 text-sm ${pending ? "opacity-60" : ""}`}>
        {(["nominal", "real"] as const).map((v) => (
          <button key={v} type="button" onClick={() => set(v)} aria-pressed={dollars === v}
            className={`rounded px-3 py-1 ${dollars === v ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`}>
            {v === "nominal" ? "As reported" : "Inflation-adjusted"}
          </button>
        ))}
      </div>
      <Help align="right" label="What does inflation-adjusted mean?">
        <strong className="block text-stone-900">Inflation-adjusted dollars</strong>
        Prices rise over time, so a dollar in 2010 bought more than a dollar today. This option restates every past amount in today&apos;s dollars,
        so a line that still climbs is growing faster than prices; a flat or falling line is getting cheaper in real terms. The dashed gray line shows the amount as originally reported.
      </Help>
    </div>
  );
}
