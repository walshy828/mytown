import Link from "next/link";
import { Suspense } from "react";
import { Empty, Loading, Section, usd } from "@/components/ui";
import { getVacancies } from "@/lib/data";
import { getBoardCounts, getLatestAnnualReport, getRosters, plainName, type Profile, type Roster } from "@/lib/government";
import { getGoals } from "@/lib/goals";
import { PromiseBar } from "@/components/history";
import { displayName, getAllHistories, historyId, tally } from "@/lib/history";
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

function Box({ title, sub, tone = "white", children }: { title: string; sub: string; tone?: "brand" | "white" | "accent"; children?: React.ReactNode }) {
  const cls = tone === "brand" ? "bg-[var(--brand)] text-white border-transparent" : tone === "accent" ? "bg-amber-50 border-amber-200" : "bg-white border-stone-200";
  return (
    <div className={`rounded-xl border p-4 ${cls}`}>
      <p className="font-display text-lg font-semibold">{title}</p>
      <p className={`mt-0.5 text-sm leading-relaxed ${tone === "brand" ? "text-white/80" : "text-stone-600"}`}>{sub}</p>
      {children}
    </div>
  );
}

const Arrow = () => <div aria-hidden className="mx-auto h-6 w-px bg-stone-300" />;

async function Structure() {
  const [[c]] = await Promise.all([getBoardCounts()]);
  return (
    <Section title="Who decides what">
      <div className="mx-auto max-w-4xl">
        <Box tone="accent" title="You, the voters" sub="Elect the Select Board and other boards. Every registered voter can speak and vote at Town Meeting." />
        <Arrow />
        <div className="grid gap-4 md:grid-cols-2">
          <Box tone="brand" title="Town Meeting" sub="The town's legislature. Approves the yearly budget, bylaws, zoning, and borrowing. Meets each spring, plus special sessions.">
            <Link href="/learn/town-meeting" className="mt-2 inline-block text-sm text-[var(--accent)] hover:underline">How Town Meeting works →</Link>
          </Box>
          <Box tone="brand" title="Select Board" sub="Five elected members. Sets goals, proposes the budget, appoints most boards, and hires the Town Administrator.">
            <Link href="/goals" className="mt-2 inline-block text-sm text-[var(--accent)] hover:underline">Their goals for this year →</Link>
          </Box>
        </div>
        <Arrow />
        <div className="grid gap-4 md:grid-cols-3">
          <Box title="Town Administrator & departments" sub="Run day-to-day services: police, fire, public works, library, senior center, and more." />
          <Box title="Finance & planning committees" sub="Advisory Committee and Capital Improvement & Planning Committee review spending and recommend votes to Town Meeting." />
          <Box title="Elected & appointed boards" sub={`${c?.total ?? "Dozens of"} boards we follow, including School Committees, Planning Board, Zoning Board of Appeals, Conservation Commission and Board of Health.`} />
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
    { href: "/about", kicker: "Town at a glance", title: "People, homes, schools, spending", body: "The numbers that describe Southborough, and how they're changing." },
    { href: "/involved", kicker: "Take part", title: v ? `${v.total_open} open seats` : "Get involved", body: "Join a board, speak at a meeting, or vote at Town Meeting." },
    { href: "/learn", kicker: "Plain English", title: "Learn the terms", body: "Levy limit, free cash, overrides, 40B and other words you'll hear at meetings." },
  ];
  return (
    <section aria-label="Explore" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
  return (
    <Section title={`Departments and boards, in their own words (${r.year} Annual Report)`}>
      <p className="-mt-1 mb-5 max-w-3xl text-sm text-stone-500">
        Each year every department and board reports what it did, who leads it, and what it plans next.
        AI summaries of the <a href={r.url} className="text-[var(--brand)] hover:underline">{r.year} Annual Town Report</a>, with page numbers so you can check them.
        {!research && " Switch to Research (top right) to see commitments and challenges."}
      </p>
      <ul className="grid gap-4 md:grid-cols-2">
        {r.profiles.map((p) => <ProfileCard key={p.body} p={p} research={research} url={r.url} hid={historyId(p.body)} roster={rosters.get(p.body)} />)}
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
    <Section title="Did they do what they said?">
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
                <span className="font-medium text-stone-900 group-hover:text-[var(--brand)] group-hover:underline">{displayName(h)}</span>
                <span className="whitespace-nowrap tabular-nums text-stone-500">{t.done} done of {n}</span>
              </span>
              <span className="mt-1 block"><PromiseBar t={t} total={n} /></span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-stone-500">Green: done · blue: under way · amber: promised again · red: dropped or changed · grey: not mentioned again.</p>
    </Section>
  );
}

function ProfileCard({ p, research, url, hid, roster }: { p: Profile; research: boolean; url: string; hid: string | null; roster?: Roster }) {
  // The board's own page says who chairs it today; the annual report only knows the report year.
  const lead = roster?.chair ? { name: plainName(roster.chair.name), role: roster.chair.role ?? "Chair" } : p.lead;
  return (
    <li className="rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-lg font-semibold text-stone-900">{p.name}</p>
        {p.budget && <span className="whitespace-nowrap text-sm font-medium text-emerald-800">{usd(p.budget)} budget</span>}
      </div>
      {lead && <p className="text-sm text-stone-500">{lead.name}, {lead.role}</p>}
      <p className="mt-2 text-sm leading-relaxed text-stone-700">{p.summary}</p>
      {research && (
        <div className="mt-3 space-y-3 text-sm">
          {p.commitments.length > 0 && <List title="Plans next" items={p.commitments} tone="text-sky-900" />}
          {p.accomplishments.length > 0 && <List title="Did this year" items={p.accomplishments} tone="text-emerald-900" />}
          {p.challenges.length > 0 && <List title="Challenges" items={p.challenges} tone="text-red-900" />}
          {p.people.length > 1 && <p className="text-xs text-stone-500">People named: {p.people.slice(0, 8).map((x) => `${x.name} (${x.role})`).join(" · ")}</p>}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {hid && <Link href={`/government/${hid}`} className="font-medium text-[var(--brand)] hover:underline">History, numbers and promises kept →</Link>}
        {p.pages.length > 0 && (
          <a href={`${url}#page=${p.pages[0]}`} className="text-[var(--brand)] hover:underline">
            Report page{p.pages.length > 1 ? "s" : ""} {p.pages[0]}{p.pages.length > 1 ? `–${p.pages.at(-1)}` : ""} →
          </a>
        )}
      </div>
    </li>
  );
}

function List({ title, items, tone }: { title: string; items: string[]; tone: string }) {
  return (
    <div>
      <p className={`text-xs font-semibold uppercase tracking-wide ${tone}`}>{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-stone-700">{items.slice(0, 4).map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}
