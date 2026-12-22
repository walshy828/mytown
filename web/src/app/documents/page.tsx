import { citeHref } from "@/lib/source";
import Link from "next/link";
import { PageThumb } from "@/components/page-thumb";
import { dayOf } from "@/lib/dates";
import { Suspense } from "react";
import { Badge, Empty, Loading, PageHeader } from "@/components/ui";
import { Icon } from "@/components/visual";
import { docTypeIcon } from "@/lib/visual";
import { SearchBox } from "@/components/search-box";
import { HitList, SortLinks, WholeSiteLink } from "@/components/search-results";
import { getCatalog, getCatalogFacets, defaultDir, ORDERS, type CatalogFilter, type CatalogOrder } from "@/lib/catalog";
import { type SearchParams, type SearchSort, sectionQuery } from "@/lib/search";
import { getView } from "@/lib/view";

export const metadata = { title: "Documents" };

const PAGE = 100;

const TYPE_LABEL: Record<string, string> = {
  plan: "Plans", report: "Reports", study: "Studies", budget: "Budgets & finance", audit: "Audits", policy: "Policies & bylaws",
  decision: "Decisions & permits", warrant: "Town Meeting", minutes: "Minutes", agenda: "Agendas", packet: "Meeting packets", bid: "Bids & RFPs",
  contract: "Contracts & agreements", legal_notice: "Legal notices", map: "Maps & site plans", form: "Forms", flyer: "Flyers & events", newsletter: "Newsletters",
  log: "Police logs", tax_record: "Tax records", image: "Images", other: "Other",
};

