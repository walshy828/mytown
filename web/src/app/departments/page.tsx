import { citeHref } from "@/lib/source";
import Link from "next/link";
import { Suspense } from "react";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { OpenOnHash } from "@/components/open-on-hash";
import { Empty, Loading, usd } from "@/components/ui";
import { bodyHref } from "@/lib/boards";
import { getBoardCounts, getLatestAnnualReport, getRosters, plainName, type Profile, type Roster } from "@/lib/government";
import { PromiseBar, PromiseLegend } from "@/components/history";
import { BodyIcon, Icon, MoneyTag, StatusPill } from "@/components/visual";
import { DEPARTMENTS, type OrgTile } from "@/lib/org";
import { PersonToken } from "@/components/person";
import { bodyIcon, type IconName } from "@/lib/visual";
import { displayName, getAllHistories, getBodyHistory, historyId, tally } from "@/lib/history";
import { getView } from "@/lib/view";

export const metadata = { title: "How the town runs" };

/** How the town runs: who decides what, the departments, and whether plans were kept. Boards have their own pages (docs/menus-and-boards-design.md §6). */
export default function GovernmentPage() {
  return (
    <div>
      <OpenOnHash />
      <FamilyHead family="boards" at="/government" name="How the town runs" line="Voters elect the boards, and approve the budget, bylaws and borrowing at Town Meeting." />
      <Suspense fallback={<Loading />}><Structure /></Suspense>
      <div className="mt-8">
        <Suspense fallback={<Loading />}><Departments /></Suspense>
        <Suspense fallback={<Loading />}><PromisesKept /></Suspense>
      </div>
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

function Tile({ t }: { t: OrgTile }) {
  const href = t.history ? `/government/${t.history}` : null;
  const inner = (
    <>
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--brand)]/8">
        <Icon name={bodyIcon(t.history)} size={19} className="text-[var(--brand)]" />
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
  const [c] = await getBoardCounts();
  return (
    <section id="structure" aria-label="Who decides what" className="scroll-mt-28">
      <div className="mx-auto max-w-5xl">
        <div className="mx-auto max-w-4xl">
          <Box tone="accent" icon="Users" title="You, the voters" sub="Elect the Select Board and other boards. Every registered voter can speak and vote at Town Meeting." />
          <Arrow />
          <div className="grid gap-4 md:grid-cols-2">
            <Box tone="brand" icon="Vote" title="Town Meeting" sub="The town's legislature. Approves the yearly budget, bylaws, zoning, and borrowing. Meets each spring, plus special sessions.">
              <Link href="/learn/town-meeting" className="mt-2 inline-block text-sm text-[var(--accent)] hover:underline">How Town Meeting works →</Link>
            </Box>
            <Box tone="brand" icon="Landmark" title="Select Board" sub="Five elected members. Sets goals, proposes the budget, appoints most boards, and hires the Town Administrator.">
              <Link href="/boards/select-board" className="mt-2 inline-block text-sm text-[var(--accent)] hover:underline">What the Select Board does →</Link>
            </Box>
          </div>
        </div>
        <Arrow />
        <Group icon="Briefcase" title="Town Administrator & departments" sub="Hired by the Select Board. Runs day-to-day services. Tap one for its history, numbers and promises kept.">
          <ul className="grid grid-cols-2 gap-2 lg:grid-cols-3 xl:grid-cols-5">
            {DEPARTMENTS.map((t) => <li key={t.name}><Tile t={t} /></li>)}
          </ul>
        </Group>
        <p className="mt-3 text-sm"><Link href="/government/staff" className="inline-flex items-center gap-1.5 font-medium text-[var(--brand)] hover:underline"><Icon name="IdCard" size={16} />Town staff by department: who does what →</Link></p>
        <Link href="/boards" className="mt-4 flex items-center gap-3 rounded-xl border border-stone-200 bg-white p-4 transition hover:border-[var(--brand)]">
          <Icon name="Users" size={20} className="text-[var(--brand)]" />
          <span className="min-w-0"><span className="block font-display text-lg font-semibold text-stone-900">Boards and committees →</span>
            <span className="block text-sm text-stone-600">Elected or appointed volunteers who review, recommend and in some cases decide: {c?.total ?? "dozens"} we follow, each with its latest news.</span></span>
        </Link>
      </div>
    </section>
  );
}

async function Departments() {
  const [r, view, rosters] = await Promise.all([getLatestAnnualReport(), getView(), getRosters()]);
  if (!r) return <Empty>Department profiles appear once the annual reports have been read.</Empty>;
  const research = view === "research";
  // A board's report is on the board's own page.
  const profiles = r.profiles.filter((p) => !bodyHref(historyId(p.body) ?? p.body)?.startsWith("/boards/"));
  const maxBudget = Math.max(0, ...profiles.map((p) => p.budget ?? 0));
  return (
    <Fold id="departments" title="Departments, in their own words" open={research} gist={`${profiles.length} departments, ${r.year} Annual Report`}>
      <p className="mb-5 max-w-3xl text-sm text-stone-500">
        Each year every department reports what it did, who leads it, and what it plans next.
        AI summaries of the <a href={citeHref({ url: r.url })} className="text-[var(--brand)] hover:underline">{r.year} Annual Town Report</a>, with page numbers so you can check them.
        {!research && " Tap the counts on a card to see what it did, its plans and its challenges."}
      </p>
      <ul className="grid gap-4 md:grid-cols-2">
        {profiles.map((p) => <ProfileCard key={p.body} p={p} research={research} url={r.url} hid={historyId(p.body)} roster={rosters.get(p.body)} maxBudget={maxBudget} />)}
      </ul>
    </Fold>
  );
}

/** Across departments: how many of the plans in their annual reports a later report says were done. */
async function PromisesKept() {
  const research = (await getView()) === "research";
  const hs = getAllHistories().filter((h) => (h.promises?.length ?? 0) >= 3)
    .map((h) => ({ h, t: tally(h.promises!), n: h.promises!.length }))
    .sort((a, b) => b.n - a.n);
  if (!hs.length) return null;
  const href = (id: string) => { const to = bodyHref(id) ?? "/boards"; return to.startsWith("/boards/") ? `${to}#reports` : to; };
  const all = tally(hs.flatMap((x) => x.h.promises!));
  const total = hs.reduce((a, x) => a + x.n, 0);
  const first = Math.min(...hs.flatMap((x) => x.h.years));
  return (
    <Fold id="promises" title="Did they do what they said?" open={research} gist={`${all.done} of ${total} plans done, by later reports`}>
      <p className="mb-5 max-w-3xl text-sm text-stone-500">
        Every plan departments and boards put in their annual reports since {first}, checked against the reports that came after.
        Later reports say <strong className="text-stone-800">{all.done} of {total}</strong> were done and {all.in_progress} were under way.
        Most of the rest are never mentioned again, which isn't the same as failing: annual reports rarely look back.
      </p>
      <ul className="grid gap-x-8 gap-y-3 md:grid-cols-2">
        {hs.map(({ h, t, n }) => (
          <li key={h.body}>
            <Link href={href(h.body)} className="group block">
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
    </Fold>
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
              <PersonToken name={lead.name} size={22} />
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
