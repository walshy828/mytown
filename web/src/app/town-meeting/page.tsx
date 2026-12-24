import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { AiNote, ArticleGroup, ArticleStory, countResults, ResultBar, RoutineArticles } from "@/components/article-story";
import { FamilyHead } from "@/components/family-tabs";
import { DateLeaf } from "@/components/date-leaf";
import { FilterMenu } from "@/components/filter-menu";
import { RecordChart } from "@/components/record-chart";
import { SearchBox } from "@/components/search-box";
import { Empty, fmtDate, Loading } from "@/components/ui";
import { AreaMark, Icon } from "@/components/visual";
import { type Area, getAreas } from "@/lib/areas";
import { KIND_LABEL, POSITION } from "@/lib/town-meeting";
import { getTownRecord } from "@/lib/town-record";
import { BOARD_FILTERS, filterQuery, filterRows, readFilter, type RecordFilter, type RecordRow, type Result, RESULT_LABEL, tierOf } from "@/lib/town-record-shared";
import { getView } from "@/lib/view";

export const metadata = { title: "Town Meeting articles" };

const PAGE = 40;

/**
 * Every Town Meeting article (docs/town-article-design.md). Opens on the newest meeting, told as stories; the picture on
 * top is the whole record and picks another meeting. A filter or a search looks across all of them.
 */
export default function TownRecordPage({ searchParams }: PageProps<"/town-meeting">) {
  return (
    <Suspense fallback={<Loading />}>
      <Record searchParams={searchParams} />
    </Suspense>
  );
}

const href = (f: RecordFilter, o: Partial<RecordFilter>) => `/town-meeting${filterQuery({ ...f, ...o })}`;

