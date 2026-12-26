import Link from "next/link";
import { Suspense } from "react";
import { FamilyHead } from "@/components/family-tabs";
import { Fold } from "@/components/fold";
import { PromiseBar, PromiseLegend } from "@/components/history";
import { OpenOnHash } from "@/components/open-on-hash";
import { Stat, StatStrip } from "@/components/stat-strip";
import { fmtDate, Loading, usd } from "@/components/ui";
import { BodyIcon, Icon } from "@/components/visual";
import { bodyHref } from "@/lib/boards";
import { PUT_OFF } from "@/lib/capital";
import { type DeptCard, fyLabel, getAsks, getBudget, getDeptCards } from "@/lib/departments";
import { displayName, getAllHistories, tally } from "@/lib/history";
import { BOARD_OFFICES, DEPARTMENTS, DEPT_GROUPS, type DeptGroup } from "@/lib/org";
import { getView } from "@/lib/view";
import type { IconName } from "@/lib/visual";
import { change, itemHref, signed } from "./shared";

export const metadata = { title: "Departments" };

/** Every town department on one screen: its latest news, who runs it and what it costs. Design: docs/departments-design.md. */
export default function DepartmentsPage() {
  return (
    <div>
      <OpenOnHash />
      <FamilyHead family="departments" at="/departments" front className="pb-2" />
      <p className="pb-3 leading-snug text-stone-700">
        They plow, patrol, inspect and keep the books. The <Link href="/departments/town-administrator" className="text-[var(--brand)] hover:underline">Town Administrator</Link> runs
        them day to day for the Select Board. <a href="#structure" className="whitespace-nowrap text-[var(--brand)] hover:underline">Who decides what →</a>
      </p>
      <Suspense fallback={<Loading />}><Overview /></Suspense>
    </div>
  );
}

async function Overview() {
  const [cards, view, asks] = await Promise.all([getDeptCards(), getView(), Promise.all(DEPARTMENTS.map(async (d) => ({ d, a: await getAsks(d.id) })))]);
  const research = view === "research";
  const fy = Math.max(...cards.map((c) => c.budget?.fy ?? 0));
  const priced = cards.filter((c) => c.budget?.fy === fy), total = priced.reduce((s, c) => s + c.budget!.amount, 0);
  const max = Math.max(...priced.map((c) => c.budget!.amount));
  // A joint request (fire and police) is on both pages; count it once here.
  const wanted = [...new Map(asks.flatMap(({ a }) => (a.next?.entries ?? []).map((e) => [e.key, e] as const))).values()];
  const askFy = asks.find(({ a }) => a.next)?.a.next?.fy, askTotal = wanted.filter((e) => !PUT_OFF.includes(e.outcome)).reduce((s, e) => s + (e.amount ?? 0), 0);
  const plans = getAllHistories().filter((h) => DEPARTMENTS.some((d) => d.id === h.body)).flatMap((h) => h.promises ?? []);
  const col = (ids: DeptGroup[]) => <div className="flex flex-col gap-4">{ids.map((id) => <Group key={id} id={id} cards={cards.filter((c) => c.d.group === id)} max={max} />)}</div>;
  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="max-lg:order-last">
          <StatStrip>
            <Stat icon="Banknote" label={`Their budgets, ${fyLabel(fy)}`} value={usd(total)} note={`${priced.some((c) => c.budget!.proposed) ? "as asked; " : ""}no benefits or debt`} href="#cost" />
            <Stat icon="IdCard" label="Who works for them" value={`${cards.reduce((n, c) => n + c.staff, 0)} people`} note="on the town's 2025 list" href="/departments/staff" />
            {askFy && <Stat icon="Construction" label={`They ask to buy, ${fyLabel(askFy)}`} value={usd(askTotal)} note={`${wanted.length} vehicles, repairs and projects`} href="/capital" />}
            <Stat icon="Check" label="Plans reported done" value={`${tally(plans).done} of ${plans.length}`} note={`${tally(plans).no_word} never mentioned again`} href="#promises" />
          </StatStrip>
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          {col(["safety", "people"])}
          {col(["works", "offices"])}
        </div>
        <BoardOffices />
      </div>
      <div className="mt-6">
        <Fold id="cost" title="What does each cost, and is that growing?" open={research} gist={costGist(priced, total)}><Costs /></Fold>
        <Fold id="structure" title="Who decides what?" open={research} gist="Voters, Town Meeting, the Select Board, then the departments"><Structure /></Fold>
        <PromisesKept research={research} />
      </div>
    </>
  );
}

