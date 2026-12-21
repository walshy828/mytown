import { citeHref } from "@/lib/source";
import Link from "next/link";
import { HeatBadge } from "@/components/priority";
import { firstSentence } from "@/components/topic-bits";
import { Badge, CATEGORY, Empty, fmtDate, usd } from "@/components/ui";
import { BodyIcon, Icon, MoneyTag } from "@/components/visual";
import { docTypeIcon } from "@/lib/visual";
import { type BudgetLineHit, type ItemHit, PER_PAGE, type SearchHit, searchHits, searchHref, type SearchParams, type SearchSort, type TopicHit } from "@/lib/search";
import type { View } from "@/lib/view";

/** Result lists shared by /search and the search boxes on each section page. */

export function why(h: TopicHit) {
  const ev = h.evidence
    ? `${h.evidence} matching item${h.evidence === 1 ? "" : "s"} in its evidence` +
      (h.meetings || h.documents ? ` (${[h.meetings && `${h.meetings} meeting${h.meetings === 1 ? "" : "s"}`, h.documents && `${h.documents} document${h.documents === 1 ? "" : "s"}`].filter(Boolean).join(", ")})` : "")
    : "";
  if (h.name_match) return ev ? `Matches its name · ${ev}` : "Matches its name";
  if (h.text_match) return ev ? `Matches its description · ${ev}` : "Matches its description";
  return `Found through ${ev}`;
}