async function Record({ searchParams }: { searchParams: PageProps<"/town-meeting">["searchParams"] }) {
  await connection();
  const [sp, all, areas, view] = await Promise.all([searchParams, getTownRecord(), getAreas(), getView()]);
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const f = readFilter(one);
  const filtered = Object.entries(f).some(([k, v]) => k !== "meeting" && v);
  const found = filterRows(all, f);
  // With nothing picked the page opens on the newest meeting; a filter alone looks across every meeting.
  const current = f.meeting ?? (filtered ? null : all[0]?.tm_key ?? null);
  const rows = filtered || f.meeting ? found : all.filter((r) => r.tm_key === current);
  const pages = filtered ? Math.max(1, Math.ceil(rows.length / PAGE)) : 1;
  const page = Math.min(pages - 1, Math.max(0, Math.floor(Number(one("page")) || 0)));
  const shown = filtered ? rows.slice(page * PAGE, (page + 1) * PAGE) : rows;
  const meetings = [...Map.groupBy(shown, (r) => r.tm_key).values()];
  const years = [...new Set(all.map((r) => r.meeting_date.slice(0, 4)))];
  const kinds = [...new Set(all.map((r) => r.kind))].filter((k) => k in KIND_LABEL).sort((a, b) => KIND_LABEL[a].label.localeCompare(KIND_LABEL[b].label));
  const boardOptions = (key: "sb" | "adv") => BOARD_FILTERS.map((p) => ({ key: p, label: POSITION[p].label, href: href(f, { [key]: p }) }));
  const toggle = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm max-sm:min-h-10 ${on
    ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`;
  const areaOf = new Map(areas.map((a) => [a.area_id, a]));
  const topicAreas = areas.filter((a) => all.some((r) => r.area_id === a.area_id));

  return (
    <div className="space-y-4">
      <FamilyHead family="votes" at="/town-meeting" className="" />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
        <div className="min-w-0 flex-1 basis-80">
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Town Meeting articles</h1>
          <p className="mt-0.5 text-sm text-stone-600">What voters were asked, what the boards advised and what the town decided: {all.length} articles since {years.at(-1)}.</p>
        </div>
        <div className="w-full sm:w-80">
          <SearchBox compact action="/town-meeting" defaultValue={f.q ?? ""} label="Search the articles" placeholder="Search articles"
            hidden={Object.fromEntries(new URLSearchParams(filterQuery({ ...f, q: null, meeting: null })))} />
        </div>
      </div>

      <RecordChart rows={all} match={filtered ? new Set(filterRows(all, { ...f, meeting: null })) : null} current={current}
        href={(key) => href(f, { meeting: key, year: null })} />

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter articles">
        {topicAreas.length > 0 && <FilterMenu label="About" all="Anything" allHref={href(f, { area: null })} current={f.area}
          options={topicAreas.map((a) => ({ key: a.area_id, label: a.title, href: href(f, { area: a.area_id }), icon: <AreaMark area={a} size={22} /> }))} />}
        <FilterMenu label="Result" all="All" allHref={href(f, { result: null })} current={f.result} narrow
          options={(Object.keys(RESULT_LABEL) as Result[]).filter((r) => r !== "unknown").map((r) => ({ key: r, label: RESULT_LABEL[r], href: href(f, { result: r }) }))} />
        <Link href={href(f, { differed: !f.differed })} scroll={false} aria-current={f.differed ? "true" : undefined} className={toggle(f.differed)}>
          <Icon name="Scale" size={14} />Went against a board
        </Link>
        <Link href={href(f, { petition: !f.petition })} scroll={false} aria-current={f.petition ? "true" : undefined} className={toggle(f.petition)}>
          <Icon name="Users" size={14} />Citizen petitions
        </Link>
        <details open={!!(f.year || f.kind || f.sb || f.adv || f.noroutine)} className="group/more contents">
          <summary className="cursor-pointer list-none px-1 text-sm text-[var(--brand)] hover:underline max-sm:py-2 [&::-webkit-details-marker]:hidden">More filters <span aria-hidden>▾</span></summary>
          <div className="flex w-full flex-wrap items-center gap-2">
            <FilterMenu label="Year" all="All" allHref={href(f, { year: null })} current={f.year} narrow
              options={years.map((y) => ({ key: y, label: y, href: href(f, { year: y, meeting: null }) }))} />
            <FilterMenu label="Kind" all="All" allHref={href(f, { kind: null })} current={f.kind}
              options={kinds.map((k) => ({ key: k, label: KIND_LABEL[k].label, href: href(f, { kind: k }), icon: <Icon name={KIND_LABEL[k].icon} size={16} className="text-stone-500" /> }))} />
            <FilterMenu label="Select Board" all="Any" allHref={href(f, { sb: null })} current={f.sb} narrow options={boardOptions("sb")} />
            <FilterMenu label="Advisory" all="Any" allHref={href(f, { adv: null })} current={f.adv} narrow options={boardOptions("adv")} />
            <Link href={href(f, { noroutine: !f.noroutine })} scroll={false} aria-current={f.noroutine ? "true" : undefined} className={toggle(f.noroutine)}>
              <Icon name="ListChecks" size={14} />Hide routine
            </Link>
          </div>
        </details>
      </div>

      {filtered && (
        <p className="flex flex-wrap items-baseline gap-x-3 text-sm text-stone-600">
          <span><strong className="text-stone-900">{found.length}</strong> of {all.length} articles match{f.q ? <> &ldquo;{f.q}&rdquo;</> : ""}{f.meeting ? " at this meeting" : ""}.</span>
          {f.meeting && <Link href={href(f, { meeting: null })} scroll={false} className="text-[var(--brand)] hover:underline">Look at every meeting</Link>}
          <Link href="/town-meeting" className="text-[var(--brand)] hover:underline">Clear</Link>
        </p>
      )}

      {rows.length === 0 ? (
        <Empty>No articles match. <Link href="/town-meeting" className="underline">Clear the filters</Link>.</Empty>
      ) : meetings.map((m) => (
        <Meeting key={m[0].tm_key} rows={m} whole={all.filter((r) => r.tm_key === m[0].tm_key)} grouped={!filtered} areaOf={areaOf} research={view === "research"} />
      ))}

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          {page > 0 ? <Link href={`/town-meeting${filterQuery(f, page > 1 ? { page: String(page - 1) } : {})}`} className="text-[var(--brand)] hover:underline">← Newer</Link> : <span />}
          <span className="text-stone-500">Page {page + 1} of {pages}</span>
          {page < pages - 1 ? <Link href={`/town-meeting${filterQuery(f, { page: String(page + 1) })}`} className="text-[var(--brand)] hover:underline">Older →</Link> : <span />}
        </nav>
      )}

      <div className="space-y-2 border-t border-stone-200 pt-3">
        <a href={`/town-meeting/download${filterQuery(f)}`} className="inline-flex items-center gap-1.5 text-sm text-[var(--brand)] hover:underline">
          <Icon name="Download" size={14} />Download {filtered || f.meeting ? "these" : "every article"} as CSV
        </a>
        <AiNote />
        <p className="text-xs leading-relaxed text-stone-500">
          Results for 2013 to 2025 were read by computer rules from the Town Clerk&apos;s section of each annual report, so check the page an article
          links to before quoting one. &ldquo;Set aside&rdquo; means postponed, passed over or referred back.
        </p>
      </div>
    </div>
  );
}

const LIST = "divide-y divide-stone-100";

/** One Town Meeting as one card: its date and tally on top, then its articles, the disputed ones first. */
function Meeting({ rows, whole, grouped, areaOf, research }: { rows: RecordRow[]; whole: RecordRow[]; grouped: boolean; areaOf: Map<string, Area>; research: boolean }) {
  const m = rows[0], c = countResults(whole);
  const story = (r: RecordRow) => <ArticleStory key={r.num} r={r} area={areaOf.get(r.area_id ?? "")} />;
  const tier = (t: string) => rows.filter((r) => tierOf(r) === t);
  const disputed = tier("disputed"), approved = tier("approved"), routine = tier("routine");
  return (
    <section aria-label={`${m.meeting_title}, ${m.meeting_date}`} className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-stone-200 bg-[var(--brand)]/[0.04] px-4 py-3 md:px-5">
        <DateLeaf date={m.meeting_date} weekday />
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="font-display text-xl font-semibold leading-tight text-[var(--brand-ink)]">{m.meeting_title}, {fmtDate(m.meeting_date, { month: "long", year: "numeric" })}</h2>
          <p className="mt-0.5 text-sm text-stone-600">
            {whole.length} article{whole.length === 1 ? "" : "s"}: {[c.passed && `${c.passed} passed`, c.failed && `${c.failed} failed`, c.postponed && `${c.postponed} set aside`, c.unknown && `${c.unknown} with no result yet`].filter(Boolean).join(", ")}
          </p>
          <ResultBar counts={c} className="mt-2 h-2 max-w-md" />
        </div>
        {m.meeting_id && <Link href={`/meetings/${m.meeting_id}`} className="rounded-full border border-stone-300 bg-white px-3 py-1 text-sm text-[var(--brand)] hover:border-stone-400">The meeting →</Link>}
      </header>
      {!grouped ? <div className={LIST}>{rows.map(story)}</div> : (
        <>
          {disputed.length > 0 && <ArticleGroup title="Turned down, set aside or disputed" n={disputed.length}><div className={LIST}>{disputed.map(story)}</div></ArticleGroup>}
          {approved.length > 0 && <ArticleGroup title="Approved" n={approved.length}><div className={LIST}>{approved.map(story)}</div></ArticleGroup>}
          {routine.length > 0 && <RoutineArticles rows={routine} open={research} />}
        </>
      )}
    </section>
  );
}
