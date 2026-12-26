/** What opens under Boards, Departments and Schools in the top bar: made on the server, so they can show who just met. */
import { Suspense } from "react";
import { shortBoardName } from "@/lib/board-order";
import { getBoardDates, getBoardDefs, getKeyBoards } from "@/lib/boards";
import { DEPARTMENTS, DEPT_GROUPS, type DeptGroup } from "@/lib/org";
import { getSchoolsPlan, proposalHref } from "@/lib/schools";
import { FAMILIES } from "@/lib/site-pages";
import { PanelColumn, PanelLink } from "./panel-parts";
import { fmtDate } from "./ui";

const FamilyPages = ({ id }: { id: "boards" | "departments" }) => FAMILIES[id].pages.map((p) => (
  <PanelLink key={p.href} href={p.href} icon={p.icon} label={p.tab ?? p.label} note={p.note} />
));

export function BoardsPanel() {
  return (
    <>
      <PanelColumn heading="Key boards">
        {getKeyBoards().map((b) => <PanelLink key={b.slug} href={`/boards/${b.slug}`} slug={b.slug} label={shortBoardName(b.name)} />)}
      </PanelColumn>
      <PanelColumn heading="Just met">
        <Suspense fallback={<p className="px-4 py-1.5 text-sm text-stone-500">Loading…</p>}><JustMet /></Suspense>
      </PanelColumn>
      <PanelColumn heading="All of it"><FamilyPages id="boards" /></PanelColumn>
    </>
  );
}

/** The latest five to meet that aren't in the column beside it. The menu is on every page, so a database error leaves it empty, not broken. */
async function JustMet() {
  const dates = await getBoardDates().catch(() => null);
  const rows = getBoardDefs().filter((b) => !b.key).flatMap((b) => { const last = dates?.get(b.slug)?.last; return last ? [{ b, last }] : []; })
    .sort((x, y) => y.last.localeCompare(x.last) || x.b.name.localeCompare(y.b.name)).slice(0, 5);
  if (!rows.length) return <p className="px-4 py-1.5 text-sm text-stone-500">No meetings on record.</p>;
  return rows.map(({ b, last }) => (
    <PanelLink key={b.slug} href={`/boards/${b.slug}`} slug={b.slug} label={shortBoardName(b.name)} aside={fmtDate(last, { month: "short", day: "numeric" })} />
  ));
}

const DeptLinks = ({ group }: { group: DeptGroup }) => (
  <PanelColumn heading={DEPT_GROUPS.find((g) => g.id === group)!.title}>
    {DEPARTMENTS.filter((d) => d.group === group).map((d) => <PanelLink key={d.id} href={`/departments/${d.id}`} slug={d.id} label={d.name} />)}
  </PanelColumn>
);

export function DepartmentsPanel() {
  return (
    <>
      <div><DeptLinks group="safety" /><DeptLinks group="works" /></div>
      <div><DeptLinks group="people" /></div>
      <div><DeptLinks group="offices" /><PanelColumn heading="All of it"><FamilyPages id="departments" /></PanelColumn></div>
    </>
  );
}

export function SchoolsPanel() {
  const plan = getSchoolsPlan(), ny = plan?.next_year;
  const committees = getBoardDefs().filter((b) => ["school-committee", "regional-school-committee", "combined-school-committees", "esbc"].includes(b.slug))
    .sort((a, b) => (a.key ?? 99) - (b.key ?? 99));
  return (
    <>
      <PanelColumn heading="Schools">
        <PanelLink href="/schools" icon="GraduationCap" label="All schools" />
        {(plan?.schools ?? []).map((s) => <PanelLink key={s.id} href={`/schools/${s.id}`} icon="School" label={s.short} aside={`Grades ${s.grades}`} />)}
      </PanelColumn>
      <PanelColumn heading="Who decides">
        {committees.map((b) => <PanelLink key={b.slug} href={`/boards/${b.slug}`} slug={b.slug} label={shortBoardName(b.name)} />)}
      </PanelColumn>
      <PanelColumn heading="Go straight to">
        <PanelLink href="/schools#money" icon="Banknote" label="The money" note="The school budget and what a student costs" />
        <PanelLink href="/schools#results" icon="TrendingUp" label="Results" note="Test scores beside the state's" />
        {ny?.proposal && <PanelLink href={proposalHref(ny.fiscal_year)} icon="NotebookPen" label={`FY${String(ny.fiscal_year).slice(2)} budget proposal`} note="What the schools ask for next year" />}
        <PanelLink href="/schools#next" icon="CalendarDays" label="What's ahead" note="Dates, plans and building projects" />
      </PanelColumn>
    </>
  );
}
