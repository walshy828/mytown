import Link from "next/link";
import { Icon } from "./visual";

/**
 * The Schools pages as one family: the district, then each school in the order a child goes through them. The same row
 * sits at the top of every one of those pages; it scrolls sideways on a phone.
 */
export function SchoolTabs({ schools, at }: { schools: { id: string; short: string; grades: string; regional?: boolean }[]; /** The school's id, null on /schools, "" on a page that belongs to no one school. */ at: string | null }) {
  const tab = (href: string, on: boolean, body: React.ReactNode) => (
    <Link key={href} href={href} aria-current={on ? "page" : undefined}
      className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-sm transition-colors ${on
        ? "border-[var(--brand)] bg-[var(--brand)]/5 font-semibold text-[var(--brand)]" : "border-stone-200 bg-white text-stone-700 hover:border-stone-400"}`}>{body}</Link>
  );
  return (
    <nav aria-label="Schools" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
      {tab("/schools", at === null, <><Icon name="GraduationCap" size={15} className="text-[var(--brand)]" />All schools</>)}
      {schools.map((s) => tab(`/schools/${s.id}`, at === s.id, <>{s.short}<span className="text-xs font-normal text-stone-500">{s.grades}</span></>))}
    </nav>
  );
}
