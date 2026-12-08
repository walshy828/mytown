import Link from "next/link";
import { Suspense } from "react";
import { Badge, Empty, Loading, PageHeader } from "@/components/ui";
import { getCatalog, getCatalogFacets, type CatalogFilter } from "@/lib/catalog";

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
        intro="Every file the town has posted on its website, listed by title and sorted by type, board and year. Files marked “worth reading” are the ones the AI will read next; “must-read” files (annual reports, plans, budgets, audits, warrants) are captured in full, with an image of every scanned page." />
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
    year: Number(sp.year) || undefined, keep: sp.keep === "yes" || sp.keep === "no" || sp.keep === "high" ? sp.keep : undefined, gone: sp.gone === "1",
  };
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  const [rows, facets] = await Promise.all([getCatalog(f, PAGE + 1, page * PAGE), getCatalogFacets(f)]);
  const more = rows.length > PAGE;
  const shown = rows.slice(0, PAGE);
  const t = facets.totals;

  const href = (change: Record<string, string | number | undefined>) => {
    const cur: Record<string, string | undefined> = {
      q: f.q, type: f.type, board: f.board, year: f.year ? String(f.year) : undefined, keep: f.keep, gone: f.gone ? "1" : undefined,
    };
    const next = { ...cur, ...Object.fromEntries(Object.entries(change).map(([k, v]) => [k, v === undefined ? undefined : String(v)])) };
    const qs = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => !!e[1]));
    return `/documents${qs.size ? `?${qs}` : ""}`;
  };
  const pill = (active: boolean) => `flex justify-between gap-2 rounded px-2 py-1 ${active ? "bg-stone-200 font-medium" : "hover:bg-stone-100"}`;

  if (!t || t.live + t.gone === 0) {
    return <Empty>The catalog is empty. It fills in as the nightly run lists the town&apos;s Document Center and Archive Center.</Empty>;
  }

  return (
    <div className="grid gap-8 lg:grid-cols-4">
      <aside className="space-y-6 text-sm lg:col-span-1">
        <p className="text-stone-600">
          {t.live.toLocaleString()} files listed{t.archive ? ` (${t.archive} from the Archive Center)` : ""};{" "}
          {t.keep.toLocaleString()} worth reading ({t.high.toLocaleString()} must-read)
          {t.untriaged ? <>, {t.untriaged.toLocaleString()} <Link href={href({ type: "untriaged", page: undefined })} className="underline">not sorted yet</Link></> : null}.
          {t.gone ? <> {t.gone.toLocaleString()} <Link href={href({ gone: f.gone ? undefined : "1" })} className="underline">removed from the site</Link>.</> : null}
          {t.last_seen && <span className="block text-xs text-stone-400">Last checked {t.last_seen}</span>}
        </p>
        <form action="/documents" className="flex gap-2">
          <input name="q" defaultValue={f.q} placeholder="Search titles" className="w-full rounded border border-stone-300 px-2 py-1" />
          {f.type && <input type="hidden" name="type" value={f.type} />}
          <button className="rounded border border-stone-300 bg-white px-2 py-1 hover:bg-stone-100">Go</button>
        </form>
        <div>
          <h2 className="mb-1 font-semibold text-stone-500">Show</h2>
          <ul>
            <li><Link href={href({ keep: undefined, page: undefined })} className={pill(!f.keep)}>Everything</Link></li>
            <li><Link href={href({ keep: "high", page: undefined })} className={pill(f.keep === "high")}>Must-read</Link></li>
            <li><Link href={href({ keep: "yes", page: undefined })} className={pill(f.keep === "yes")}>Worth reading</Link></li>
            <li><Link href={href({ keep: "no", page: undefined })} className={pill(f.keep === "no")}>Skipped</Link></li>
          </ul>
        </div>
        <Facet title="Type" all={href({ type: undefined, page: undefined })} active={f.type}
          items={facets.types.map((x) => ({ key: x.value ?? "untriaged", label: x.value ? TYPE_LABEL[x.value] ?? x.value : "Not sorted yet", n: x.n,
            href: href({ type: x.value ?? "untriaged", page: undefined }) }))} pill={pill} />
        <Facet title="Board or department" all={href({ board: undefined, page: undefined })} active={f.board}
          items={facets.boards.filter((x) => x.value).slice(0, 25).map((x) => ({ key: x.value!, label: x.value!.replaceAll("-", " "), n: x.n,
            href: href({ board: x.value!, page: undefined }) }))} pill={pill} />
        <Facet title="Year" all={href({ year: undefined, page: undefined })} active={f.year ? String(f.year) : undefined}
          items={facets.years.filter((x) => x.value).sort((a, b) => Number(b.value) - Number(a.value)).slice(0, 30).map((x) => ({
            key: x.value!, label: x.value!, n: x.n, href: href({ year: x.value!, page: undefined }) }))} pill={pill} />
      </aside>

      <div className="lg:col-span-3">
        {shown.length === 0 ? <Empty>No files match.</Empty> : (
          <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white text-sm">
            {shown.map((r) => (
              <li key={`${r.source}:${r.item_id}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2">
                <span className="w-12 shrink-0 text-stone-500">{r.year ?? ""}</span>
                <a href={r.url} className={r.status === "gone" ? "text-stone-400 line-through" : "font-medium text-[var(--brand)] hover:underline"}>
                  {r.title}
                </a>
                {r.file_ext && r.file_ext !== "pdf" && <span className="text-xs uppercase text-stone-400">{r.file_ext}</span>}
                <span className="ml-auto flex flex-wrap gap-1.5">
                  {r.high_value && <Badge tone="red">must-read</Badge>}
                  {r.board && <Badge>{r.board.replaceAll("-", " ")}</Badge>}
                  {r.doc_type ? <Badge tone={r.keep ? "green" : "stone"}>{TYPE_LABEL[r.doc_type] ?? r.doc_type}</Badge> : <Badge tone="amber">not sorted</Badge>}
                  {r.collection && <Badge tone="sky">archive</Badge>}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex justify-between text-sm">
          {page > 0 ? <Link href={href({ page: page - 1 || undefined })} className="text-[var(--brand)] hover:underline">← Newer</Link> : <span />}
          {more && <Link href={href({ page: page + 1 })} className="text-[var(--brand)] hover:underline">Older →</Link>}
        </div>
      </div>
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