const costGist = (cards: DeptCard[], total: number) => {
  const top = [...cards].sort((a, b) => b.budget!.amount - a.budget!.amount).slice(0, 3);
  return `${top.map((c) => c.d.name).join(", ").replace(/, ([^,]*)$/, " and $1")}: ${Math.round((top.reduce((s, c) => s + c.budget!.amount, 0) / total) * 100)}% of it`;
};

function Group({ id, cards, max }: { id: DeptGroup; cards: DeptCard[]; max: number }) {
  const title = DEPT_GROUPS.find((g) => g.id === id)!.title;
  return (
    <section aria-label={title} className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <h2 className="border-b border-stone-200 bg-stone-50 px-4 py-1.5 text-sm font-semibold text-[var(--brand)]">{title}</h2>
      <ul className="divide-y divide-stone-100">{cards.map((c) => <Row key={c.d.id} c={c} max={max} />)}</ul>
    </section>
  );
}

const short = (d: string) => fmtDate(d, { month: "short", day: "numeric" });
/** Name and head, then the newest thing a board said or decided about it. The bar is its budget beside the biggest one's. */
function Row({ c: { d, head, budget, news }, max }: { c: DeptCard; max: number }) {
  return (
    <li className="group relative grid grid-cols-[1.25rem_minmax(0,1fr)_4.5rem] items-start gap-x-3 px-4 py-2 transition-colors hover:bg-stone-50">
      <BodyIcon slug={d.id} name={d.name} size={19} className="mt-0.5 text-[var(--brand)]" />
      <div className="min-w-0">
        <h3 className="flex items-baseline gap-2 leading-snug">
          <Link href={`/departments/${d.id}`} className="shrink-0 font-semibold text-stone-900 after:absolute after:inset-0 group-hover:text-[var(--brand)] max-sm:shrink">{d.name}</Link>
          {head && <span className="truncate text-xs font-normal text-stone-500 max-sm:hidden">{head.name}</span>}
        </h3>
        <p className="line-clamp-1 text-sm leading-snug text-stone-600 max-sm:line-clamp-2">
          {news ? <><b className="font-semibold text-stone-800">{short(news.date)}</b> <Link href={itemHref(news)} className="relative z-10 hover:underline">{news.title}</Link></> : d.what}
        </p>
      </div>
      {budget && (
        <div className="pt-0.5 text-right">
          <span className="block text-sm font-semibold leading-snug tabular-nums text-stone-900">{usd(budget.amount)}</span>
          <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-stone-100"><span className="block h-full rounded-full bg-[var(--brand)]/60" style={{ width: `${Math.max(2, (budget.amount / max) * 100)}%` }} /></span>
        </div>
      )}
    </li>
  );
}

/** Offices whose work is a board's work: their story is on the board's page. */
async function BoardOffices() {
  const rows = await Promise.all(BOARD_OFFICES.map(async (o) => ({ ...o, now: (await getBudget(o.budget)).at(-1) })));
  const cls = "inline-flex min-h-9 items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 text-sm hover:border-[var(--brand)]";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="mr-1 text-sm text-stone-600 max-sm:w-full">Offices that work for a board, on the board&rsquo;s page:</p>
      {rows.map((o) => <Link key={o.board} href={`/boards/${o.board}`} className={cls}><BodyIcon slug={o.board} name={o.name} size={16} /><span className="font-medium text-stone-900">{o.name}</span>{o.now && <span className="tabular-nums text-stone-500">{usd(o.now.amount)}</span>}</Link>)}
      <Link href="/schools" className={cls}><Icon name="GraduationCap" size={16} className="text-[var(--brand)]" /><span className="font-medium text-stone-900">Schools</span></Link>
    </div>
  );
}

/** Each department's budget line, first year on record to the latest, biggest first. */
async function Costs() {
  const rows = (await Promise.all(DEPARTMENTS.map(async (d) => ({ d, b: await getBudget(d.budget) })))).filter((r) => r.b.length > 1)
    .sort((x, y) => y.b.at(-1)!.amount - x.b.at(-1)!.amount);
  const max = rows[0].b.at(-1)!.amount;
  return (
    <>
      <p className="mb-3 max-w-3xl text-sm text-stone-600">Each department&rsquo;s own line in the town budget, before inflation. Health insurance, pensions, debt and big purchases are separate. The schools are a larger budget of their own: <Link href="/budget" className="text-[var(--brand)] hover:underline">see where all of it goes</Link>.</p>
      <ul className="grid gap-x-10 lg:grid-cols-2">
        {rows.map(({ d, b }) => {
          const a = b[0], z = b.at(-1)!;
          return (
            <li key={d.id} className="border-b border-stone-100 py-2 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={`/departments/${d.id}#budget`} className="inline-flex min-w-0 items-center gap-2 font-medium text-stone-900 hover:underline"><BodyIcon slug={d.id} size={15} />{d.name}</Link>
                <span className="shrink-0 tabular-nums"><span className="text-stone-500">{signed(change(a.amount, z.amount))} since {fyLabel(a.fy)}</span> <b className="ml-2 inline-block w-14 text-right font-semibold text-stone-900">{usd(z.amount)}</b></span>
              </div>
              <span className="relative mt-1 block h-2 overflow-hidden rounded-full bg-stone-100">
                <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--brand)]/35" style={{ width: `${(z.amount / max) * 100}%` }} />
                <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--brand)]" style={{ width: `${(Math.min(a.amount, z.amount) / max) * 100}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-stone-500">Dark: its budget in the first year shown. Pale: what has been added since.</p>
    </>
  );
}

