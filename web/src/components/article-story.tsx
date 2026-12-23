/**
 * How a Town Meeting article reads, wherever it is listed (docs/visual-language.md §15): on the left what it is and what
 * it comes down to, on the right how it came out, with each board's advice as one mark. Used by /town-meeting, the
 * Town Meeting's own meeting page, /town-meeting/votes, topic and board pages.
 */
import Link from "next/link";
import type { Area } from "@/lib/areas";
import { ACTION, KIND_LABEL, POSITION, type Position } from "@/lib/town-meeting";
import { articleHref, moneyText, type RecordRow, type Result, RESULT_LABEL, resultOf, threshold } from "@/lib/town-record-shared";
import { STATUS, type StatusKind } from "@/lib/visual";
import { More } from "./more";
import { fmtDate, usd } from "./ui";
import { AreaMark, BodyIcon, Icon, StatusPill } from "./visual";

export const RESULT_KIND: Record<Result, StatusKind> = { passed: "done", failed: "urgent", postponed: "quiet", unknown: "open" };

export function ResultPill({ r, className = "" }: { r: Pick<RecordRow, "action">; className?: string }) {
  const res = r.action ? ACTION[r.action].result : "unknown";
  return <StatusPill kind={RESULT_KIND[res]} icon={res === "failed" ? "X" : undefined} className={className}>{r.action ? ACTION[r.action].label : "No result yet"}</StatusPill>;
}

/** A board's advice as a round mark: green check for, red cross against, a hollow ring when it gave none in print. */
export function AdviceMark({ position, size = 18 }: { position: Position | null; size?: number }) {
  const solid = position === "support" ? STATUS.done.color : position === "not_support" ? STATUS.urgent.color : null;
  return (
    <span aria-hidden className={`inline-grid shrink-0 place-items-center rounded-full ${solid ? "text-white" : "border border-dashed border-stone-400 text-stone-500"}`}
      style={{ width: size, height: size, background: solid ?? "transparent" }}>
      <Icon name={position ? POSITION[position].glyph : "Minus"} size={Math.round(size * 0.65)} strokeWidth={2.75} />
    </span>
  );
}

export const SAYS: Record<Position, string> = {
  support: "backed it", not_support: "opposed it", at_town_meeting: "left it to the meeting", no_position: "took no position", deferred: "deferred", other: "gave a mixed answer",
};

/** One board on one line: its mark, its name, what it said and the count. */
export function Advice({ slug, name, position, votes }: { slug: string; name: string; position: Position | null; votes?: string | null }) {
  return (
    <span className="flex items-center gap-1.5">
      <AdviceMark position={position} />
      <span className="inline-flex items-center gap-1 text-stone-800"><BodyIcon slug={slug} size={14} className="text-stone-400" />{name}</span>
      <span className="text-stone-500">{position ? SAYS[position] : "advice not printed"}{votes && (position === "support" || position === "not_support") ? <span className="tabular-nums"> {votes.replace(/-0$/, "")}</span> : null}</span>
    </span>
  );
}

/** A counted vote as one bar, yes from the left and no from the right, with the line it had to clear. */
export function VoteBar({ yes, no, threshold: t = null, slim = false, setAside = false }: { yes: number; no: number; threshold?: string | null; slim?: boolean; /** The count was on postponing the article, not on the article. */ setAside?: boolean }) {
  const total = yes + no;
  if (!total) return null;
  const { share, need } = threshold({ yes, no, threshold: t });
  const n = (v: number) => v.toLocaleString("en-US");
  return (
    <div role="img" aria-label={`${setAside ? "On setting it aside: " : ""}${n(yes)} yes, ${n(no)} no; ${n(need)} needed`}>
      {setAside && <p aria-hidden className={`mb-1 text-stone-600 ${slim ? "text-xs" : "text-sm"}`}>The vote to set it aside:</p>}
      <div className={`relative flex gap-0.5 ${slim ? "h-2" : "h-3.5"}`}>
        <span className="rounded-l" style={{ width: `${(yes / total) * 100}%`, background: STATUS.done.color }} />
        <span className="flex-1 rounded-r" style={{ background: STATUS.urgent.color }} />
        <span className="absolute -inset-y-1 w-0.5 bg-stone-900" style={{ left: `calc(${share * 100}% - 1px)` }} />
      </div>
      <div aria-hidden className={`mt-1 flex justify-between gap-2 tabular-nums text-stone-600 ${slim ? "text-xs" : "text-sm"}`}>
        <span><strong className="font-semibold text-stone-900">{n(yes)}</strong> yes</span>
        <span className="text-stone-500">{n(need)} needed{share !== 0.5 ? ` (${t!.replace("_", " ")})` : ""}</span>
        <span><strong className="font-semibold text-stone-900">{n(no)}</strong> no</span>
      </div>
    </div>
  );
}

