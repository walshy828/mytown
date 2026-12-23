import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { FilterMenu } from "@/components/filter-menu";
import { SearchBox } from "@/components/search-box";
import { Empty, fmtDate, Loading, PageHeader } from "@/components/ui";
import { BodyIcon, Icon, MoneyTag, StatusPill } from "@/components/visual";
import { ACTION, KIND_LABEL, POSITION, type Position } from "@/lib/town-meeting";
import { getTownRecord } from "@/lib/town-record";
import {
  BOARD_FILTERS, filterQuery, filterRows, moneyText, readFilter, type RecordFilter, type RecordRow, type Result, RESULT_LABEL, resultOf,
} from "@/lib/town-record-shared";
import type { StatusKind } from "@/lib/visual";

export const metadata = { title: "Town Meeting articles" };

const PAGE = 50;
const dollars = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const RESULT_KIND: Record<Result, StatusKind> = { passed: "done", failed: "urgent", postponed: "quiet", unknown: "open" };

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
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const f = readFilter(one);
  const all = await getTownRecord();
  const found = filterRows(all, f);
  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const page = Math.min(pages - 1, Math.max(0, Math.floor(Number(one("page")) || 0)));
  const shown = found.slice(page * PAGE, (page + 1) * PAGE);
  const filtered = Object.values(f).some(Boolean);
  const meetings = [...new Set(shown.map((r) => r.tm_key))].map((k) => shown.filter((r) => r.tm_key === k));

  const years = [...new Set(all.map((r) => r.meeting_date.slice(0, 4)))];
  const kinds = [...new Set(all.map((r) => r.kind))].filter((k) => k in KIND_LABEL)
    .sort((a, b) => KIND_LABEL[a].label.localeCompare(KIND_LABEL[b].label));
  const boardOptions = (key: "sb" | "adv") => BOARD_FILTERS.map((p) => ({ key: p, label: POSITION[p].label, href: href(f, { [key]: p }) }));
  const toggle = (on: boolean) => `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm max-sm:min-h-10 ${on
    ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`;

  return (
    <div className="space-y-4">
      <PageHeader title="Town Meeting articles"
        intro={<>Every article since {years.at(-1)}: what the Select Board and Advisory Committee recommended, and how the town voted. Each one links to the page it was read from.{" "}
          <Link href="/town-meeting/votes" className="whitespace-nowrap font-medium text-[var(--brand)] hover:underline">How the town votes →</Link></>}
        search={<SearchBox compact action="/town-meeting" defaultValue={f.q ?? ""} label="Search the articles" placeholder="Search articles"
          hidden={Object.fromEntries(new URLSearchParams(filterQuery({ ...f, q: null })))} />} />

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter articles">
        <FilterMenu label="Year" all="All" allHref={href(f, { year: null })} current={f.year} narrow
          options={years.map((y) => ({ key: y, label: y, href: href(f, { year: y }) }))} />
        <FilterMenu label="Kind" all="All" allHref={href(f, { kind: null })} current={f.kind}
          options={kinds.map((k) => ({ key: k, label: KIND_LABEL[k].label, href: href(f, { kind: k }), icon: <Icon name={KIND_LABEL[k].icon} size={16} className="text-stone-500" /> }))} />
        <FilterMenu label="Result" all="All" allHref={href(f, { result: null })} current={f.result} narrow
          options={(Object.keys(RESULT_LABEL) as Result[]).map((r) => ({ key: r, label: RESULT_LABEL[r], href: href(f, { result: r }) }))} />
        <FilterMenu label="Select Board" all="Any" allHref={href(f, { sb: null })} current={f.sb} narrow options={boardOptions("sb")} />
        <FilterMenu label="Advisory" all="Any" allHref={href(f, { adv: null })} current={f.adv} narrow options={boardOptions("adv")} />
        <Link href={href(f, { differed: !f.differed })} scroll={false} aria-current={f.differed ? "true" : undefined} className={toggle(f.differed)}>
          <Icon name="Scale" size={14} />Town and a board differed
        </Link>
        <Link href={href(f, { petition: !f.petition })} scroll={false} aria-current={f.petition ? "true" : undefined} className={toggle(f.petition)}>
          <Icon name="Users" size={14} />Citizen petitions
        </Link>
        <Link href={href(f, { noroutine: !f.noroutine })} scroll={false} aria-current={f.noroutine ? "true" : undefined} className={toggle(f.noroutine)}>
          <Icon name="ListChecks" size={14} />Hide routine
        </Link>
        {filtered && <Link href="/town-meeting" className="px-1 text-sm text-[var(--brand)] hover:underline max-sm:py-2">Clear</Link>}
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-stone-600">
        <p>{found.length === all.length ? `${all.length} articles` : `${found.length} of ${all.length} articles`}</p>
        {found.length > 0 && (
          <a href={`/town-meeting/download${filterQuery(f)}`} className="inline-flex items-center gap-1.5 text-[var(--brand)] hover:underline">
            <Icon name="FileText" size={14} />Download these as CSV
          </a>
        )}
      </div>

      {found.length === 0 ? (
        <Empty>No articles match. <Link href="/town-meeting" className="underline">Clear the filters</Link>.</Empty>
      ) : meetings.map((rows) => <Meeting key={rows[0].tm_key} rows={rows} />)}

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          {page > 0 ? <Link href={`/town-meeting${filterQuery(f, page > 1 ? { page: String(page - 1) } : {})}`} className="text-[var(--brand)] hover:underline">← Newer</Link> : <span />}
          <span className="text-stone-500">Page {page + 1} of {pages}</span>
          {page < pages - 1 ? <Link href={`/town-meeting${filterQuery(f, { page: String(page + 1) })}`} className="text-[var(--brand)] hover:underline">Older →</Link> : <span />}
        </nav>
      )}

      <p className="border-t border-stone-200 pt-3 text-xs leading-relaxed text-stone-500">
        2013 to 2025 were read by computer rules from the Town Clerk&apos;s section of each annual report, so check the linked page
        before quoting a result. Money shows what the voted motion names and where it comes from, read by rules or by an AI that must quote the figure.
        &ldquo;Set aside&rdquo; means postponed, passed over or referred back.
      </p>
    </div>
  );
}