export default function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  return (
    <div>
      <PageHeader title="Documents"
        intro="Every file the town has posted on its website, sorted by type, board and year. Key documents (annual reports, budgets, plans, audits, warrants) open here page by page, with the page as printed beside its text." />
      <Suspense fallback={<Loading />}>
        <Catalog searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const str = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

async function Catalog({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const f: CatalogFilter = {
    q: str(sp.q), type: str(sp.type), board: str(sp.board),
    year: Number(sp.year) || undefined, keep: sp.keep === "yes" || sp.keep === "no" || sp.keep === "high" || sp.keep === "search" ? sp.keep : undefined, gone: sp.gone === "1",
    addedDays: [7, 30, 90].includes(Number(sp.added)) ? Number(sp.added) : undefined,
    read: sp.read === "yes" ? true : sp.read === "no" ? false : undefined,
  };
  // List order (the search-results sort below is separate: it ranks pages, not files). Newest ingested first by default.
  const order: CatalogOrder = ORDERS.some((o) => o.key === sp.order) ? (sp.order as CatalogOrder) : "added";
  const dir: "asc" | "desc" = sp.dir === "asc" || sp.dir === "desc" ? sp.dir : defaultDir(order);
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  // With a query, search inside every page unless "titles only" is chosen (the catalog also lists files not yet read).
  const titles = sp.in === "titles";
  const text = !!f.q && !titles;
  const sort: SearchSort = sp.sort === "newest" || sp.sort === "oldest" ? sp.sort : "best";
  const [rows, facets, view] = await Promise.all([
    text ? Promise.resolve([]) : getCatalog(f, PAGE + 1, page * PAGE, order, dir),
    getCatalogFacets(text ? { ...f, q: undefined } : f), getView(),
  ]);
  const more = rows.length > PAGE;
  const shown = rows.slice(0, PAGE);
  const t = facets.totals;

  const href = (change: Record<string, string | number | undefined>) => {
    const cur: Record<string, string | undefined> = {
      q: f.q, in: titles ? "titles" : undefined, sort: text && sort !== "best" ? sort : undefined,
      type: f.type, board: f.board, year: f.year ? String(f.year) : undefined, keep: f.keep, gone: f.gone ? "1" : undefined,
      added: f.addedDays ? String(f.addedDays) : undefined, read: sp.read === "yes" || sp.read === "no" ? String(sp.read) : undefined,
      order: order !== "added" || dir !== "desc" ? order : undefined, dir: dir !== defaultDir(order) ? dir : undefined,
    };
    const next = { ...cur, ...Object.fromEntries(Object.entries(change).map(([k, v]) => [k, v === undefined ? undefined : String(v)])) };
    const qs = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => !!e[1]));
    return `/documents${qs.size ? `?${qs}` : ""}`;
  };
  const pill = (active: boolean) => `flex justify-between gap-2 rounded px-2 py-1 ${active ? "bg-stone-200 font-medium" : "hover:bg-stone-100"}`;

  const deep = view === "research";
  const facetList = (
    <>
        <Facet title="Type" all={href({ type: undefined, page: undefined })} active={f.type}
        items={facets.types.map((x) => ({ key: x.value ?? "untriaged", label: x.value ? TYPE_LABEL[x.value] ?? x.value : "Not sorted yet", n: x.n,
          href: href({ type: x.value ?? "untriaged", page: undefined }) }))} pill={pill} />
      <Facet title="Board or department" all={href({ board: undefined, page: undefined })} active={f.board}
        items={facets.boards.filter((x) => x.value).slice(0, 25).map((x) => ({ key: x.value!, label: x.value!.replaceAll("-", " "), n: x.n,
          href: href({ board: x.value!, page: undefined }) }))} pill={pill} />
      <Facet title="Year" all={href({ year: undefined, page: undefined })} active={f.year ? String(f.year) : undefined}
        items={facets.years.filter((x) => x.value).sort((a, b) => Number(b.value) - Number(a.value)).slice(0, 30).map((x) => ({
          key: x.value!, label: x.value!, n: x.n, href: href({ year: x.value!, page: undefined }) }))} pill={pill} />
    </>
  );

  if (!t || t.live + t.gone === 0) {
    return <Empty>The catalog is empty. It fills in as the nightly run lists the town&apos;s Document Center and Archive Center.</Empty>;
  }

  return (
    <div className="grid gap-8 lg:grid-cols-4">
      <aside className="space-y-6 text-sm lg:col-span-1">
        {/* Simple view: what a reader needs. Research view: how the collection is doing (read, skipped, not sorted). */}
        <p className="text-stone-600">
          {t.live.toLocaleString()} files, {t.high.toLocaleString()} of them key documents.
          {deep && <>{" "}{t.archive ? `${t.archive} from the Archive Center; ` : ""}{t.keep.toLocaleString()} worth reading
            {t.untriaged ? <>, {t.untriaged.toLocaleString()} <Link href={href({ type: "untriaged", page: undefined })} className="underline">not sorted yet</Link></> : null}.
            {t.gone ? <> {t.gone.toLocaleString()} <Link href={href({ gone: f.gone ? undefined : "1" })} className="underline">removed from the site</Link>.</> : null}</>}
          {t.last_seen && <span className="block text-xs text-stone-400">Last checked {dayOf(t.last_seen)}</span>}
        </p>
        <SearchBox action="/documents" defaultValue={f.q} label="Search documents"
          placeholder={titles ? "Search titles" : "Search inside documents"}
          hidden={{ in: titles ? "titles" : undefined, type: f.type, board: f.board, year: f.year ? String(f.year) : undefined,
            added: f.addedDays ? String(f.addedDays) : undefined, read: sp.read === "yes" || sp.read === "no" ? String(sp.read) : undefined,
            order: order !== "added" ? order : undefined, dir: dir !== defaultDir(order) ? dir : undefined }} />
        <p className="-mt-4 text-xs text-stone-500">
          {titles ? <>Searching titles only · <Link href={href({ in: undefined, page: undefined })} className="underline">search inside documents</Link></>
            : <>Searching every page · <Link href={href({ in: "titles", page: undefined })} className="underline">titles only</Link></>}
        </p>
        <div>
          <h2 className="mb-1 font-semibold text-stone-500">Show</h2>
          <ul>
            <li><Link href={href({ keep: undefined, page: undefined })} className={pill(!f.keep)}>Everything</Link></li>
            <li><Link href={href({ keep: "high", page: undefined })} className={pill(f.keep === "high")}>Key documents</Link></li>
            {(deep || f.keep === "yes" || f.keep === "no" || f.keep === "search") && <>
              <li><Link href={href({ keep: "yes", page: undefined })} className={pill(f.keep === "yes")}>Worth reading</Link></li>
              <li><Link href={href({ keep: "search", page: undefined })} className={pill(f.keep === "search")}>Search only</Link></li>
              <li><Link href={href({ keep: "no", page: undefined })} className={pill(f.keep === "no")}>Skipped</Link></li>
            </>}
          </ul>
        </div>
        <div>
          <h2 className="mb-1 font-semibold text-stone-500">Added to the catalog</h2>
          <ul>
            <li><Link href={href({ added: undefined, page: undefined })} className={pill(!f.addedDays)}>Any time</Link></li>
            {[7, 30, 90].map((d) => (
              <li key={d}><Link href={href({ added: d, page: undefined })} className={pill(f.addedDays === d)}>Last {d} days</Link></li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="mb-1 font-semibold text-stone-500">Text on this site</h2>
          <ul>
            <li><Link href={href({ read: undefined, page: undefined })} className={pill(f.read === undefined)}>Either</Link></li>
            <li><Link href={href({ read: "yes", page: undefined })} className={pill(f.read === true)}>Downloaded and readable</Link></li>
            <li><Link href={href({ read: "no", page: undefined })} className={pill(f.read === false)}>Not downloaded yet</Link></li>
          </ul>
        </div>
        <div className="hidden space-y-6 lg:block">{facetList}</div>
        <details className="rounded-lg border border-stone-200 bg-white px-3 py-2 lg:hidden">
          <summary className="cursor-pointer font-medium text-stone-700">Filter by type, board or year{f.type || f.board || f.year ? " (on)" : ""}</summary>
          <div className="mt-3 space-y-6">{facetList}</div>
        </details>
      </aside>

      <div className="lg:col-span-3">
        {text ? (
          <TextResults p={{ q: f.q!, tab: "documents", sort, page, doc: null, topic: null, board: f.board ?? null,
            docType: f.type && f.type !== "untriaged" ? f.type : null,
            from: f.year ? `${f.year}-01-01` : null, to: f.year ? `${f.year}-12-31` : null }}
            view={view} href={href} untriaged={f.type === "untriaged"} />
        ) : shown.length === 0 ? <Empty>No files match.</Empty> : (<>
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="font-medium text-stone-500">Sort by</span>
            <span className="flex flex-wrap gap-1">
              {ORDERS.map((o) => {
                const on = o.key === order;
                // Picking the active order flips its direction; picking another starts in that order's usual direction.
                const nextDir = on ? (dir === "asc" ? "desc" : "asc") : defaultDir(o.key);
                return (
                  <Link key={o.key} href={href({ order: o.key, dir: nextDir, page: undefined })} aria-current={on ? "true" : undefined}
                    className={`rounded px-2 py-1 ${on ? "bg-stone-200 font-medium" : "hover:bg-stone-100"}`}>
                    {o.label}{on ? (dir === "asc" ? " ↑" : " ↓") : ""}
                  </Link>
                );
              })}
            </span>
            <span className="text-xs text-stone-500">{ORDERS.find((o) => o.key === order)![dir]}
              {(order === "posted" || order === "downloaded") && " · files without that date come last"}</span>
          </div>
          <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white text-sm">
            {shown.map((r) => (
              <li key={`${r.source}:${r.item_id}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2">
                <span className="w-40 shrink-0 whitespace-nowrap text-xs leading-tight text-stone-500">
                  {/* The date being sorted on leads; the others follow, so every row says when it was posted and when we got it. */}
                  {(() => {
                    const dates: { key: CatalogOrder; label: string; v: string | null }[] = [
                      { key: "added", label: "Added", v: r.first_seen }, { key: "posted", label: "Posted", v: r.posted },
                      { key: "downloaded", label: "Downloaded", v: r.downloaded },
                    ];
                    const lead = dates.find((d) => d.key === order) ?? dates[1];
                    const show = [lead, ...dates.filter((d) => d !== lead)].filter((d) => d.v);
                    return show.length ? show.map((d, i) => (
                      <span key={d.key} className={`block ${i === 0 ? "font-medium text-stone-700" : "text-stone-400"}`}>{d.label} {dayOf(d.v!)}</span>
                    )) : (r.year ?? "");
                  })()}
                </span>
                {/* Key documents show their first page; the picture is hidden when we hold none. */}
                {r.high_value && r.document_id && r.status !== "gone" && (
                  <a href={citeHref({ doc: r.document_id, page: 1 })} tabIndex={-1} aria-hidden className="self-start"><PageThumb doc={r.document_id} title={r.title} /></a>
                )}
                <a href={citeHref({ url: r.url })} className={`inline-flex items-start gap-2 ${r.status === "gone" ? "text-stone-400 line-through" : "font-medium text-[var(--brand)] hover:underline"}`}>
                  <Icon name={docTypeIcon(r.doc_type)} size={15} className="mt-[3px] text-stone-500" />{r.title}
                </a>
                {r.file_ext && r.file_ext !== "pdf" && <span className="text-xs uppercase text-stone-400">{r.file_ext}</span>}
                <span className="ml-auto flex flex-wrap gap-1.5">
                  {r.high_value && <Badge tone="brand">key document</Badge>}
                  {/* One icon per row (the type, at the start); the board stays a word. */}
                  {r.board && <Badge>{r.board.replaceAll("-", " ")}</Badge>}
                  {r.doc_type ? <Badge tone="stone">{TYPE_LABEL[r.doc_type] ?? r.doc_type}</Badge> : deep ? <Badge tone="stone">not sorted</Badge> : null}
                  {r.collection && <Badge tone="sky">archive</Badge>}
                </span>
              </li>
            ))}
          </ul>
        </>)}
        {!text && <div className="mt-4 flex justify-between text-sm">
          {page > 0 ? <Link href={href({ page: page - 1 || undefined })} className="text-[var(--brand)] hover:underline">← Newer</Link> : <span />}
          {more && <Link href={href({ page: page + 1 })} className="text-[var(--brand)] hover:underline">Older →</Link>}
        </div>}
      </div>
    </div>
  );
}

function TextResults({ p, view, href, untriaged }: {
  p: SearchParams; view: Awaited<ReturnType<typeof getView>>; untriaged: boolean;
  href: (change: Record<string, string | number | undefined>) => string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-stone-600">
          Pages that mention <strong>{p.q}</strong>, best page of each document ·{" "}
          <Link href={href({ q: undefined, sort: undefined, page: undefined })} className="text-[var(--brand)] hover:underline">clear</Link>
        </p>
        <SortLinks sort={p.sort} href={(s) => href({ sort: s === "best" ? undefined : s, page: undefined })} />
      </div>
      {untriaged && <p className="text-xs text-stone-500">&ldquo;Not sorted yet&rdquo; doesn&apos;t apply to a search inside documents; showing every type.</p>}
      <HitList p={p} kind="documents" view={view} pageHref={(page) => href({ page: page || undefined })}
        empty={<>No document text matches. The file may not have been read yet: try <Link href={href({ in: "titles", page: undefined })} className="underline">titles only</Link>.</>} />
      <WholeSiteLink q={p.q} />
    </div>
  );
}

function Facet({ title, all, active, items, pill }: {
  title: string; all: string; active?: string; pill: (active: boolean) => string;
  items: { key: string; label: string; n: number; href: string }[];
}) {
  if (!items.length) return null;
  return (
    <div>
      <h2 className="mb-1 font-semibold text-stone-500">{title}</h2>
      <ul className="max-h-72 overflow-y-auto">
        <li><Link href={all} className={pill(!active)}>All</Link></li>
        {items.map((i) => (
          <li key={i.key}>
            <Link href={i.href} className={pill(active === i.key)}><span className="capitalize">{i.label}</span><span className="text-stone-400">{i.n}</span></Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
