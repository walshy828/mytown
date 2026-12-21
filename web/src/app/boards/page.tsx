import Link from "next/link";
import { Suspense } from "react";
import { SeatGrid, SeatLegend } from "@/components/seats";
import { Empty, fmtDate, Loading } from "@/components/ui";
import { AreaMark, BodyIcon, Icon, StatusPill } from "@/components/visual";
import { Help } from "@/components/help";
import {
  AREAS, getBoardDefsLive, getMeetingDates, getRosterSeats, KIND_LABEL, POWERS_LABEL, selectionOf, type BoardDef, type RosterSeat, type Selection,
} from "@/lib/boards";
import { SelectionTag } from "@/components/boards";
import { MentionRow } from "@/components/board-mentions";
import { FollowBoard } from "@/components/my-boards";
import { countMentions, getBoardMentions, noSignYet } from "@/lib/mentions";
import { getMyBoards } from "@/lib/view";

export const metadata = { title: "Boards and committees" };

type Filter = "all" | "elected" | "appointed" | "ad_hoc";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" }, { id: "elected", label: "Elected" }, { id: "appointed", label: "Appointed" }, { id: "ad_hoc", label: "Ad hoc" },
];

export default function BoardsPage({ searchParams }: PageProps<"/boards">) {
  return (
    <div className="space-y-10">
      <header className="max-w-3xl">
        <p className="text-sm font-medium uppercase tracking-[0.16em] text-[var(--accent)]">Your government</p>
        <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight text-[var(--brand-ink)]">Boards and committees</h1>
        <p className="mt-3 text-lg leading-relaxed text-stone-600">
          Every board, committee, commission and elected office: how its members get their seats, why it exists, whether it decides
          things or recommends them, and when it meets. Open one for its charge, its members over time and what it has done.
        </p>
      </header>
      <Suspense fallback={<Loading />}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function List({ searchParams }: { searchParams: PageProps<"/boards">["searchParams"] }) {
  const sp = await searchParams;
  const filter = (FILTERS.find((f) => f.id === sp.show)?.id ?? "all") as Filter;
  const defs = await getBoardDefsLive();
  if (!defs.length) return <Empty>The board list appears once it has been built (towndigest.board_profiles --build).</Empty>;
  const [{ as_of, seats }, dates, mine] = await Promise.all([getRosterSeats(), getMeetingDates(), getMyBoards()]);
  const today = new Date().toISOString().slice(0, 10);
  const rows = defs.map((d) => {
    const s = seats.filter((x) => d.roster_names.includes(x.board_name));
    const sel = selectionOf(d, s);
    const m = d.meeting_boards.map((b) => dates.get(b)).filter(Boolean);
    const last = m.map((x) => x!.last).filter(Boolean).sort().at(-1) ?? null;
    const next = m.map((x) => x!.next).filter(Boolean).sort()[0] ?? null;
    return { d, s, sel, last, next, perYear: m.reduce((a, x) => a + x!.n, 0) };
  });
  const keep = rows.filter(({ d, sel }) =>
    filter === "all" || (filter === "elected" && sel.key === "elected")
    || (filter === "appointed" && ["appointed", "mixed"].includes(sel.key))
    || (filter === "ad_hoc" && d.charter?.kind === "ad_hoc"));
  const count = (f: Filter) => f === "all" ? rows.length : f === "elected" ? rows.filter((r) => r.sel.key === "elected").length
    : f === "appointed" ? rows.filter((r) => ["appointed", "mixed"].includes(r.sel.key)).length : rows.filter((r) => r.d.charter?.kind === "ad_hoc").length;
  const elected = rows.filter((r) => r.sel.key === "elected").length;
  const open = seats.filter((s) => s.vacant).length;

  return (
    <>
      <MyBoards defs={defs.filter((d) => mine.includes(d.slug))} mine={mine} dates={dates} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Show" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Link key={f.id} href={f.id === "all" ? "/boards" : `/boards?show=${f.id}`} scroll={false}
              className={`rounded-full border px-3 py-1 text-sm ${filter === f.id ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-200 bg-white text-stone-700 hover:border-stone-300"}`}>
              {f.label} <span className="tabular-nums opacity-70">{count(f.id)}</span>
            </Link>
          ))}
        </nav>
        <p className="text-sm text-stone-500">
          {elected} elected · {rows.length - elected} appointed or other · {open} open seats on the Town Clerk&rsquo;s list{as_of ? ` of ${fmtDate(as_of, { month: "short", day: "numeric", year: "numeric" })}` : ""}
          {" · "}<Link href="/who-serves" className="text-[var(--brand)] hover:underline">Every seat and term</Link>
        </p>
      </div>
      {AREAS.map((a) => {
        // Busiest boards first (meetings in the last year, elected ones ahead on a tie); subcommittees right under their parent.
        const inArea = keep.filter((r) => r.d.area === a.id);
        const rank = (r: (typeof rows)[number]) => r.perYear * 10 + (r.sel.key === "elected" ? 5 : 0);
        const tops = inArea.filter((r) => !r.d.parent || !inArea.some((x) => x.d.slug === r.d.parent)).sort((x, y) => rank(y) - rank(x) || x.d.name.localeCompare(y.d.name));
        const group = tops.flatMap((t) => [t, ...inArea.filter((r) => r.d.parent === t.d.slug)]);
        if (!group.length) return null;
        return (
          <section key={a.id} aria-labelledby={`area-${a.id}`}>
            <h2 id={`area-${a.id}`} className="flex items-center gap-2 font-display text-2xl font-semibold text-stone-900">
              <AreaMark area={{ area_id: a.id, title: a.title }} size={26} />{a.title}
            </h2>
            <p className="mt-0.5 mb-3 text-sm text-stone-500">{a.sub}</p>
            <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white">
              {group.map((r) => <Row key={r.d.slug} {...r} today={today} />)}
            </ul>
          </section>
        );
      })}
      <SeatLegend />
    </>
  );
}