function Meeting({ rows }: { rows: RecordRow[] }) {
  const m = rows[0];
  const date = fmtDate(m.meeting_date, { month: "long", day: "numeric", year: "numeric" });
  const title = `${m.meeting_title} · ${date}`;
  return (
    <section aria-label={title}>
      <h2 className="mb-2 font-display text-lg font-semibold text-[var(--brand-ink)]">
        {m.meeting_id ? <Link href={`/meetings/${m.meeting_id}#articles`} className="hover:underline">{title}</Link> : title}
      </h2>
      <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
        {rows.map((r) => <Article key={r.num} r={r} />)}
      </ul>
    </section>
  );
}

function Article({ r }: { r: RecordRow }) {
  const res = resultOf(r);
  const kind = KIND_LABEL[r.kind] ?? KIND_LABEL.other;
  return (
    <li className="grid gap-x-4 gap-y-1.5 px-4 py-2.5 lg:grid-cols-[minmax(0,1fr)_19rem_13rem] lg:items-center">
      <div className="min-w-0">
        <p className="text-stone-900">
          <span className="mr-2 text-sm tabular-nums text-stone-500">Art. {r.num}</span>
          {r.doc_id
            ? <Link href={`/documents/${r.doc_id}${r.page ? `?page=${r.page}` : ""}`} className="hover:text-[var(--brand)] hover:underline">{r.title}</Link>
            : r.title}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-stone-500">
          <span className="inline-flex items-center gap-1"><Icon name={kind.icon} size={13} />{kind.label}</span>
          {r.petition && r.kind !== "citizen_petition" && <span className="inline-flex items-center gap-1"><Icon name="Users" size={13} />Citizen petition</span>}
          {moneyText(r).map((m) => <MoneyTag key={m.use}>{dollars(m.amount)} {m.words}{m.from && ` · ${m.from}`}</MoneyTag>)}
          {r.money_by === null && r.amount_usd != null && <MoneyTag>{dollars(r.amount_usd)} printed, not checked</MoneyTag>}
        </p>
      </div>
      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Rec slug="select-board" name="Select Board" position={r.select_board} />
        <Rec slug="advisory" name="Advisory" position={r.advisory} />
      </dl>
      <p className="flex items-center gap-2 lg:justify-end">
        {r.yes != null && r.no != null && <span className="text-xs tabular-nums text-stone-500">{r.yes} to {r.no}</span>}
        <StatusPill kind={RESULT_KIND[res]}>{r.action ? ACTION[r.action].label : "No result"}</StatusPill>
      </p>
    </li>
  );
}

function Rec({ slug, name, position }: { slug: string; name: string; position: Position | null }) {
  return (
    <div className="flex items-center gap-1.5">
      <dt className="inline-flex items-center gap-1 text-stone-500"><BodyIcon slug={slug} size={14} className="text-stone-400" />{name}</dt>
      <dd className="inline-flex items-center gap-1 text-stone-800">
        {position ? <><Icon name={POSITION[position].glyph} size={13} />{POSITION[position].label}</> : <span className="text-stone-400">not printed</span>}
      </dd>
    </div>
  );
}
