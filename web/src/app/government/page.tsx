import { citeHref } from "@/lib/source";
import Link from "next/link";
import { Suspense } from "react";
import { SectionNav } from "@/components/section-nav";
import { Empty, Loading, Section, usd } from "@/components/ui";
import { getVacancies } from "@/lib/data";
import { boardPageFor } from "@/lib/boards";
import { getBoardCounts, getLatestAnnualReport, getRosters, plainName, type Profile, type Roster } from "@/lib/government";
import { getGoals } from "@/lib/goals";
import { PromiseBar, PromiseLegend } from "@/components/history";
import { AreaMark, BodyIcon, Icon, MoneyTag, StatusPill } from "@/components/visual";
import { BOARDS, DEPARTMENTS, FINANCE, type OrgTile } from "@/lib/org";
import { bodyIcon, type IconName, initials } from "@/lib/visual";
import { displayName, getAllHistories, getBodyHistory, historyId, tally } from "@/lib/history";
import { getView } from "@/lib/view";

export const metadata = { title: "Your government" };

export default function GovernmentPage() {
  return (
    <div className="space-y-14">
      <header className="max-w-3xl">
        <p className="text-sm font-medium uppercase tracking-[0.16em] text-[var(--accent)]">Your government</p>
        <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight text-[var(--brand-ink)] md:text-5xl">How Southborough is run</h1>
        <p className="mt-3 text-lg leading-relaxed text-stone-600">
          Southborough is governed by its voters. They elect the boards, and at Town Meeting they approve the budget, the bylaws and any borrowing.
          Here is who does what, what the town is aiming for, and how you can take part.
        </p>
      </header>
      <SectionNav items={[
        { id: "structure", label: "Who decides what" }, { id: "explore", label: "Explore" },
        { id: "promises", label: "Promises kept" }, { id: "departments", label: "Departments and boards" },
      ]} />
      <Suspense fallback={<Loading />}>
        <Structure />
      </Suspense>
      <Suspense fallback={<Loading />}>
        <Paths />
      </Suspense>
      <PromisesKept />
      <Suspense fallback={<Loading />}>
        <Departments />
      </Suspense>
    </div>
  );
}

function Box({ title, sub, tone = "white", icon, children }: { title: string; sub: string; tone?: "brand" | "white" | "accent"; icon?: IconName; children?: React.ReactNode }) {
  const cls = tone === "brand" ? "bg-[var(--brand)] text-white border-transparent" : tone === "accent" ? "bg-[color-mix(in_srgb,var(--accent)_12%,white)] border-[color-mix(in_srgb,var(--accent)_35%,white)]" : "bg-white border-stone-200";
  return (
    <div className={`rounded-xl border p-4 ${cls}`}>
      <p className="flex items-center gap-2 font-display text-lg font-semibold">
        {icon && <Icon name={icon} size={20} className={tone === "brand" ? "text-[var(--accent)]" : "text-[var(--brand)]"} />}{title}
      </p>
      <p className={`mt-0.5 text-sm leading-relaxed ${tone === "brand" ? "text-white/80" : "text-stone-600"}`}>{sub}</p>
      {children}
    </div>
  );
}

const Arrow = () => <div aria-hidden className="mx-auto h-6 w-px bg-stone-300" />;

/** Where a tile links: a board's own page first, then the department's history page, then the board's meetings. */
function tileHref(t: OrgTile): string | null {
  const b = boardPageFor(t.board);
  if (b) return b;
  const h = t.history ? historyId(t.history) : null;
  return h ? `/government/${h}` : t.board ? `/meetings?board=${t.board}` : null;
}

function Tile({ t }: { t: OrgTile }) {
  const href = tileHref(t);
  const inner = (
    <>
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--brand)]/8">
        <Icon name={bodyIcon(t.history ?? t.board)} size={19} className="text-[var(--brand)]" />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium leading-snug text-stone-900">{t.name}</span>
        <span className="mt-0.5 hidden text-xs leading-snug text-stone-500 sm:block">{t.what}</span>
      </span>
    </>
  );
  const cls = "flex items-start gap-2.5 rounded-lg border border-stone-200 bg-white p-2.5";
  return href
    ? <Link href={href} className={`${cls} transition hover:border-[var(--brand)]/40 hover:shadow-sm`}>{inner}</Link>
    : <div className={cls}>{inner}</div>;
}

