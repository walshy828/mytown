import { PromiseBar, PromiseItem, StatusChip, TrendChart } from "@/components/history";
import { More } from "@/components/more";
import { type BodyHistory, getYearEnd, STATUS_LABEL, tally, type PromiseStatus } from "@/lib/history";
import { citeHref } from "@/lib/source";
import Link from "next/link";

const Part = ({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) => (
  <section className="mt-6 first:mt-0">
    <div className="mb-2 flex items-baseline justify-between gap-3"><h3 className="font-semibold text-stone-900">{title}</h3>{action}</div>
    {children}
  </section>
);

/** What it counted in its annual reports, a small chart each: the ones still being counted first. */
export function ReportNumbers({ h, research }: { h: BodyHistory; research: boolean }) {
  const first = h.years[0], last = h.years.at(-1)!;
  const all = [...h.series].sort((a, b) => b.points.at(-1)!.year - a.points.at(-1)!.year);
  const shown = research ? all : all.slice(0, 6), rest = all.slice(shown.length);
  return (
    <>
          <p className="mb-4 max-w-3xl text-sm text-stone-600">
            What the department counted in its own annual reports. A gap means that year's report didn't print the number.
            Hover a bar to see the wording used that year.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((s) => <TrendChart key={s.label} s={s} years={[first, last]} />)}
          </div>
          <More count={rest.length} noun="figures"><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{rest.map((s) => <TrendChart key={s.label} s={s} years={[first, last]} />)}</div></More>
            </>
  );
}

/** Each plan from its annual reports, and what later reports say became of it. */
export function ReportPromises({ h, research }: { h: BodyHistory; research: boolean }) {
  const last = h.years.at(-1)!;
  const promises = h.promises ?? [];
  const t = tally(promises);
  const followed = promises.filter((p) => p.status !== "no_word");
  const shown = research ? promises : followed;
  const order: PromiseStatus[] = ["done", "in_progress", "repeated", "changed", "no_word"];
  return (
    <>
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
            </>
  );
}

/** Each year's own account, newest first. */
export function ReportYears({ h, research }: { h: BodyHistory; research: boolean }) {
  return (
    <>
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
          </>
  );
}

export const ReportSource = ({ h }: { h: BodyHistory }) => (
  <p className="text-xs text-stone-500">
    Source: the town's Annual Town Reports {h.years[0]}–{h.years.at(-1)}, read by AI into page-cited summaries. Status labels: {Object.values(STATUS_LABEL).join(", ")}.
  </p>
);

/** All of it in one fold of a board's page. A department's page (/departments/<id>) gives each part its own. */
export function BodyReports({ h, research }: { h: BodyHistory; research: boolean }) {
  const yearEnd = getYearEnd(h.body);
  return (
    <div>
      {h.series.length > 0 && <Part title="The numbers, year by year"><ReportNumbers h={h} research={research} /></Part>}
      {!!h.promises?.length && <Part title="Did it do what it said it would?"><ReportPromises h={h} research={research} /></Part>}
      {yearEnd && (
        <Part title={`What ${yearEnd.name} reported for ${yearEnd.year}`}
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
        </Part>
      )}

      <Part title="Year by year"><ReportYears h={h} research={research} /></Part>
      <div className="mt-6"><ReportSource h={h} /></div>
    </div>
  );
}