export function TopicList({ topics, view }: { topics: TopicHit[]; view: View }) {
  if (!topics.length) return <Empty>No topics matched.</Empty>;
  return (
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {topics.map((h) => (
        <li key={h.topic.topic_id} className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/topics/${h.topic.topic_id}`} className="font-medium text-stone-900 hover:underline">{h.topic.title}</Link>
            <HeatBadge heat={h.topic.heat} score={view === "research" ? h.topic.score : undefined} />
            {h.topic.rank <= 5 && <Badge tone="brand">#{h.topic.rank} of the Five</Badge>}
          </div>
          {firstSentence(h.topic.data.what_it_is ?? h.topic.brief) && (
            <p className="mt-0.5 text-sm text-stone-600">{firstSentence(h.topic.data.what_it_is ?? h.topic.brief)}</p>
          )}
          <p className="mt-0.5 text-xs text-stone-500">{why(h)}</p>
        </li>
      ))}
    </ul>
  );
}

export function SortLinks({ sort, href }: { sort: SearchSort; href: (s: SearchSort) => string }) {
  return (
    <div className="flex gap-1 text-xs text-stone-500">
      <span className="py-1">Sort:</span>
      {(["best", "newest", "oldest"] as const).map((s) => (
        <Link key={s} href={href(s)} aria-current={sort === s ? "true" : undefined}
          className={`rounded px-2 py-1 ${sort === s ? "bg-stone-200 font-medium text-stone-800" : "hover:bg-stone-100"}`}>
          {s === "best" ? "Best match" : s === "newest" ? "Newest" : "Oldest"}
        </Link>
      ))}
    </div>
  );
}

export function Pager({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between text-sm">
      {page > 0 ? <Link href={href(page - 1)} className="text-[var(--brand)] hover:underline">← Previous</Link> : <span />}
      <span className="text-stone-500">Page {page + 1} of {pages}</span>
      {page + 1 < pages ? <Link href={href(page + 1)} className="text-[var(--brand)] hover:underline">Next →</Link> : <span />}
    </nav>
  );
}

/** A paged list of meeting or document hits. pageHref builds the link for another page of the same search. */
export async function HitList({ p, kind, view, pageHref, empty }: {
  p: SearchParams; kind: "meetings" | "documents"; view: View; pageHref: (page: number) => string; empty?: React.ReactNode;
}) {
  // One row per document (its best page) unless we're inside one document, where every matching page is listed.
  const { hits, total } = await searchHits(p, kind, { perDoc: p.doc ? 0 : 1 });
  if (!hits.length) return <Empty>{empty ?? <>No {kind} matched{p.page ? " on this page" : ""}.</>}</Empty>;
  return (
    <div className="space-y-4">
      <Hits hits={hits} view={view} p={p} />
      <Pager page={p.page} pages={Math.ceil(total / PER_PAGE)} href={pageHref} />
    </div>
  );
}

const DOC_TYPE: Record<string, string> = {
  card: "summary", "meeting summary": "meeting summary", town_doc: "document", agenda: "agenda", minutes: "minutes", notice: "notice",
  packet: "packet", transcript: "video transcript",
};

function hitDate(h: SearchHit) {
  if (!h.date) return null;
  return h.year_only ? h.date.slice(0, 4) : fmtDate(h.date, { month: "short", day: "numeric", year: "numeric" });
}

export function Hits({ hits, view, p }: { hits: SearchHit[]; view: View; p: SearchParams }) {
  return (
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {hits.map((h) => <Hit key={`${h.kind}:${h.ref}`} h={h} view={view} p={p} />)}
    </ul>
  );
}

function Hit({ h, view, p }: { h: SearchHit; view: View; p: SearchParams }) {
  const isMeeting = h.kind === "meeting";
  const href = isMeeting ? `/meetings/${h.meeting_id}`
    : h.document_id ? citeHref({ doc: h.document_id, page: h.page }, { q: p.q }) : h.url ? citeHref({ url: h.url, page: h.page }, { q: p.q }) : null;
  const label = isMeeting ? (h.headline ?? (h.board ? `${h.board} meeting` : "Meeting")) : h.title ?? "Untitled document";
  const type = h.kind === "card" ? "AI summary" : DOC_TYPE[h.doc_type ?? ""] ?? h.doc_type;
  const more = h.kind === "page" && h.doc_hits > 1 && !p.doc;
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
        {hitDate(h) && <span className="text-stone-500">{hitDate(h)}</span>}
        {!isMeeting && h.board && <span className="text-stone-500">· {h.board.replaceAll("-", " ")}</span>}
        {isMeeting && h.headline && h.board && <span className="text-stone-500">· {h.board}</span>}
        {type && <span className="text-xs text-stone-400">{type}</span>}
        {h.page && h.kind === "page" && <span className="text-xs text-stone-400">p. {h.page}</span>}
        {h.locator && <span className="text-xs text-stone-400">at {h.locator}</span>}
        {view === "research" && <span className="ml-auto text-xs tabular-nums text-stone-400">match {h.rank.toFixed(3)}</span>}
      </div>
      <div className="mt-0.5">
        {/* A meeting shows its board's icon; a document its type's. */}
        {href ? (
          <Link href={href} className="inline-flex items-start gap-2 font-medium text-stone-900 hover:underline">
            {isMeeting ? <BodyIcon name={h.board} className="mt-[3px] text-[var(--brand)]" /> : <Icon name={h.kind === "card" ? "Sparkles" : docTypeIcon(h.doc_type)} className="mt-[3px] text-stone-500" />}
            {label}
          </Link>
        ) : <span className="font-medium text-stone-900">{label}</span>}
        {isMeeting && h.title && <p className="text-sm text-stone-700">{h.title}</p>}
      </div>
      {h.snippet && <Snippet html={h.snippet} />}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {h.topics.map((t) => <TopicChip key={t.topic_id} id={t.topic_id} title={t.title} />)}
        {!isMeeting && h.meeting_id && <Link href={`/meetings/${h.meeting_id}`} className="text-[var(--brand)] hover:underline">meeting page</Link>}
        {more && (
          <Link href={searchHref({ q: p.q, tab: "documents", doc: h.document_id! })} className="text-[var(--brand)] hover:underline">
            {h.doc_hits - 1} more matching page{h.doc_hits === 2 ? "" : "s"} in this document
          </Link>
        )}
      </div>
    </li>
  );
}

function TopicChip({ id, title }: { id: string; title: string }) {
  return <Link href={`/topics/${id}`} className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700 hover:bg-stone-200">{title}</Link>;
}

/** ts_headline output: plain text with <mark> around matches. React escapes the text; only the marks become elements. */
export function Snippet({ html }: { html: string }) {
  const parts = html.replace(/\s+/g, " ").split(/(<mark>.*?<\/mark>)/g);
  return (
    <p className="mt-1 text-sm leading-relaxed text-stone-600">
      {parts.map((s, i) => s.startsWith("<mark>")
        ? <mark key={i} className="rounded-sm bg-amber-100 px-0.5 text-stone-900">{s.slice(6, -7)}</mark>
        : <span key={i}>{s}</span>)}
    </p>
  );
}

const STATUS: Record<string, { label: string; tone: "green" | "sky" | "amber" | "stone" }> = {
  voted: { label: "Voted", tone: "green" }, scheduled: { label: "Coming up", tone: "sky" },
  discussed: { label: "Discussed", tone: "stone" }, deferred: { label: "Put off", tone: "amber" },
};

/** Meeting-summary items (decisions, votes, money) found by searchItems. */
export function ItemHits({ hits, view, money = false }: { hits: ItemHit[]; view: View; money?: boolean }) {
  return (
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {hits.map((h) => {
        const d = h.item.decision;
        const st = STATUS[d.status];
        const amounts = h.item.amounts.filter((a) => a.amount_usd > 0).sort((a, b) => b.amount_usd - a.amount_usd);
        return (
          <li key={`${h.meeting_id}:${h.idx}`} className="px-4 py-3">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
              <span className="text-stone-500">{fmtDate(h.meeting_date, { month: "short", day: "numeric", year: "numeric" })}</span>
              <Link href={`/meetings/${h.meeting_id}`} className="text-stone-500 hover:underline">· {h.board}</Link>
              {st && <Badge tone={st.tone}>{st.label}</Badge>}
              {money && h.item.tax_impact.level === "high" && <MoneyTag>tax impact: high</MoneyTag>}
              {money && h.item.tax_impact.level === "medium" && <MoneyTag>tax impact: medium</MoneyTag>}
              {view === "research" && CATEGORY[h.item.category] && <Badge tone={CATEGORY[h.item.category].tone}>{CATEGORY[h.item.category].label}</Badge>}
            </div>
            <p className="mt-0.5 font-medium text-stone-900">{h.item.title}</p>
            <p className="text-sm text-stone-700">{h.item.summary}</p>
            {(d.outcome || d.vote || d.next_step) && (
              <p className="mt-1 text-sm text-stone-600">
                {d.outcome && <>{d.outcome} </>}
                {d.vote && <span className="text-stone-500">({d.vote}) </span>}
                {d.next_step && <>Next: {d.next_step}{d.decided_by_body ? ` (${d.decided_by_body})` : ""}{d.decide_by ? `, by ${fmtDate(d.decide_by, { month: "short", day: "numeric", year: "numeric" })}` : ""}.</>}
              </p>
            )}
            {amounts.length > 0 && (
              <p className="mt-1 text-sm text-stone-700">
                {amounts.slice(0, 3).map((a, i) => (
                  <span key={i}>{i > 0 && " · "}<span className="font-medium tabular-nums">{usd(a.amount_usd)}</span>{a.is_estimate ? " (est.)" : ""} {a.label}</span>
                ))}
              </p>
            )}
            <div className="mt-1 flex flex-wrap gap-2 text-xs">
              {h.topic_title && <TopicChip id={h.item.topic_id} title={h.topic_title} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const ENTITY: Record<string, string> = { "southborough-k8": "Southborough K-8", regional: "Algonquin Regional" };

/** School budget lines found by searchBudgetLines. */
export function BudgetLineHits({ lines }: { lines: BudgetLineHit[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
      <table className="w-full text-sm">
        <thead className="border-b border-stone-200 text-left text-xs text-stone-500">
          <tr><th className="px-3 py-2 font-medium">Line</th><th className="px-3 py-2 font-medium">District</th>
            <th className="px-3 py-2 text-right font-medium">Year</th><th className="px-3 py-2 text-right font-medium">Amount</th>
            <th className="px-3 py-2 text-right font-medium">Year before</th></tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {lines.map((l, i) => (
            <tr key={i}>
              <td className="px-3 py-1.5">
                <Link href={citeHref({ url: l.doc_url })} className="text-stone-900 hover:underline">{l.description.toLowerCase()}</Link>
                <span className="block text-xs text-stone-500">{l.function_name.toLowerCase()}{l.location ? ` · ${l.location}` : ""}</span>
              </td>
              <td className="px-3 py-1.5 text-stone-600">{ENTITY[l.entity] ?? l.entity}</td>
              <td className="px-3 py-1.5 text-right text-stone-600">FY{String(l.fiscal_year).slice(2)} <span className="text-xs text-stone-400">{l.basis}</span></td>
              <td className="px-3 py-1.5 text-right font-medium tabular-nums">{usd(l.value)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums text-stone-500">{l.prev_value === null ? "—" : usd(l.prev_value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Search the whole site for X" under a section search. */
export function WholeSiteLink({ q }: { q: string }) {
  return (
    <p className="text-sm">
      <Link href={searchHref({ q })} className="text-[var(--brand)] hover:underline">Search the whole site for “{q}” →</Link>
    </p>
  );
}