function Group({ icon, title, sub, children }: { icon: IconName; title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-stone-200 bg-stone-50/60 p-4">
      <p className="flex items-center gap-2 font-display text-lg font-semibold text-stone-900"><Icon name={icon} size={20} className="text-[var(--brand)]" />{title}</p>
      <p className="mt-0.5 mb-3 text-sm leading-relaxed text-stone-600">{sub}</p>
      {children}
    </div>
  );
}

async function Structure() {
  const [[c]] = await Promise.all([getBoardCounts()]);
  return (
    <Section id="structure" title="Who decides what">
      <div className="mx-auto max-w-5xl">
        <div className="mx-auto max-w-4xl">
          <Box tone="accent" icon="Users" title="You, the voters" sub="Elect the Select Board and other boards. Every registered voter can speak and vote at Town Meeting." />
          <Arrow />
          <div className="grid gap-4 md:grid-cols-2">
            <Box tone="brand" icon="Vote" title="Town Meeting" sub="The town's legislature. Approves the yearly budget, bylaws, zoning, and borrowing. Meets each spring, plus special sessions.">
              <Link href="/learn/town-meeting" className="mt-2 inline-block text-sm text-[var(--accent)] hover:underline">How Town Meeting works →</Link>
            </Box>
            <Box tone="brand" icon="Landmark" title="Select Board" sub="Five elected members. Sets goals, proposes the budget, appoints most boards, and hires the Town Administrator.">
              <Link href="/goals" className="mt-2 inline-block text-sm text-[var(--accent)] hover:underline">Their goals for this year →</Link>
            </Box>
          </div>
        </div>
        <Arrow />
        <Group icon="Briefcase" title="Town Administrator & departments" sub="Hired by the Select Board. Runs day-to-day services. Tap one for its history, numbers and promises kept.">
          <ul className="grid grid-cols-2 gap-2 lg:grid-cols-3 xl:grid-cols-5">
            {DEPARTMENTS.map((t) => <li key={t.name}><Tile t={t} /></li>)}
          </ul>
        </Group>
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_2.2fr]">
          <Group icon="Calculator" title="Finance & planning committees" sub="Review spending and recommend votes to Town Meeting.">
            <ul className="grid grid-cols-2 gap-2 lg:grid-cols-1">{FINANCE.map((t) => <li key={t.name}><Tile t={t} /></li>)}</ul>
          </Group>
          <Group icon="Users" title="Elected & appointed boards"
            sub={`${c?.total ?? "Dozens of"} boards we follow. The main ones, by what they look after; see who serves on each at Who serves.`}>
            <div className="space-y-4">
              {BOARDS.map((g) => (
                <div key={g.area}>
                  <p className="mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
                    <AreaMark area={{ area_id: g.area, title: g.title }} size={20} />{g.title}
                  </p>
                  <ul className="grid grid-cols-2 gap-2">{g.tiles.map((t) => <li key={t.name}><Tile t={t} /></li>)}</ul>
                </div>
              ))}
              <Link href="/boards" className="inline-block text-sm text-[var(--brand)] hover:underline">Every board and committee: charge, members, meetings and outcomes →</Link>
            </div>
          </Group>
        </div>
      </div>
    </Section>
  );
}

