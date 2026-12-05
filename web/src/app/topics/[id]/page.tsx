import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Card, CATEGORY, DecisionNext, fmtDate, fmtLong, Loading, Section, usd } from "@/components/ui";
import { getTopic } from "@/lib/dashboard";

export default function TopicPage({ params }: PageProps<"/topics/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Topic params={params} />
    </Suspense>
  );
}

const unitFmt = (v: number, unit: string) =>
  unit === "usd" ? usd(v) : unit === "pct" ? `${v}%` : unit === "usd_per_1000" ? `$${v.toFixed(2)} per $1,000` : v.toLocaleString("en-US");

async function Topic({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getTopic(decodeURIComponent(id));
  if (!t) notFound();
  const data = t.topic?.data ?? {};
  const title = t.topic?.title ?? t.items[0]?.item.topic ?? id;

  // Without a digest-maintained page yet, build the timeline from meeting summaries.
  const timeline = t.events.length
    ? t.events.map((e) => ({ date: e.event_date, body: e.body, entry: e.entry, meeting_id: e.meeting_id }))
    : t.items.map((r) => ({ date: r.meeting_date, body: r.board, entry: `${r.item.title}: ${r.item.summary}`, meeting_id: r.meeting_id }));
  const numbers = data.key_numbers?.length
    ? data.key_numbers.map((k) => ({ label: k.label, value: unitFmt(k.value, k.unit), est: k.is_estimate, as_of: k.as_of }))
    : t.items.flatMap((r) => r.item.amounts.map((a) => ({ label: a.label, value: usd(a.amount_usd), est: a.is_estimate, as_of: r.meeting_date })));
  const open = t.items.find((r) => ["scheduled", "discussed"].includes(r.item.decision.status) && (r.item.decision.next_step || r.item.decision.decide_by));
  const risks = data.risks ?? [...new Set(t.items.flatMap((r) => r.item.risks))];
  const opps = data.opportunities ?? [...new Set(t.items.flatMap((r) => r.item.opportunities))];

  return (
    <article className="space-y-8">
      <div>
        <Link href="/topics" className="text-sm text-stone-500 hover:underline">← Topics</Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{title}</h1>
        {data.what_it_is && <p className="mt-2 max-w-3xl text-lg text-stone-700">{data.what_it_is}</p>}
        {data.why_it_matters && <p className="mt-2 max-w-3xl text-stone-600"><strong>Why it matters:</strong> {data.why_it_matters}</p>}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <p className="text-sm text-stone-500">Next step</p>
          {data.next_deadline ? (
            <p className="mt-1 font-medium">{data.next_deadline.date ? fmtLong(data.next_deadline.date) + ": " : ""}{data.next_deadline.what}</p>
          ) : open ? (
            <p className="mt-1 font-medium"><DecisionNext d={open.item.decision} /></p>
          ) : (
            <p className="mt-1 text-stone-500">None scheduled</p>
          )}
        </Card>
        <Card>
          <p className="text-sm text-stone-500">Who decides</p>
          <p className="mt-1 font-medium">{data.who_decides ?? open?.item.decision.decided_by_body ?? "Not stated yet"}</p>
        </Card>
        <Card>
          <p className="text-sm text-stone-500">Discussed at</p>
          <p className="mt-1 font-medium">{new Set(t.items.map((r) => r.meeting_id)).size} summarized meeting{new Set(t.items.map((r) => r.meeting_id)).size === 1 ? "" : "s"}</p>
        </Card>
      </div>

      {numbers.length > 0 && (
        <Section title="Key numbers">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {numbers.map((n, i) => (
              <li key={i} className="rounded-lg border border-stone-200 bg-white p-4">
                <p className="text-xl font-semibold">{n.est ? "~" : ""}{n.value}</p>
                <p className="text-sm text-stone-600">{n.label}</p>
                <p className="text-xs text-stone-400">{n.est ? "estimate" : ""}{n.est && n.as_of ? " · " : ""}{n.as_of ? `as of ${n.as_of}` : ""}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Timeline">
        <ol className="relative space-y-4 border-l border-stone-300 pl-5">
          {timeline.map((e, i) => (
            <li key={i}>
              <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-[var(--brand)]" aria-hidden />
              <p className="text-sm text-stone-500">{fmtDate(e.date, { month: "short", day: "numeric", year: "numeric" })}{e.body ? ` · ${e.body}` : ""}</p>
              <p className="text-stone-800">{e.entry}</p>
              {e.meeting_id && <Link href={`/meetings/${e.meeting_id}`} className="text-xs text-[var(--brand)] hover:underline">Meeting details →</Link>}
            </li>
          ))}
        </ol>
      </Section>

      {(risks.length > 0 || opps.length > 0) && (
        <div className="grid gap-8 md:grid-cols-2">
          {risks.length > 0 && <Section title="Risks"><ul className="list-disc space-y-1 pl-5 text-sm">{risks.map((r, i) => <li key={i}>{r}</li>)}</ul></Section>}
          {opps.length > 0 && <Section title="Opportunities"><ul className="list-disc space-y-1 pl-5 text-sm">{opps.map((r, i) => <li key={i}>{r}</li>)}</ul></Section>}
        </div>
      )}

      {data.open_questions && data.open_questions.length > 0 && (
        <Section title="Open questions"><ul className="list-disc space-y-1 pl-5 text-sm">{data.open_questions.map((q, i) => <li key={i}>{q}</li>)}</ul></Section>
      )}

      {t.items.length > 0 && (
        <Section title="Mentions in meeting summaries">
          <ul className="space-y-2">
            {t.items.map((r, i) => {
              const cat = CATEGORY[r.item.category] ?? CATEGORY.nice;
              return (
                <li key={i} className="text-sm">
                  <Link href={`/meetings/${r.meeting_id}`} className="font-medium hover:underline">{r.item.title}</Link>{" "}
                  <Badge tone={cat.tone}>{cat.label}</Badge>
                  <span className="text-stone-500"> · {r.board}, {fmtDate(r.meeting_date)}</span>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
    </article>
  );
}