/** Whole dollars: a warrant figure is looked up as printed. */
export const dollars = (v: number) => (v >= 1e6 && v % 1e5 === 0 ? usd(v) : `$${Math.round(v).toLocaleString("en-US")}`);

export function Money({ r }: { r: RecordRow }) {
  const m = moneyText(r)[0];
  if (!m) return null;
  return (
    <p className="flex items-start gap-1.5">
      <Icon name="Banknote" size={15} className="mt-0.5 w-[18px] text-[var(--brand)]" />
      <span><strong className="font-semibold tabular-nums text-stone-900">{dollars(m.amount)}</strong> <span className="text-stone-600">{m.words}{m.from && `, ${m.from}`}</span></span>
    </p>
  );
}

/** One article at full size. The title opens its page. */
export function ArticleStory({ r, area, before = false, anchor = false }: { r: RecordRow; area?: Area; before?: boolean; /** Give it the id older links use on a meeting page. */ anchor?: boolean }) {
  const kind = KIND_LABEL[r.kind] ?? KIND_LABEL.other;
  return (
    <article id={anchor ? `art-${r.num}` : undefined} className="grid scroll-mt-28 gap-x-8 gap-y-3 px-4 py-4 md:px-5 lg:grid-cols-[minmax(0,1fr)_19rem] [&>*]:min-w-0">
      <div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-stone-600">
          {area && <AreaMark area={area} size={20} />}
          <span>Article {r.num}</span>
          <span className="font-normal text-stone-500">{kind.label}{r.petition && r.kind !== "citizen_petition" ? " · Citizen petition" : ""}</span>
        </p>
        <h3 className="mt-1 font-display text-lg font-semibold leading-snug text-[var(--brand-ink)]">
          <Link href={articleHref(r)} className="hover:underline">{r.title}</Link>
        </h3>
        {r.bottom_line && <p className="mt-1 text-sm leading-relaxed text-stone-700">{r.bottom_line}</p>}
      </div>
      <div className="space-y-1.5 text-sm leading-snug">
        {!before && <div className="mb-2"><ResultPill r={r} />{r.yes != null && r.no != null && <div className="mt-2 max-w-xs"><VoteBar yes={r.yes} no={r.no} threshold={r.threshold} slim setAside={resultOf(r) === "postponed"} /></div>}</div>}
        <Advice slug="select-board" name="Select Board" position={r.select_board} votes={r.sb_votes} />
        <Advice slug="advisory" name="Advisory" position={r.advisory} votes={r.adv_votes} />
        <Money r={r} />
      </div>
    </article>
  );
}

/** Both boards' marks side by side, for a one-line row. */
function Marks({ r }: { r: RecordRow }) {
  const say = (name: string, p: Position | null) => `${name} ${p ? SAYS[p] : "advice not printed"}`;
  const label = `${say("Select Board", r.select_board)}; ${say("Advisory", r.advisory)}`;
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex shrink-0 items-center gap-2 text-stone-400">
      <span className="inline-flex items-center gap-1"><BodyIcon slug="select-board" size={14} className="" /><AdviceMark position={r.select_board} size={16} /></span>
      <span className="inline-flex items-center gap-1"><BodyIcon slug="advisory" size={14} className="" /><AdviceMark position={r.advisory} size={16} /></span>
    </span>
  );
}

