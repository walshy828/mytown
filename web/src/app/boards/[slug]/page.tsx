import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SelectionTag } from "@/components/boards";
import { MentionsSection } from "@/components/board-mentions";
import { FollowBoard } from "@/components/my-boards";
import { Help } from "@/components/help";
import { OpenGaps } from "@/components/open-gaps";
import { NewTag, WrittenNote } from "@/components/written-note";
import { SeatGrid, SeatLegend, seatState } from "@/components/seats";
import { SectionNav } from "@/components/section-nav";
import { Empty, fmtDate, Loading, Section } from "@/components/ui";
import { AreaMark, BodyIcon, Icon, StatusPill } from "@/components/visual";
import {
  AREAS, BASIS_LABEL, bodyWords, getBoardActivity, getBoardDef, getBoardDefLive, getBoardDefs, getRosterSeats, KIND_LABEL, POWERS_LABEL,
  selectionOf, seatSources, serviceHistory, type BoardDef, type Charter, type Cite, type Outcome,
} from "@/lib/boards";
import { getGaps } from "@/lib/gaps";
import { getReferrals, type BodyCount, type Referrals } from "@/lib/links";
import { getRosters, plainName } from "@/lib/government";
import { displayName, getBodyHistory } from "@/lib/history";
import { seatName } from "@/lib/roster";
import { getBoardMentions } from "@/lib/mentions";
import { getMyBoards, getView } from "@/lib/view";
import type { IconName } from "@/lib/visual";

export async function generateMetadata({ params }: PageProps<"/boards/[slug]">): Promise<Metadata> {
  const d = getBoardDef((await params).slug);
  return { title: d ? `${d.name} · Boards and committees` : "Boards and committees" };
}

export default function BoardPage({ params }: PageProps<"/boards/[slug]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Board params={params} />
    </Suspense>
  );
}

const longDate = (d: string) => fmtDate(d, { month: "short", day: "numeric", year: "numeric" });
const OUTCOME: Record<string, { icon: IconName; word: string }> = {
  decided: { icon: "Gavel", word: "Decided" }, recommended: { icon: "ArrowRight", word: "Recommended" },
  referred: { icon: "ChevronRight", word: "Sent on" }, completed: { icon: "Check", word: "Finished" },
  started: { icon: "Play", word: "Started" }, changed: { icon: "History", word: "Changed" },
};

/** mi:<meeting>:<item> → the meeting page at that item; doc:<id>:<page> → the in-site reader. */
function refHref(ref: string): string {
  const [k, a, b] = ref.split(":");
  return k === "mi" ? `/meetings/${a}?item=${b}` : `/documents/${a}?page=${b}`;
}