async function Paths() {
  const [goals, v] = await Promise.all([getGoals(), getVacancies()]);
  const top = goals.filter((g) => !g.parent_id);
  const cards = [
    { href: "/goals", kicker: "Strategy", title: `${top.length} Select Board goals`, body: "What the town says it's trying to do this year, with progress from the record." },
    { href: "/about", kicker: "Town by the numbers", title: "Spending, taxes, schools, people", body: "The numbers that describe Southborough, and how they're changing." },
    { href: "/involved", kicker: "Take part", title: v ? `${v.total_open} open seats` : "Get involved", body: "Join a board, speak at a meeting, or vote at Town Meeting." },
    { href: "/learn", kicker: "Plain English", title: "Learn the terms", body: "Levy limit, free cash, overrides, 40B and other words you'll hear at meetings." },
  ];
  return (
    <section id="explore" aria-label="Explore" className="scroll-mt-28 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((x) => (
        <Link key={x.href} href={x.href} className="group rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-stone-300 hover:shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">{x.kicker}</p>
          <p className="mt-1 font-display text-xl font-semibold text-[var(--brand-ink)]">{x.title}</p>
          <p className="mt-1 text-sm leading-relaxed text-stone-600">{x.body}</p>
        </Link>
      ))}
    </section>
  );
}

async function Departments() {
  const [r, view, rosters] = await Promise.all([getLatestAnnualReport(), getView(), getRosters()]);
  if (!r) return <Empty>Department profiles appear once the annual reports have been read.</Empty>;
  const research = view === "research";
  const maxBudget = Math.max(0, ...r.profiles.map((p) => p.budget ?? 0));
  return (
    <Section id="departments" title={`Departments and boards, in their own words (${r.year} Annual Report)`}>
      <p className="-mt-1 mb-5 max-w-3xl text-sm text-stone-500">
        Each year every department and board reports what it did, who leads it, and what it plans next.
        AI summaries of the <a href={citeHref({ url: r.url })} className="text-[var(--brand)] hover:underline">{r.year} Annual Town Report</a>, with page numbers so you can check them.
        {!research && " Tap the counts on a card to see what it did, its plans and its challenges."}
      </p>
      <ul className="grid gap-4 md:grid-cols-2">
        {r.profiles.map((p) => <ProfileCard key={p.body} p={p} research={research} url={r.url} hid={historyId(p.body)} roster={rosters.get(p.body)} maxBudget={maxBudget} />)}
      </ul>
    </Section>
  );
}

/** Across departments: how many of the plans in their annual reports a later report says were done. */
function PromisesKept() {
  const hs = getAllHistories().filter((h) => (h.promises?.length ?? 0) >= 3)
    .map((h) => ({ h, t: tally(h.promises!), n: h.promises!.length }))
    .sort((a, b) => b.n - a.n);
  if (!hs.length) return null;
  const all = tally(hs.flatMap((x) => x.h.promises!));
  const total = hs.reduce((a, x) => a + x.n, 0);
  const first = Math.min(...hs.flatMap((x) => x.h.years));
  return (
    <Section id="promises" title="Did they do what they said?">
      <p className="-mt-1 mb-5 max-w-3xl text-sm text-stone-500">
        Every plan departments and boards put in their annual reports since {first}, checked against the reports that came after.
        Later reports say <strong className="text-stone-800">{all.done} of {total}</strong> were done and {all.in_progress} were under way.
        Most of the rest are never mentioned again, which isn't the same as failing: annual reports rarely look back.
      </p>
      <ul className="grid gap-x-8 gap-y-3 md:grid-cols-2">
        {hs.map(({ h, t, n }) => (
          <li key={h.body}>
            <Link href={`/government/${h.body}`} className="group block">
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="inline-flex items-center gap-2 font-medium text-stone-900 group-hover:text-[var(--brand)] group-hover:underline">
                  <BodyIcon slug={h.body} size={15} />{displayName(h)}
                </span>
                <span className="whitespace-nowrap tabular-nums text-stone-500">{t.done} done of {n}</span>
              </span>
              <span className="mt-1 block"><PromiseBar t={t} total={n} /></span>
            </Link>
          </li>
        ))}
      </ul>
      <PromiseLegend className="mt-3" />
    </Section>
  );
}

