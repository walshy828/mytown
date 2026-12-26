import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BodyReports } from "@/components/body-reports";
import { FamilyHead } from "@/components/family-tabs";
import { BodyIcon } from "@/components/visual";
import { BoardSeats } from "@/components/board-seats";
import { PersonToken } from "@/components/person";
import { Loading, Section } from "@/components/ui";
import { displayName, getBodyHistory } from "@/lib/history";
import { getBoardDefs } from "@/lib/boards";
import { getRosters, plainName } from "@/lib/government";
import { OpenGaps } from "@/components/open-gaps";
import { getGaps } from "@/lib/gaps";
import { getView } from "@/lib/view";
import { StaffRoles, StaffSource } from "@/components/staff-list";
import { getStaff } from "@/lib/staff";

export async function generateMetadata({ params }: PageProps<"/government/[body]">): Promise<Metadata> {
  const h = getBodyHistory((await params).body);
  return { title: h ? `${displayName(h)} · How the town runs` : "How the town runs" };
}

export default function BodyPage({ params }: PageProps<"/government/[body]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Body params={params} />
    </Suspense>
  );
}

async function Body({ params }: { params: PageProps<"/government/[body]">["params"] }) {
  const { body } = await params;
  const h = getBodyHistory(body);
  if (!h) notFound();
  const research = (await getView()) === "research";
  const name = displayName(h);
  const latest = h.timeline.at(-1)!;
  const first = h.years[0], last = h.years.at(-1)!;
  const [rosters, gaps] = await Promise.all([getRosters(), getGaps({ who: body })]);
  const roster = rosters.get(body), boards = getBoardDefs().filter((b) => b.history === body);
  const reportLead = latest.staff.find((s) => /\b(chair|chief|director|superintendent|commissioner|administrator|manager|clerk|moderator)\b/i.test(s.role) && !/vice/i.test(s.role));
  const staff = getStaff(), units = staff.departments.filter((d) => d.page === body);
  const lead = roster?.chair ? { name: plainName(roster.chair.name), role: roster.chair.role ?? "Chair" } : reportLead;

  return (
    <div className="space-y-10">
      <header>
        <FamilyHead family="boards" at="/government" name={<span className="inline-flex items-center gap-2.5"><BodyIcon slug={h.body} name={name} size={24} />{name}</span>} />
        {/* A board with its own page roster shows full cards just below. */}
        {!roster?.members.length && <BoardSeats slug={h.body} name={name} names className="mt-3" />}
        <p className="mt-1 text-stone-600">
          {h.years.length} annual reports, {first}–{last}{lead ? ` · ${lead.name}, ${lead.role}` : ""}
        </p>
        <p className="mt-4 max-w-3xl leading-relaxed text-stone-800">{latest.summary}</p>
        {boards.length > 0 && (
          <p className="mt-3">{boards.map((b) => <Link key={b.slug} href={`/boards/${b.slug}`} className="mr-5 font-medium text-[var(--brand)] hover:underline">{b.name}: what it is working on, meetings and members →</Link>)}</p>
        )}
        {h.body === "police" && (
          <p className="mt-3"><Link href="/police" className="font-medium text-[var(--brand)] hover:underline">Police activity: calls, stops, arrests and a map →</Link></p>
        )}
      </header>

      {gaps.length > 0 && (
        <Section title="Questions the record doesn't answer yet">
          <OpenGaps gaps={gaps} showWho={false} research={research} />
        </Section>
      )}

      {roster && roster.members.length > 0 && (
        <Section title="Who is on it now">
          <p className="-mt-1 mb-4 max-w-3xl text-sm text-stone-500">
            From the town's {roster.url ? <a href={roster.url} className="text-[var(--brand)] hover:underline">{name} page</a> : `${name} page`}, checked {roster.as_of}.
            The annual reports below name whoever served in each report year.
          </p>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {roster.members.map((m) => (
              <li key={m.name} className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3">
                <PersonToken name={plainName(m.name)} chair={m.is_chair} size={38} />
                <div className="min-w-0">
                <p className="font-medium text-stone-900">{plainName(m.name)}</p>
                <p className="text-sm text-stone-500">{m.role ?? "Member"}</p>
                {m.email && <a href={`mailto:${m.email}`} className="text-sm text-[var(--brand)] hover:underline">{m.email}</a>}
                </div>
              </li>
            ))}
          </ul>
          {(roster.group_email || roster.office_email) && (
            <p className="mt-3 text-sm text-stone-600">
              {roster.group_email && <>Whole board: <a href={`mailto:${roster.group_email}`} className="text-[var(--brand)] hover:underline">{roster.group_email}</a></>}
              {roster.group_email && roster.office_email && " · "}
              {roster.office_email && <>Office staff: <a href={`mailto:${roster.office_email}`} className="text-[var(--brand)] hover:underline">{roster.office_email}</a></>}
            </p>
          )}
        </Section>
      )}

      {units.length > 0 && (
        <Section title="Who works here">
          <StaffSource source={staff.source} />
          {units.map((d) => (
            <div key={d.name} className="mt-4 rounded-2xl border border-stone-200 bg-white px-4 py-2">
              {units.length > 1 && <h3 className="pt-2 font-semibold text-stone-900">{d.name}</h3>}
              <StaffRoles d={d} />
            </div>
          ))}
          <p className="mt-3 text-sm"><Link href="/government/staff" className="font-medium text-[var(--brand)] hover:underline">All town staff →</Link></p>
        </Section>
      )}

      <BodyReports h={h} research={research} />
    </div>
  );
}