async function Board({ params }: { params: PageProps<"/boards/[slug]">["params"] }) {
  const { slug } = await params;
  const d = await getBoardDefLive(slug);
  if (!d) notFound();
  const [view, { as_of, seats: all }, act, rosters, gaps, refs, mentions, mine] = await Promise.all([
    getView(), getRosterSeats(), getBoardActivity(slug), getRosters(), getGaps({ who: slug }), getReferrals(slug),
    getBoardMentions(slug), getMyBoards(),
  ]);
  const research = view === "research";
  const seats = all.filter((s) => d.roster_names.includes(s.board_name));
  const sel = selectionOf(d, seats);
  const c = d.charter, p = d.profile;
  const today = new Date().toISOString().slice(0, 10);
  const area = AREAS.find((a) => a.id === d.area);
  const parent = d.parent ? getBoardDef(d.parent) : null;
  const subs = getBoardDefs().filter((x) => x.parent === d.slug);
  const pageRoster = d.meeting_boards.map((b) => rosters.get(b)).find(Boolean);
  const hist = d.history ? getBodyHistory(d.history) : null;
  const service = serviceHistory(d, seats, as_of ? +as_of.slice(0, 4) : null);
  const open = seats.filter((s) => s.vacant).length;

  const nav = [
    { id: "why", label: "Why it exists" }, { id: "practice", label: "What it does" },
    ...(p?.outcomes.length ? [{ id: "outcomes", label: "Major outcomes" }] : []),
    ...(mentions.length ? [{ id: "mentioned", label: "Mentioned elsewhere" }] : []),
    ...(refs.incoming.length || refs.outgoing.length ? [{ id: "works-with", label: "Works with" }] : []),
    { id: "meetings", label: "Meetings" }, { id: "members", label: "Who serves" },
  ];

  return (
    <div className="space-y-10">
      <header className="max-w-4xl">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Link href="/boards" className="text-[var(--brand)] hover:underline">← Boards and committees</Link>
          {area && <span className="inline-flex items-center gap-1.5 text-stone-500"><AreaMark area={{ area_id: area.id, title: area.title }} size={18} />{area.title}</span>}
          {parent && <span className="text-stone-500">· Part of <Link href={`/boards/${parent.slug}`} className="text-[var(--brand)] hover:underline">{parent.name}</Link></span>}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <h1 className="flex items-center gap-3 font-display text-3xl font-semibold tracking-tight text-stone-900 md:text-4xl">
            <BodyIcon slug={d.slug} name={d.name} size={30} />{d.name}
          </h1>
          <FollowBoard slug={d.slug} picked={mine} />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
          <SelectionTag s={sel} size={15} />
          {c?.kind && <span className="inline-flex items-center gap-1 text-xs text-stone-600"><Icon name="Milestone" size={15} className="text-[var(--brand)]" />{KIND_LABEL[c.kind]}</span>}
          {c && (
            <Help label={POWERS_LABEL[c.powers].means} trigger={
              <span className="inline-flex items-center gap-1 text-xs text-stone-600"><Icon name="Gavel" size={15} className="text-[var(--brand)]" />{POWERS_LABEL[c.powers].word}</span>
            }>{POWERS_LABEL[c.powers].means}</Help>
          )}
          {seats.length > 0 && <span className="inline-flex items-center gap-2"><SeatGrid seats={seats} today={today} size={16} />{open > 0 && <StatusPill kind="open">{open} open</StatusPill>}</span>}
        </div>
        {(c?.charge || p?.summary) && <p className="mt-4 max-w-3xl text-lg leading-relaxed text-stone-800">{c?.charge ?? p?.summary}</p>}
      </header>

      <SectionNav items={nav} />

      {gaps.length > 0 && (
        <Section title="Questions the record doesn't answer yet">
          <OpenGaps gaps={gaps} showWho={false} research={research} />
        </Section>
      )}

      <Why d={d} c={c} sel={sel.label} seats={seats.length} subs={subs} />
      <Practice d={d} act={act} research={research} />
      {p && p.outcomes.length > 0 && <Outcomes outcomes={p.outcomes} />}
      {mentions.length > 0 && (
        <Section id="mentioned" title="Mentioned elsewhere">
          <MentionsSection mentions={mentions} today={today} research={research} />
        </Section>
      )}
      <WorksWith refs={refs} />
      <Meetings d={d} act={act} since={d.profile?.by !== "human" ? d.profile?.as_of : undefined} />

      <Section id="members" title="Who serves">
        {seats.length > 0 ? (
          <>
            <p className="-mt-1 mb-3 max-w-3xl text-sm text-stone-500">
              From the Town Clerk&rsquo;s list of board members{as_of ? ` (${longDate(as_of)})` : ""}.
              {seatSources(seats).length > 0 && <> Seats: {seatSources(seats).map((x) => `${x.n} ${x.label.toLowerCase()}`).join(", ")}.</>}
            </p>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {seats.map((s, i) => {
                const st = seatState(s, today);
                const email = pageRoster?.members.find((m) => plainName(m.name).toLowerCase().includes((s.last_name ?? "~").toLowerCase()))?.email;
                return (
                  <li key={i} className={`rounded-xl border px-4 py-2.5 ${s.vacant ? "border-dashed border-[var(--status-open)] bg-white" : "border-stone-200 bg-white"}`}>
                    <p className="font-medium text-stone-900">{s.vacant ? <StatusPill kind="open">Open seat</StatusPill> : seatName(s)}</p>
                    <p className="text-sm text-stone-500">{[s.role, s.title].filter(Boolean).join(" · ") || "Member"}</p>
                    <p className="text-xs text-stone-500">
                      {st === "ex_officio" ? "Ex officio, no set term" : s.term_end ? (st === "soon" || st === "past"
                        ? <StatusPill kind="attention">{st === "past" ? "Term ended" : "Term ends"} {longDate(s.term_end)}</StatusPill>
                        : `Term ends ${longDate(s.term_end)}`) : "No term listed"}
                    </p>
                    {email && <a href={`mailto:${email}`} className="text-xs text-[var(--brand)] hover:underline">{email}</a>}
                  </li>
                );
              })}
            </ul>
            <SeatLegend className="mt-3" />
            {open > 0 && <p className="mt-2 text-sm"><Link href="/involved" className="text-[var(--brand)] hover:underline">How to apply for an open seat →</Link></p>}
          </>
        ) : <Empty>This body isn&rsquo;t on the Town Clerk&rsquo;s list of board members.</Empty>}
        {pageRoster?.group_email && <p className="mt-2 text-sm text-stone-600">Write to the whole board: <a href={`mailto:${pageRoster.group_email}`} className="text-[var(--brand)] hover:underline">{pageRoster.group_email}</a></p>}
        {service.rows.length > 1 && service.years.length > 1 && <ServiceGrid service={service} research={research} />}
      </Section>

      <Section title="More about it">
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {hist && <li><Link href={`/government/${d.history}`} className="text-[var(--brand)] hover:underline">{displayName(hist)}: annual reports {hist.years[0]}–{hist.years.at(-1)}, promises kept →</Link></li>}
          {d.meeting_boards.length > 0 && <li><Link href={`/meetings?board=${d.meeting_boards[0]}`} className="text-[var(--brand)] hover:underline">Every meeting, with agendas, minutes and video →</Link></li>}
          <li><Link href="/who-serves" className="text-[var(--brand)] hover:underline">Every board&rsquo;s seats and terms →</Link></li>
        </ul>
        {(c || p) && (
          <p className="mt-3 text-xs text-stone-500">
            {c && <>The charter section was {c.by === "human" ? "written by an editor" : "drafted by AI from the cited pages and checked against them"}{c.as_of ? ` (${longDate(c.as_of)})` : ""}. </>}
            {p && <>What it does and its outcomes were {p.by === "human" ? "written by an editor" : "summarized by AI from its meeting summaries and annual reports"}; each outcome links to its source.</>}
          </p>
        )}
      </Section>
    </div>
  );
}