/** One article on one line: number or date, title, bottom line, the boards' marks and the result. */
export function ArticleLine({ r, dated = false, before = false, anchor = false, here = false }: { r: RecordRow; /** This is the page being read. */ here?: boolean; /** Say which Town Meeting, where the list mixes them. */ dated?: boolean; before?: boolean; anchor?: boolean }) {
  const m = moneyText(r)[0];
  return (
    <li id={anchor ? `art-${r.num}` : undefined} className="relative grid scroll-mt-28 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5 px-4 py-2.5 text-sm hover:bg-stone-50 md:px-5" aria-current={here ? "page" : undefined}>
      <div className="min-w-0">
        <p className="leading-snug">
          <Link href={articleHref(r)} className="font-medium text-stone-900 after:absolute after:inset-0 hover:underline">{r.title}</Link>
          <span className="whitespace-nowrap text-xs text-stone-500"> · {dated ? `${fmtDate(r.meeting_date, { month: "short", year: "numeric" })}, ` : ""}Art. {r.num}{m ? ` · ${dollars(m.amount)}` : ""}{here ? " · this article" : ""}</span>
        </p>
        {r.bottom_line && <p className="mt-0.5 line-clamp-2 text-stone-600 sm:line-clamp-1">{r.bottom_line}</p>}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 max-sm:flex-col max-sm:items-end">
        <Marks r={r} />
        {!before && <ResultPill r={r} className="sm:min-w-[8.5rem] sm:justify-center" />}
      </div>
    </li>
  );
}

/** A heading band inside a meeting's card, then its articles. */
export function ArticleGroup({ title, n, children }: { title: string; n: number; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="border-t border-stone-200 first-of-type:border-t-0">
      <h3 className="bg-stone-50 px-4 py-1.5 text-sm font-semibold text-stone-700 md:px-5">{title} <span className="font-normal text-stone-500">{n}</span></h3>
      {children}
    </section>
  );
}

/** Housekeeping and consent articles: one line each, folded in Simple. */
export function RoutineArticles({ rows, open, anchor }: { rows: RecordRow[]; open: boolean; anchor?: boolean }) {
  const list = <ul className="divide-y divide-stone-100">{rows.map((r) => <ArticleLine key={r.num} r={r} anchor={anchor} />)}</ul>;
  if (open) return <ArticleGroup title="Routine and consent" n={rows.length}>{list}</ArticleGroup>;
  return (
    <More count={rows.length} noun="" label={`${rows.length} routine article${rows.length === 1 ? "" : "s"}`} className="!mt-0 border-t border-stone-200 px-4 py-2 md:px-5">
      <div className="-mx-4 border-t border-stone-100 md:-mx-5">{list}</div>
    </More>
  );
}

/** A meeting's or a group's results as one bar: passed, set aside, failed. */
export function ResultBar({ counts, className = "h-2.5" }: { counts: Record<Result, number>; className?: string }) {
  const order: Result[] = ["passed", "postponed", "failed", "unknown"];
  const say = order.filter((k) => counts[k]).map((k) => `${counts[k]} ${RESULT_LABEL[k].toLowerCase()}`).join(", ");
  return (
    <span role="img" aria-label={say} title={say} className={`flex gap-0.5 overflow-hidden rounded ${className}`}>
      {order.filter((k) => counts[k]).map((k) => <span key={k} style={{ flexGrow: counts[k], flexBasis: 0, minWidth: 3, background: STATUS[RESULT_KIND[k]].color }} />)}
    </span>
  );
}

export const countResults = (rows: RecordRow[]): Record<Result, number> => {
  const t: Record<Result, number> = { passed: 0, failed: 0, postponed: 0, unknown: 0 };
  for (const r of rows) t[resultOf(r)]++;
  return t;
};

/** The voting pages as one family, the same row on each. */
export function RecordTabs({ at }: { at: "articles" | "votes" | "elections" | null }) {
  const tabs = [
    { key: "articles", href: "/town-meeting", label: "Town Meeting articles", short: "Articles", icon: "Landmark" },
    { key: "votes", href: "/town-meeting/votes", label: "How the town votes", short: "How we vote", icon: "Scale" },
    { key: "elections", href: "/elections", label: "Town elections", short: "Elections", icon: "Vote" },
  ] as const;
  return (
    <nav aria-label="Voting record" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={at === t.key ? "page" : undefined}
          className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-sm transition-colors ${at === t.key
            ? "border-[var(--brand)] bg-[var(--brand)]/5 font-semibold text-[var(--brand)]" : "border-stone-200 bg-white text-stone-700 hover:border-stone-400"}`}>
          <Icon name={t.icon} size={15} className="text-[var(--brand)]" /><span className="max-sm:hidden">{t.label}</span><span className="sm:hidden">{t.short}</span>
        </Link>
      ))}
    </nav>
  );
}

export const AiNote = () => (
  <p className="text-xs leading-relaxed text-stone-500">
    Titles, summaries and the points for and against were written by AI from the warrant, the Town Clerk&apos;s minutes, the Advisory report and
    the recording; they may contain errors.
  </p>
);
