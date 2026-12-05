import Link from "next/link";
import { Suspense } from "react";
import { getFiscalSummary, getLatestDigest, getMeetingHeadlines, getMeetings, getNews, getVacancies, type MeetingRow } from "@/lib/data";

// Milestone 1–2 overview: shows what the collectors have gathered so far.
// The real dashboard (Basics / Deep dive, budget charts, topics) is milestone 5.
export default function Home() {
  return (
    <div className="space-y-10">
      <section>
        <h1 className="text-2xl font-semibold">What&apos;s happening in Southborough</h1>
        <p className="mt-1 text-sm text-stone-600">
          Early preview. The full dashboard (budget charts, topics, simple and detailed views) comes next.
        </p>
      </section>

      <Suspense fallback={<Loading />}>
        <ThisWeek />
      </Suspense>

      <Section title="Coming up (next 2 weeks)">
        <Suspense fallback={<Loading />}>
          <Meetings from={0} to={14} empty="No upcoming meetings collected yet." />
        </Suspense>
      </Section>

      <Section title="Recent meetings (last 10 days)">
        <Suspense fallback={<Loading />}>
          <Meetings from={-10} to={-1} empty="No recent meetings collected yet." />
        </Suspense>
      </Section>

      <Section title="Local news (headlines link to the source)">
        <Suspense fallback={<Loading />}>
          <News />
        </Suspense>
      </Section>

      <Section title="Volunteer: open board & committee seats">
        <Suspense fallback={<Loading />}>
          <Vacancies />
        </Suspense>
      </Section>

      <Section title="Budget & tax data imported">
        <Suspense fallback={<Loading />}>
          <Fiscal />
        </Suspense>
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 border-b border-stone-200 pb-1 text-lg font-semibold text-[var(--brand)]">{title}</h2>
      {children}
    </section>
  );
}

function Loading() {
  return <p className="text-sm text-stone-400">Loading…</p>;
}

const fmtDate = (d: string) =>
  new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

async function ThisWeek() {
  const d = await getLatestDigest();
  if (!d)
    return (
      <p className="rounded-lg border border-dashed border-stone-300 p-4 text-sm text-stone-500">
        No weekly digest yet. It&apos;s written on Saturdays once meetings have AI summaries.
      </p>
    );
  const g = d.digest;
  return (
    <Section title={`This week (${fmtDate(g.range.start)} – ${fmtDate(g.range.end)})`}>
      <ol className="list-decimal space-y-1 pl-5 font-medium">
        {g.headlines.map((h, i) => <li key={i}>{h}</li>)}
      </ol>
      <p className="mt-3 text-stone-700">{g.basics}</p>
      {g.coming_up.length > 0 && (
        <div className="mt-4">
          <h3 className="font-semibold">Coming up</h3>
          <ul className="mt-1 text-sm">
            {g.coming_up.map((c, i) => (
              <li key={i}><span className="inline-block w-28 text-stone-500">{fmtDate(c.date)}</span>{c.body}: {c.what}</li>
            ))}
          </ul>
        </div>
      )}
      {(g.risks.length > 0 || g.opportunities.length > 0) && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 text-sm">
          {g.risks.length > 0 && <div><h3 className="font-semibold">Risks</h3><ul className="list-disc pl-5">{g.risks.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
          {g.opportunities.length > 0 && <div><h3 className="font-semibold">Opportunities</h3><ul className="list-disc pl-5">{g.opportunities.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
        </div>
      )}
      <p className="mt-3 text-xs text-stone-400">
        AI-written from {g.coverage.read.length} meeting summaries{g.coverage.not_read.length ? `; not yet summarized: ${g.coverage.not_read.join(", ")}` : ""}.
      </p>
    </Section>
  );
}

async function Meetings({ from, to, empty }: { from: number; to: number; empty: string }) {
  const rows = await getMeetings(from, to);
  if (!rows.length) return <p className="text-sm text-stone-500">{empty}</p>;
  const headlines = await getMeetingHeadlines(rows.map((r) => r.id));
  return (
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
      {rows.map((m: MeetingRow) => (
        <li key={m.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3">
          <span className="w-28 shrink-0 text-sm text-stone-500">{fmtDate(m.meeting_date)}</span>
          <Link href={`/meetings/${m.id}`}
            className={m.status === "canceled" ? "text-stone-400 line-through" : "font-medium hover:underline"}>
            {m.board}
          </Link>
          {m.status === "canceled" && <Badge>canceled</Badge>}
          {m.flags.includes("revised") && <Badge>revised</Badge>}
          <span className="ml-auto flex gap-3 text-sm">
            {m.docs.some((d) => d.kind === "transcript") && (
              <Link href={`/meetings/${m.id}`} className="text-[var(--brand)] underline-offset-2 hover:underline">transcript</Link>
            )}
            {m.docs.filter((d) => d.kind !== "transcript").map((d) => (
              <a key={d.kind + d.url} href={d.url} className="text-[var(--brand)] underline-offset-2 hover:underline">
                {d.kind}
              </a>
            ))}
            {m.video_urls.map((v) => (
              <a key={v} href={v} className="text-[var(--brand)] underline-offset-2 hover:underline">video</a>
            ))}
          </span>
          {headlines.get(m.id) && <p className="w-full pl-32 text-sm text-stone-600">{headlines.get(m.id)}</p>}
        </li>
      ))}
    </ul>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">{children}</span>;
}

async function News() {
  const rows = await getNews();
  if (!rows.length) return <p className="text-sm text-stone-500">No news collected in the last two weeks.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((n) => (
        <li key={n.id} className="flex flex-wrap items-baseline gap-x-3">
          <span className="w-28 shrink-0 text-sm text-stone-500">{n.published_at ? fmtDate(n.published_at.slice(0, 10)) : ""}</span>
          <a href={n.url} className="font-medium text-[var(--brand)] hover:underline">{n.title}</a>
          <span className="text-xs text-stone-500">{n.tags.slice(0, 3).join(" · ")}</span>
        </li>
      ))}
    </ul>
  );
}

async function Vacancies() {
  const v = await getVacancies();
  if (!v) return <p className="text-sm text-stone-500">The vacancy list hasn&apos;t been collected yet.</p>;
  return (
    <div>
      <p className="mb-3 text-sm text-stone-600">
        <strong className="text-stone-900">{v.total_open} open seats</strong> on {v.rows.length} boards and committees
        {v.as_of && <> (Town Clerk list as of {fmtDate(v.as_of)})</>}.
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {v.rows.map((r) => (
          <li key={r.board_name} className="rounded-lg border border-stone-200 bg-white px-3 py-2">
            <div className="flex justify-between gap-2">
              <span className="font-medium">{r.board_name}</span>
              <span className="text-sm text-stone-500">{r.open_seats}</span>
            </div>
            <p className="mt-0.5 text-xs text-stone-500">{r.detail}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function Fiscal() {
  const rows = await getFiscalSummary();
  if (!rows.length)
    return (
      <p className="text-sm text-stone-500">
        No Databank exports imported yet. Save CSV/XLSX exports from the DLS Municipal Databank to
        <code className="mx-1 rounded bg-stone-100 px-1">data/southborough-ma/inbox/databank/</code>.
      </p>
    );
  return (
    <ul className="text-sm">
      {rows.map((r) => (
        <li key={r.metric}>
          <code>{r.metric}</code> — FY{r.first_year}–FY{r.last_year} ({r.years} years)
        </li>
      ))}
    </ul>
  );
}