function ProfileCard({ p, research, url, hid, roster, maxBudget }: {
  p: Profile; research: boolean; url: string; hid: string | null; roster?: Roster; maxBudget: number;
}) {
  // The board's own page says who chairs it today; the annual report only knows the report year.
  const lead = roster?.chair ? { name: plainName(roster.chair.name), role: roster.chair.role ?? "Chair" } : p.lead;
  const h = hid ? getBodyHistory(hid) : null;
  const promises = h?.promises && h.promises.length >= 3 ? { t: tally(h.promises), n: h.promises.length } : null;
  const counts = [
    { kind: "done" as const, n: p.accomplishments.length, label: "did this year" },
    { kind: "active" as const, n: p.commitments.length, label: "plans" },
    { kind: "urgent" as const, n: p.challenges.length, label: p.challenges.length === 1 ? "challenge" : "challenges" },
  ].filter((x) => x.n > 0);
  return (
    <li className="rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex items-start gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand)]/8">
          <BodyIcon slug={hid ?? p.body} name={p.name} size={21} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-semibold leading-snug text-stone-900">{p.name}</p>
          {lead && (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-stone-500">
              <span aria-hidden className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-stone-200 text-[9px] font-semibold text-stone-700">{initials(lead.name)}</span>
              {lead.name}, {lead.role}
            </p>
          )}
        </div>
      </div>
      {p.budget && maxBudget > 0 && (
        <div className="mt-3 flex items-center gap-3" title="Budget, against the largest department's">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-100">
            <span className="block h-full rounded-full bg-[var(--brand)]/60" style={{ width: `${Math.max(2, (p.budget / maxBudget) * 100)}%` }} />
          </span>
          <MoneyTag>{usd(p.budget)} budget</MoneyTag>
        </div>
      )}
      <p className="mt-3 text-sm leading-relaxed text-stone-700">{p.summary}</p>
      {counts.length > 0 && (
        <details className="group/d mt-3 text-sm" open={research}>
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-1.5 [&::-webkit-details-marker]:hidden">
            {counts.map((x) => <StatusPill key={x.kind} kind={x.kind}>{x.n} {x.label}</StatusPill>)}
            <span aria-hidden className="text-xs text-stone-400 transition-transform group-open/d:rotate-90">▶</span>
          </summary>
          <div className="mt-3 space-y-3">
            {p.accomplishments.length > 0 && <List title="Did this year" items={p.accomplishments} icon="Check" tone="text-emerald-900" />}
            {p.commitments.length > 0 && <List title="Plans next" items={p.commitments} icon="ArrowRight" tone="text-sky-900" />}
            {p.challenges.length > 0 && <List title="Challenges" items={p.challenges} icon="TriangleAlert" tone="text-red-900" />}
            {research && p.people.length > 1 && <p className="text-xs text-stone-500">People named: {p.people.slice(0, 8).map((x) => `${x.name} (${x.role})`).join(" · ")}</p>}
          </div>
        </details>
      )}
      {promises && (
        <div className="mt-3">
          <p className="flex items-baseline justify-between text-xs text-stone-500">
            <span>Plans from past reports</span><span className="tabular-nums">{promises.t.done} done of {promises.n}</span>
          </p>
          <span className="mt-1 block"><PromiseBar t={promises.t} total={promises.n} /></span>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {hid && <Link href={`/government/${hid}`} className="font-medium text-[var(--brand)] hover:underline">History, numbers and promises kept →</Link>}
        {p.pages.length > 0 && (
          <a href={citeHref({ url, page: p.pages[0] })} className="text-[var(--brand)] hover:underline">
            Report page{p.pages.length > 1 ? "s" : ""} {p.pages[0]}{p.pages.length > 1 ? `–${p.pages.at(-1)}` : ""} →
          </a>
        )}
      </div>
    </li>
  );
}

function List({ title, items, tone, icon }: { title: string; items: string[]; tone: string; icon: IconName }) {
  return (
    <div>
      <p className={`flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide ${tone}`}><Icon name={icon} size={13} strokeWidth={2.25} />{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-stone-700">{items.slice(0, 4).map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}