function Row({ d, s, sel, last, next, today }: { d: BoardDef; s: RosterSeat[]; sel: Selection; last: string | null; next: string | null; today: string; perYear?: number }) {
  const c = d.charter;
  const open = s.filter((x) => x.vacant).length;
  const short = (x: string) => fmtDate(x, { month: "short", day: "numeric", year: "numeric" });
  return (
    <li className={`grid gap-x-6 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto] ${d.parent ? "md:pl-10" : ""}`}>
      <div className="min-w-0">
        <Link href={`/boards/${d.slug}`} className="group flex items-center gap-2 font-medium text-stone-900">
          <BodyIcon slug={d.slug} name={d.name} size={17} />
          <span className="group-hover:text-[var(--brand)] group-hover:underline">{d.name}</span>
          {c?.kind === "ad_hoc" && <StatusPill kind="active" icon="Hourglass">Ad hoc</StatusPill>}
          {c?.kind && ["regional", "state", "subcommittee", "joint"].includes(c.kind) && <span className="text-xs text-stone-500">{KIND_LABEL[c.kind].split(" (")[0]}</span>}
        </Link>
        {c?.charge && <p className="mt-0.5 line-clamp-2 text-sm text-stone-600">{c.charge}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          <SelectionTag s={sel} />
          {c && (
            <Help label={POWERS_LABEL[c.powers].means} trigger={
              <span className="inline-flex items-center gap-1 text-xs text-stone-600"><Icon name="Gavel" size={13} className="text-[var(--brand)]" />{POWERS_LABEL[c.powers].word}</span>
            }>{POWERS_LABEL[c.powers].means}</Help>
          )}
        </div>
      </div>
      <div className="text-sm text-stone-600">
        {next ? <p className="flex items-center gap-1"><Icon name="CalendarDays" size={14} className="text-[var(--brand)]" />Next: {short(next)}</p>
          : last ? <p className="flex items-center gap-1 text-stone-500"><Icon name="History" size={14} />Last met {short(last)}</p>
          : <p className="text-stone-400">No meetings on record</p>}
      </div>
      <div className="flex items-center gap-2 md:justify-end">
        {s.length > 0 && <SeatGrid seats={s} today={today} size={14} align="right" />}
        {open > 0 && <StatusPill kind="open">{open} open</StatusPill>}
      </div>
    </li>
  );
}

/**
 * "My boards": the boards this reader follows (cookie, no account), each with what other boards' meetings said about it
 * lately: coming up on their agendas, asks with no sign yet that this board took them up, the rest of the last 30 days.
 */
async function MyBoards({ defs, mine, dates }: { defs: BoardDef[]; mine: string[]; dates: Awaited<ReturnType<typeof getMeetingDates>> }) {
  if (!defs.length) {
    return (
      <section aria-label="My boards" className="rounded-2xl border border-dashed border-stone-300 bg-white px-5 py-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--brand)]"><Icon name="Pin" size={18} />My boards</h2>
        <p className="mt-1 max-w-3xl text-sm text-stone-600">
          Serve on a board or follow one? Open its page and press <b>Add to My boards</b>. It will show here with every time another
          board&rsquo;s meeting named it: questions, requests, things waiting on it. Kept in this browser only, no account.
        </p>
      </section>
    );
  }
  const today = new Date().toISOString().slice(0, 10);
  const month = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const all = await Promise.all(defs.map((d) => getBoardMentions(d.slug)));
  return (
    <section aria-label="My boards" className="rounded-2xl border border-stone-200 bg-white px-5 py-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--brand)]"><Icon name="Pin" size={18} />My boards</h2>
      <p className="mt-0.5 text-sm text-stone-500">What other boards&rsquo; meetings said about the boards you follow. Kept in this browser only.</p>
      <div className="mt-3 grid gap-5 lg:grid-cols-2">
        {defs.map((d, i) => {
          const list = all[i];
          const coming = list.filter((m) => m.date >= today);
          const waiting = list.filter((m) => noSignYet(m, today, 90));
          const recent = list.filter((m) => m.date < today && m.date >= month && !waiting.includes(m));
          const rows = [...coming, ...waiting, ...recent].slice(0, 4);
          const c = countMentions(list, today, 30);
          const next = d.meeting_boards.map((b) => dates.get(b)?.next).filter(Boolean).sort()[0];
          return (
            <div key={d.slug} className="rounded-xl border border-stone-100 bg-stone-50/50 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/boards/${d.slug}#mentioned`} className="inline-flex items-center gap-2 font-semibold text-stone-900 hover:underline">
                  <BodyIcon slug={d.slug} name={d.name} size={18} />{d.name}
                </Link>
                <FollowBoard slug={d.slug} picked={mine} small />
              </div>
              <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-stone-600">
                <span>Last 30 days: <b className="tabular-nums">{c.total}</b> {c.total === 1 ? "mention" : "mentions"}</span>
                {waiting.length > 0 && <StatusPill kind="attention">{waiting.length} asked in the last 90 days, no sign yet</StatusPill>}
                {coming.length > 0 && <span>{coming.length} on other boards&rsquo; coming agendas</span>}
                <span>{next ? <>Next meeting {fmtDate(next, { month: "short", day: "numeric" })}</> : "No meeting posted"}</span>
              </p>
              {rows.length > 0 ? (
                <ul className="mt-1 divide-y divide-stone-100">{rows.map((m) => <MentionRow key={m.id} m={m} today={today} compact />)}</ul>
              ) : <p className="mt-2 text-sm text-stone-500">No other board has named it in the last 30 days.</p>}
              {list.length > rows.length && (
                <Link href={`/boards/${d.slug}#mentioned`} className="mt-1 inline-block text-xs text-[var(--brand)] hover:underline">All {list.length} mentions →</Link>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