function Step({ icon, title, sub, href, link, dark = false }: { icon: IconName; title: string; sub: string; href: string; link: string; dark?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 ${dark ? "border-transparent bg-[var(--brand)] text-white" : "border-stone-200 bg-white"}`}>
      <p className="flex items-center gap-2 font-display text-lg font-semibold"><Icon name={icon} size={20} className={dark ? "text-[var(--accent)]" : "text-[var(--brand)]"} />{title}</p>
      <p className={`mt-0.5 text-sm leading-relaxed ${dark ? "text-white/80" : "text-stone-600"}`}>{sub}</p>
      <Link href={href} className={`mt-2 inline-block text-sm hover:underline ${dark ? "text-[var(--accent)]" : "text-[var(--brand)]"}`}>{link} →</Link>
    </div>
  );
}
const Arrow = () => <div aria-hidden className="mx-auto h-5 w-px bg-stone-300" />;

/** Voters down to departments. Boards have their own pages (docs/menus-and-boards-design.md §6). */
function Structure() {
  return (
    <div className="max-w-5xl">
      <Step icon="Users" title="You, the voters" sub="Elect the Select Board and other boards. Every registered voter can speak and vote at Town Meeting." href="/involved" link="How to take part" />
      <Arrow />
      <div className="grid gap-3 md:grid-cols-2">
        <Step dark icon="Vote" title="Town Meeting" sub="The town's legislature. Approves the yearly budget, bylaws, zoning, and borrowing. Meets each spring, plus special sessions." href="/learn/town-meeting" link="How Town Meeting works" />
        <Step dark icon="Landmark" title="Select Board" sub="Five elected members. Sets goals, proposes the budget, appoints most boards, and hires the Town Administrator." href="/boards/select-board" link="What the Select Board does" />
      </div>
      <Arrow />
      <div className="grid gap-3 md:grid-cols-2">
        <Step icon="Briefcase" title="Town Administrator and departments" sub="Run the town's services day to day, inside the budget Town Meeting approves." href="/departments/town-administrator" link="What the Town Administrator does" />
        <Step icon="Users" title="Boards and committees" sub="Elected or appointed volunteers who review, recommend and in some cases decide. Some oversee a department: the Library Trustees, for one." href="/boards" link="All the boards" />
      </div>
    </div>
  );
}

/** Across departments and boards: how many of the plans in their annual reports a later report says were done. */
function PromisesKept({ research }: { research: boolean }) {
  const hs = getAllHistories().filter((h) => (h.promises?.length ?? 0) >= 3)
    .map((h) => ({ h, t: tally(h.promises!), n: h.promises!.length }))
    .sort((a, b) => b.n - a.n);
  if (!hs.length) return null;
  const href = (id: string) => { const to = bodyHref(id) ?? "/boards"; return to.startsWith("/boards/") ? `${to}#reports` : `${to}#promises`; };
  const all = tally(hs.flatMap((x) => x.h.promises!));
  const total = hs.reduce((a, x) => a + x.n, 0);
  const first = Math.min(...hs.flatMap((x) => x.h.years));
  return (
    <Fold id="promises" title="Did they do what they said?" open={research} gist={`Departments and boards: ${all.done} of ${total} plans done, by later reports`}>
      <p className="mb-5 max-w-3xl text-sm text-stone-600">
        Every plan departments and boards put in their annual reports since {first}, checked against the reports that came after.
        Later reports say <strong className="text-stone-800">{all.done} of {total}</strong> were done and {all.in_progress} were under way.
        Most of the rest are never mentioned again, which isn&rsquo;t the same as failing: annual reports rarely look back.
      </p>
      <ul className="grid gap-x-8 gap-y-3 md:grid-cols-2">
        {hs.map(({ h, t, n }) => (
          <li key={h.body}>
            <Link href={href(h.body)} className="group block">
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="inline-flex items-center gap-2 font-medium text-stone-900 group-hover:text-[var(--brand)] group-hover:underline"><BodyIcon slug={h.body} size={15} />{displayName(h)}</span>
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
