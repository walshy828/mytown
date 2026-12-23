import { citeHref } from "@/lib/source";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PromiseBar, PromiseItem, StatusChip, TrendChart } from "@/components/history";
import { BodyIcon } from "@/components/visual";
import { BoardSeats } from "@/components/board-seats";
import { PersonToken } from "@/components/person";
import { Loading, Section } from "@/components/ui";
import { displayName, getBodyHistory, getYearEnd, STATUS_LABEL, tally, type PromiseStatus } from "@/lib/history";
import { getRosters, plainName } from "@/lib/government";
import { OpenGaps } from "@/components/open-gaps";
import { getGaps } from "@/lib/gaps";
import { getView } from "@/lib/view";

export async function generateMetadata({ params }: PageProps<"/government/[body]">): Promise<Metadata> {
  const h = getBodyHistory((await params).body);
  return { title: h ? `${displayName(h)} · Your government` : "Your government" };
}

export default function BodyPage({ params }: PageProps<"/government/[body]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Body params={params} />
    </Suspense>
  );
}

async function Body({ params }: { params: PageProps<"/government/[body]">["params"] }) {
  const { body } = await params;
  const h = getBodyHistory(body);
  if (!h) notFound();
  const research = (await getView()) === "research";
  const name = displayName(h);
  const latest = h.timeline.at(-1)!;
  const first = h.years[0], last = h.years.at(-1)!;
  const [rosters, gaps] = await Promise.all([getRosters(), getGaps({ who: body })]);
  const roster = rosters.get(body);
  const reportLead = latest.staff.find((s) => /\b(chair|chief|director|superintendent|commissioner|administrator|manager|clerk|moderator)\b/i.test(s.role) && !/vice/i.test(s.role));
  const lead = roster?.chair ? { name: plainName(roster.chair.name), role: roster.chair.role ?? "Chair" } : reportLead;

  const yearEnd = getYearEnd(body);
  const promises = h.promises ?? [];
  const t = tally(promises);
  const followed = promises.filter((p) => p.status !== "no_word");
  const shown = research ? promises : followed;
  const order: PromiseStatus[] = ["done", "in_progress", "repeated", "changed", "no_word"];

  return (
    <div className="space-y-10">
      <header>
        <Link href="/government" className="text-sm text-[var(--brand)] hover:underline">← Your government</Link>
        <h1 className="mt-2 flex items-center gap-3 font-display text-3xl font-semibold tracking-tight text-stone-900 md:text-4xl"><BodyIcon slug={h.body} name={name} size={30} />{name}</h1>
        {/* A board with its own page roster shows full cards just below. */}
        {!roster?.members.length && <BoardSeats slug={h.body} name={name} names className="mt-3" />}
        <p className="mt-1 text-stone-600">
          {h.years.length} annual reports, {first}–{last}{lead ? ` · ${lead.name}, ${lead.role}` : ""}
        </p>
        <p className="mt-4 max-w-3xl leading-relaxed text-stone-800">{latest.summary}</p>
        {h.body === "police" && (
          <p className="mt-3"><Link href="/police" className="font-medium text-[var(--brand)] hover:underline">Police activity: calls, stops, arrests and a map →</Link></p>
        )}
      </header>

      {gaps.length > 0 && (
        <Section title="Questions the record doesn't answer yet">
          <OpenGaps gaps={gaps} showWho={false} research={research} />
        </Section>
      )}

      {roster && roster.members.length > 0 && (
        <Section title="Who is on it now">
          <p className="-mt-1 mb-4 max-w-3xl text-sm text-stone-500">
            From the town's {roster.url ? <a href={roster.url} className="text-[var(--brand)] hover:underline">{name} page</a> : `${name} page`}, checked {roster.as_of}.
            The annual reports below name whoever served in each report year.
          </p>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {roster.members.map((m) => (
              <li key={m.name} className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3">
                <PersonToken name={plainName(m.name)} chair={m.is_chair} size={38} />
                <div className="min-w-0">
                <p className="font-medium text-stone-900">{plainName(m.name)}</p>
                <p className="text-sm text-stone-500">{m.role ?? "Member"}</p>
                {m.email && <a href={`mailto:${m.email}`} className="text-sm text-[var(--brand)] hover:underline">{m.email}</a>}
                </div>
              </li>
            ))}
          </ul>
          {(roster.group_email || roster.office_email) && (
            <p className="mt-3 text-sm text-stone-600">
              {roster.group_email && <>Whole board: <a href={`mailto:${roster.group_email}`} className="text-[var(--brand)] hover:underline">{roster.group_email}</a></>}
              {roster.group_email && roster.office_email && " · "}
              {roster.office_email && <>Office staff: <a href={`mailto:${roster.office_email}`} className="text-[var(--brand)] hover:underline">{roster.office_email}</a></>}
            </p>
          )}
        </Section>
      )}

      {h.series.length > 0 && (
        <Section title="The numbers, year by year">
          <p className="mb-4 max-w-3xl text-sm text-stone-600">
            What the department counted in its own annual reports. A gap means that year's report didn't print the number.
            Hover a bar to see the wording used that year.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(research ? h.series : h.series.slice(0, 6)).map((s) => <TrendChart key={s.label} s={s} years={[first, last]} />)}
          </div>
        </Section>
      )}

      {promises.length > 0 && (
        <Section title="Did it do what it said it would?">
          <div className="grid gap-6 md:grid-cols-[1fr_18rem]">
            <div>
              <p className="max-w-3xl text-sm leading-relaxed text-stone-600">
                Each year the department says what it plans to do. We checked every plan against the reports that came after it.
                “Not mentioned again” doesn't mean it failed; it means later reports don't say. An AI made these matches;
                each one points to the later report that supports it.
              </p>
              <ul className="mt-3 divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white px-5">
                {shown.length ? [...shown].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.year - a.year)
                  .map((p) => <PromiseItem key={p.id} p={p} />)
                  : <li className="py-4 text-sm text-stone-500">Later reports don't say what became of any of its plans.</li>}
              </ul>
              {!research && promises.length > followed.length && (
                <p className="mt-2 text-xs text-stone-500">
                  {promises.length - followed.length} plans that later reports don't mention are hidden. Research view lists them all.
                </p>
              )}
            </div>
            <aside className="self-start rounded-2xl border border-stone-200 bg-[var(--paper)] p-5">
              <p className="font-display text-3xl font-semibold tabular-nums">{t.done + t.in_progress}<span className="text-lg text-stone-500"> of {promises.length}</span></p>
              <p className="text-sm text-stone-600">plans a later report says were done ({t.done}) or under way ({t.in_progress})</p>
              <div className="mt-3"><PromiseBar t={t} total={promises.length} /></div>
              <ul className="mt-3 space-y-1 text-sm">
                {order.filter((k) => t[k]).map((k) => (
                  <li key={k} className="flex items-center justify-between gap-2"><StatusChip status={k} /><span className="tabular-nums text-stone-700">{t[k]}</span></li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-stone-500">Plans from {last} aren't checked yet; there's no later report.</p>
            </aside>
          </div>
        </Section>
      )}

      {yearEnd && (
        <Section title={`What ${yearEnd.name} reported for ${yearEnd.year}`}
          action={<Link href={`/meetings/${yearEnd.meeting}`} className="text-xs text-[var(--brand)] hover:underline">{yearEnd.heard} →</Link>}>
          <p className="mb-2 text-sm text-stone-600">Read aloud to the Select Board, not yet in an annual report. The {yearEnd.year} Annual Town Report will have the full account.</p>
          <ul className="list-disc space-y-1 pl-5 text-stone-800">
            {yearEnd.items.map((it, i) => (
              <li key={i}>
                {it.what}
                {research && <span className="block text-xs text-stone-500">“{it.quote}”{it.note ? ` — ${it.note}` : ""}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Year by year">
        <ol className="space-y-4">
          {[...h.timeline].reverse().slice(0, research ? undefined : 6).map((y) => (
            <li key={y.year} className="grid gap-x-6 gap-y-1 rounded-2xl border border-stone-200 bg-white p-5 md:grid-cols-[5rem_1fr]">
              <p className="font-display text-2xl font-semibold tabular-nums text-stone-900">{y.year}</p>
              <div>
                <p className="leading-relaxed text-stone-800">{y.summary}</p>
                {research && y.accomplishments.length > 0 && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-stone-700">{y.accomplishments.map((a, i) => <li key={i}>{a}</li>)}</ul>
                )}
                {research && y.challenges.length > 0 && (
                  <p className="mt-2 text-sm text-red-900"><span className="font-semibold">Challenges: </span>{y.challenges.join(" · ")}</p>
                )}
                {y.pages.length > 0 && (
                  <a href={citeHref({ url: y.url, page: y.pages[0] })} className="mt-2 inline-block text-xs text-[var(--brand)] hover:underline">
                    {y.year} Annual Town Report, page{y.pages.length > 1 ? "s" : ""} {y.pages[0]}{y.pages.length > 1 ? `–${y.pages.at(-1)}` : ""} →
                  </a>
                )}
              </div>
            </li>
          ))}
        </ol>
        {!research && h.timeline.length > 6 && <p className="mt-2 text-xs text-stone-500">Showing the last 6 years. Research view shows all {h.timeline.length}.</p>}
      </Section>

      <p className="text-xs text-stone-500">
        Source: the town's Annual Town Reports {first}–{last}, read by AI into page-cited summaries. Status labels: {Object.values(STATUS_LABEL).join(", ")}.
      </p>
    </div>
  );
}
