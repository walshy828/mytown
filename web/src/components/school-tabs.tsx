import { TabRow } from "./tab-row";

/** The Schools family's tabs: the district, then each school in the order a child goes through them. */
export function SchoolTabs({ schools, at }: { schools: { id: string; short: string; grades: string }[]; /** The school's id, null on /schools, "" on a page that belongs to no one school. */ at: string | null }) {
  return <TabRow label="Schools" at={at ?? "all"} tabs={[
    { key: "all", href: "/schools", label: "All schools", icon: "GraduationCap" },
    ...schools.map((s) => ({ key: s.id, href: `/schools/${s.id}`, label: s.short, note: s.grades })),
  ]} />;
}