function CiteLinks({ cites, field }: { cites: Cite[]; field: string | string[] }) {
  const fields = typeof field === "string" ? [field] : field;
  // Numbered as in the Sources list beside it.
  const cs = cites.map((x, n) => ({ x, n: n + 1 })).filter(({ x }) => fields.some((f) => x.supports.includes(f)));
  if (!cs.length) return null;
  return (
    <span className="ml-1 inline-flex flex-wrap gap-1 align-baseline">
      {cs.map(({ x, n: i }) => (
        <Help key={i} label={x.label} trigger={
          <a href={x.href} className="text-[11px] font-medium text-[var(--brand)] hover:underline">[{i}]</a>
        }>
          <span className="block font-medium">{x.label}</span>
          {x.quote && <span className="mt-1 block italic">&ldquo;{x.quote}&rdquo;</span>}
        </Help>
      ))}
    </span>
  );
}

function Fact({ icon, label, children }: { icon: IconName; label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1.5rem_8.5rem_1fr] items-baseline gap-x-2 py-2 text-sm">
      <Icon name={icon} size={15} className="translate-y-0.5 text-[var(--brand)]" />
      <dt className="font-medium text-stone-500">{label}</dt>
      <dd className="text-stone-800">{children}</dd>
    </div>
  );
}

function Why({ d, c, sel, seats, subs }: { d: BoardDef; c: Charter | null; sel: string; seats: number; subs: BoardDef[] }) {
  if (!c) {
    return (
      <Section id="why" title="Why it exists">
        <Empty>We haven&rsquo;t found this body&rsquo;s charge in the record yet.</Empty>
      </Section>
    );
  }
  const unknown = <span className="text-stone-400">The record we hold doesn&rsquo;t say</span>;
  return (
    <Section id="why" title="Why it exists">
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <dl className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white px-5">
          <Fact icon="ScrollText" label="Its charge">{c.charge ?? unknown}<CiteLinks cites={c.cites} field="charge" /></Fact>
          <Fact icon="Landmark" label="Set up by">
            {c.basis === "unknown" ? unknown : <>{BASIS_LABEL[c.basis]}{c.law ? `, ${c.law}` : ""}{c.established ? ` (${c.established})` : ""}</>}
            <CiteLinks cites={c.cites} field={["basis", "law", "established"]} />
          </Fact>
          <Fact icon="UserCheck" label="Members">
            {sel}{c.seats ? `; ${c.seats} seats` : seats ? `; ${seats} seats on the Town Clerk's list` : ""}{c.term_years ? `, ${c.term_years}-year terms` : ""}
            <CiteLinks cites={c.cites} field={["selection", "appointed_by", "seats", "term_years"]} />
          </Fact>
          <Fact icon="Gavel" label="Its power">
            <strong className="font-medium">{POWERS_LABEL[c.powers].word}.</strong> {POWERS_LABEL[c.powers].means}
            {c.decides?.length ? <span className="mt-1 block">Has the final say on: {c.decides.join("; ")}.</span> : null}
            {c.recommends_to?.length ? <span className="mt-1 block">Recommends to {c.recommends_to.map(bodyWords).join(" and ")}.</span> : null}
          </Fact>
          {c.kind === "ad_hoc" && <Fact icon="Hourglass" label="When it ends">{c.ends ?? unknown}<CiteLinks cites={c.cites} field="ends" /></Fact>}
          {subs.length > 0 && (
            <Fact icon="Users" label="Subcommittees">
              {subs.map((s, i) => <span key={s.slug}>{i > 0 && ", "}<Link href={`/boards/${s.slug}`} className="text-[var(--brand)] hover:underline">{s.name}</Link></span>)}
            </Fact>
          )}
        </dl>
        {c.cites.length > 0 && (
          <aside className="self-start rounded-2xl border border-stone-200 bg-[var(--paper)] p-4 text-sm">
            <p className="font-medium text-stone-900">Sources</p>
            <ol className="mt-2 list-decimal space-y-2 pl-5 text-stone-700">
              {c.cites.map((x, i) => (
                <li key={i}>
                  <a href={x.href} className="text-[var(--brand)] hover:underline">{x.label}</a>
                  {x.quote && <span className="mt-0.5 block text-xs italic text-stone-500">&ldquo;{x.quote}&rdquo;</span>}
                </li>
              ))}
            </ol>
          </aside>
        )}
      </div>
    </Section>
  );
}

function Practice({ d, act, research }: { d: BoardDef; act: Awaited<ReturnType<typeof getBoardActivity>>; research: boolean }) {
  const p = d.profile;
  const bars = [
    { label: "Voted on", n: act.voted, kind: "done" as const },
    { label: "Discussed", n: act.discussed, kind: "active" as const },
    { label: "Put off", n: act.deferred, kind: "attention" as const },
  ];
  const max = Math.max(1, ...bars.map((b) => b.n));
  return (
    <Section id="practice" title="What it does in practice">
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          {p ? (
            <>
              <p className="leading-relaxed text-stone-800">{p.summary}</p>
              <p className="flex gap-2 leading-relaxed text-stone-700"><Icon name="ArrowRight" size={16} className="mt-1 shrink-0 text-[var(--brand)]" />{p.pattern}</p>
              {p.focus.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">What it mostly talks about</p>
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">
                    {p.focus.map((f) => <li key={f} className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-sm text-stone-700">{f}</li>)}
                  </ul>
                </div>
              )}
              {p.good_to_know?.length ? (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Good to know</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-stone-700">{p.good_to_know.map((g, i) => <li key={i}>{g}</li>)}</ul>
                </div>
              ) : null}
            </>
          ) : <Empty>Not enough meetings summarized yet to say what it does in practice.</Empty>}
          {p && p.by !== "human" && (
            <WrittenNote what="This profile" date={p.as_of} noun="summarized meeting" href="#meetings"
              since={act.summarizedDates.filter((x) => x > p.as_of!).length} />
          )}
          {act.topics.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Topics it works on</p>
              <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {act.topics.map((t) => <li key={t.topic_id}><Link href={`/topics/${t.topic_id}`} className="text-[var(--brand)] hover:underline">{t.title}</Link> <span className="text-stone-400 tabular-nums">{t.n}</span></li>)}
              </ul>
            </div>
          )}
        </div>
        <aside className="self-start rounded-2xl border border-stone-200 bg-white p-4 text-sm">
          <p className="font-medium text-stone-900">From {act.summarized} summarized meeting{act.summarized === 1 ? "" : "s"}</p>
          <p className="text-xs text-stone-500">{act.items} agenda items{act.first ? ` since ${longDate(act.first)}` : ""}</p>
          <ul className="mt-3 space-y-2">
            {bars.map((b) => (
              <li key={b.label}>
                <span className="flex justify-between text-xs text-stone-600"><span>{b.label}</span><span className="tabular-nums">{b.n}</span></span>
                <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-stone-100">
                  <span className="block h-full rounded-full" style={{ width: `${(b.n / max) * 100}%`, background: `var(--status-${b.kind})` }} />
                </span>
              </li>
            ))}
          </ul>
          {act.elsewhere.length > 0 && (
            <div className="mt-4">
              <p className="font-medium text-stone-900">Decided by someone else</p>
              <p className="text-xs text-stone-500">Items it took up where another body has the final say</p>
              <ul className="mt-1.5 space-y-0.5 text-stone-700">
                {act.elsewhere.slice(0, research ? 6 : 4).map((e) => <li key={e.body} className="flex justify-between gap-2"><span>{e.body}</span><span className="tabular-nums text-stone-500">{e.n}</span></li>)}
              </ul>
            </div>
          )}
        </aside>
      </div>
      {act.votes.length > 0 && (
        <div className="mt-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Latest votes</p>
          <ul className="mt-1 divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white px-4">
            {act.votes.slice(0, research ? 12 : 6).map((v) => (
              <li key={`${v.meeting}-${v.idx}`} className="grid gap-x-4 py-2 text-sm sm:grid-cols-[6.5rem_1fr]">
                <span className="text-stone-500 tabular-nums">{longDate(v.date)}</span>
                <span>
                  <Link href={`/meetings/${v.meeting}?item=${v.idx}`} className="font-medium text-stone-900 hover:text-[var(--brand)] hover:underline">{v.title}</Link>
                  {(v.outcome || v.vote) && <span className="block text-stone-600">{[v.outcome, v.vote].filter(Boolean).join(" · ")}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

function Outcomes({ outcomes }: { outcomes: Outcome[] }) {
  const sorted = [...outcomes].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Section id="outcomes" title="Major outcomes">
      <ol className="relative space-y-4 border-l border-stone-200 pl-6">
        {sorted.map((o, i) => {
          const k = OUTCOME[o.kind] ?? OUTCOME.changed;
          const yearOnly = o.ref.startsWith("doc:") && o.date.endsWith("-12-31");
          return (
            <li key={i} className="relative">
              <span className="absolute -left-[2.05rem] top-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full border border-stone-200 bg-white">
                <Icon name={k.icon} size={13} className="text-[var(--brand)]" />
              </span>
              <p className="text-xs font-medium uppercase tracking-wide text-stone-500">{k.word} · {yearOnly ? `${o.date.slice(0, 4)} annual report` : longDate(o.date)}</p>
              <p className="mt-0.5 text-stone-800">{o.what} <Link href={refHref(o.ref)} className="whitespace-nowrap text-sm text-[var(--brand)] hover:underline">Source →</Link></p>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

/** Which bodies send matters here and where this one sends them on: read off summary items' decisions by rule. */
function WorksWith({ refs }: { refs: Referrals }) {
  if (!refs.incoming.length && !refs.outgoing.length) return null;
  const col = (title: string, icon: "ArrowRight" | "Network", rows: BodyCount[], none: string) => (
    <div>
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500"><Icon name={icon} size={13} />{title}</p>
      {rows.length ? (
        <ul className="mt-1 divide-y divide-stone-100">
          {rows.slice(0, 8).map((r) => (
            <li key={r.slug} className="py-1.5 text-sm">
              <span className="inline-flex items-center gap-1.5 font-medium text-stone-900">
                <BodyIcon slug={r.slug} name={r.name} size={15} />
                {r.href ? <Link href={r.href} className="text-[var(--brand)] hover:underline">{r.name}</Link> : r.name}
              </span>
              <span className="ml-2 text-stone-500 tabular-nums">{r.n} {r.n === 1 ? "item" : "items"}</span>
              <p className="text-xs text-stone-500">
                Latest: <Link href={`/meetings/${r.latest.meeting}${r.latest.item != null ? `?item=${r.latest.item}` : ""}`} className="hover:underline">
                  {r.latest.title || "meeting item"}</Link> · {longDate(r.latest.date)}
              </p>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-sm text-stone-500">{none}</p>}
    </div>
  );
  return (
    <Section id="works-with" title="Works with">
      <p className="-mt-1 mb-3 max-w-3xl text-sm text-stone-500">
        Where a meeting summary says the decision goes to another body. Counted from the summaries, not from any charter.
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        {col("Sends on to", "ArrowRight", refs.outgoing, "No item here has been sent on to another body.")}
        {col("Sent here by", "Network", refs.incoming, "No other body has sent an item here.")}
      </div>
    </Section>
  );
}

function Meetings({ d, act, since }: { d: BoardDef; act: Awaited<ReturnType<typeof getBoardActivity>>; since?: string }) {
  const maxYear = Math.max(1, ...act.perYear.map((y) => y.n));
  return (
    <Section id="meetings" title="Meetings" action={d.meeting_boards.length ? <Link href={`/meetings?board=${d.meeting_boards[0]}`} className="text-xs text-[var(--brand)] hover:underline">All {act.total} →</Link> : undefined}>
      {act.total === 0 ? <Empty>No meetings of this body are in the town&rsquo;s agenda center or on video.</Empty> : (
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500"><Icon name="CalendarDays" size={13} />Coming up</p>
            {act.upcoming.length ? (
              <ul className="mt-1 space-y-1.5 text-sm">
                {act.upcoming.map((m) => (
                  <li key={m.id}><Link href={`/meetings/${m.id}`} className="font-medium text-[var(--brand)] hover:underline">{fmtDate(m.date, { weekday: "long", month: "long", day: "numeric" })}</Link>
                    <span className="ml-2 text-stone-500">{m.agenda ? "Agenda posted" : "No agenda yet"}</span></li>
                ))}
              </ul>
            ) : <p className="mt-1 text-sm text-stone-500">Nothing posted yet. Boards post agendas at least 48 hours ahead.</p>}
            {act.perYear.length > 1 && (
              <div className="mt-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Meetings on record by year</p>
                <ul className="mt-1.5 flex items-end gap-2">
                  {act.perYear.map((y) => (
                    <li key={y.year} className="flex flex-col items-center gap-0.5 text-[11px] text-stone-500">
                      <span className="tabular-nums">{y.n}</span>
                      <span className="block w-6 rounded-t bg-[var(--brand)]/60" style={{ height: `${(y.n / maxYear) * 48 + 2}px` }} />
                      <span>{y.year}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500"><Icon name="History" size={13} />Latest</p>
            <ul className="mt-1 divide-y divide-stone-100">
              {act.recent.map((m) => (
                <li key={m.id} className="py-1.5 text-sm">
                  <Link href={`/meetings/${m.id}`} className="text-stone-500 tabular-nums hover:underline">{longDate(m.date)}</Link>
                  <span className="ml-2 text-stone-800">{m.headline ?? (m.summarized ? "" : <span className="text-stone-400">Not summarized</span>)}</span>
                  {since && m.summarized && m.date > since && <span className="ml-2"><NewTag /></span>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Section>
  );
}

function ServiceGrid({ service, research }: { service: ReturnType<typeof serviceHistory>; research: boolean }) {
  const years = research ? service.years : service.years.slice(-8);
  const rows = service.rows.filter((r) => years.some((y) => r.years.has(y))).slice(0, research ? 60 : 24);
  return (
    <div className="mt-8">
      <p className="font-medium text-stone-900">Members over time</p>
      <p className="mb-3 max-w-3xl text-sm text-stone-500">
        A dot means that year&rsquo;s annual town report names the person on this body (the last column is the Town Clerk&rsquo;s current list).
        It shows who the reports mention, not exact terms.{!research && service.years.length > years.length && " Research view shows every year."}
      </p>
      <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="text-xs text-stone-500">
              <th className="sticky left-0 bg-white px-3 py-2 text-left font-medium">Person</th>
              {years.map((y) => <th key={y} className="px-1.5 py-2 font-medium tabular-nums">{y}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {rows.map((r) => (
              <tr key={r.name}>
                <td className="sticky left-0 whitespace-nowrap bg-white px-3 py-1.5 text-stone-800">
                  {r.name}{r.now && <span className="ml-2 text-xs text-stone-500">now{r.role ? `, ${r.role}` : ""}</span>}
                </td>
                {years.map((y) => {
                  const role = r.years.get(y);
                  return (
                    <td key={y} className="px-1.5 py-1.5 text-center">
                      {role ? (
                        <Help label={`${y}: ${role}`} trigger={
                          <span className={`inline-block h-3 w-3 rounded-full ${/\bchair/i.test(role) && !/vice/i.test(role) ? "bg-[var(--brand)]" : "bg-[var(--brand)]/45"}`} />
                        }>{y}: {role}</Help>
                      ) : <span className="inline-block h-3 w-3" />}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 flex items-center gap-3 text-xs text-stone-500">
        <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full bg-[var(--brand)]" />Chair that year</span>
        <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-full bg-[var(--brand)]/45" />Named on the board</span>
      </p>
    </div>
  );
}
