import Link from "next/link";
import { Card, PageHeader, Section } from "@/components/ui";
import { Icon } from "@/components/visual";
import { SITE } from "@/lib/site";
import type { IconName } from "@/lib/visual";

export const metadata = { title: "How this site works", description: SITE.description };

/** What the site is, where its content comes from and what AI does (linked from Home and the footer). Hand-written:
 *  check it when the sources, the AI passes, the ranking (lib/priority.ts) or reader counting (lib/views.ts) change. */
const SOURCES: { icon: IconName; what: string; from: string }[] = [
  { icon: "ClipboardList", what: "Agendas, packets and minutes", from: "The town's Agenda Center and the boards' shared folders" },
  { icon: "Video", what: "Meeting videos", from: "Transcripts of the recordings on YouTube. Most are automatic captions, which mishear names and numbers" },
  { icon: "Files", what: "Reports, budgets and notices", from: "The town's website, including its News Flash posts" },
  { icon: "Banknote", what: "Tax, budget and school figures", from: "State databases, the U.S. Census, and the town and school budget books" },
  { icon: "School", what: "School newsletters", from: "Posts the schools have made public" },
  { icon: "IdCard", what: "Town staff", from: "Names, job titles and departments from a list the town released under the public records law. Pay is not copied, and casual and seasonal workers are not named" },
  { icon: "History", what: "Town history", from: "The town's 2000 historic survey, the Southborough Historical Society, town records, MySouthborough and Wikipedia. AI wrote the entries from those sources, which are listed in Research view" },
  { icon: "Newspaper", what: "Local news", from: "MySouthborough posts, used as background and named when we rely on them. They are not town records" },
];

const AI_WRITES = [
  "Meeting summaries and headlines",
  "Topic pages: what it is, why it matters, what happens next",
  "Plain-language guides to agendas and Town Meeting articles",
  "Descriptions of what each board does",
];
const RULES_DO = [
  "Copying tax, budget and enrollment figures from their source",
  "Listing meetings, board members and open seats",
  "Checking that dollar figures and percentages on topic pages appear in the source they cite",
  "Ranking topics",
];

function Points({ icon, title, items }: { icon: IconName; title: string; items: string[] }) {
  return (
    <Card>
      <h3 className="flex items-center gap-2 font-semibold text-stone-900"><Icon name={icon} size={18} className="text-[var(--brand)]" />{title}</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-stone-700">{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </Card>
  );
}

const link = "text-[var(--brand)] underline";

export default function HowItWorksPage() {
  return (
    <div className="max-w-4xl">
      <PageHeader title="How this site works" />
      <div className="space-y-9 text-[15px] leading-relaxed text-stone-700">
        <div className="rounded-xl border border-stone-300 bg-white p-4 md:p-5">
          <p className="font-display text-lg font-semibold text-[var(--brand-ink)]">{SITE.notTheTown}</p>
          <p className="mt-1.5">
            {SITE.name} is an independent site. The town doesn&apos;t run it, pay for it, review it or approve it. For official
            information, deadlines and forms, go to <a href="https://www.southboroughma.gov" className={link}>southboroughma.gov</a> or
            contact the town office concerned.
          </p>
        </div>

        <Section title="What it does">
          <p>
            A single town decision can take months and pass through several boards. The record of it ends up spread over agendas, packets,
            minutes, reports and hours of video. This site gathers those public records and uses AI to connect them, so you can see what the town is
            working on, how it got here, what it costs and what happens next.
          </p>
        </Section>

        <Section title="Where the information comes from">
          <ul className="grid gap-3 sm:grid-cols-2">
            {SOURCES.map((s) => (
              <li key={s.what} className="flex gap-3 rounded-lg border border-stone-200 bg-white p-3.5">
                <Icon name={s.icon} size={20} className="mt-0.5 text-[var(--brand)]" />
                <span><span className="block font-semibold text-stone-900">{s.what}</span><span className="block text-sm text-stone-600">{s.from}</span></span>
              </li>
            ))}
          </ul>
          <p className="mt-3">The site checks for new records every day. A new meeting can take longer to show up, because its video and captions have to be posted first.</p>
        </Section>

        <Section title="What AI does, and what it doesn't">
          <div className="grid gap-3 sm:grid-cols-2">
            <Points icon="Sparkles" title="AI writes" items={AI_WRITES} />
            <Points icon="ListChecks" title="Fixed rules handle" items={RULES_DO} />
          </div>
          <p className="mt-3">
            <strong className="text-stone-900">AI makes mistakes.</strong> It can mishear a name, miss a point or get the emphasis wrong. Most of what it writes
            is published without a person reading it first. That is why pages link to the agenda, document page or moment in the video they came from. Check
            the source before you rely on something, and don&apos;t treat a summary as the official minutes.
          </p>
        </Section>

        <Section title="How topics are ranked">
          <p>
            <Link href="/topics" className={link}>Topics</Link>, including the Southborough Five on the home page, are ranked by a formula. A topic rises when boards
            discuss it often and recently, when the Select Board or Town Meeting takes it up, and when more money or a bigger tax effect is at stake.
            How many people read a topic can add a little. An editor can also raise a topic, and its page says so. A high rank means a lot is
            happening. It isn&apos;t an opinion on what the town should do.
          </p>
        </Section>

        <Section title="People and privacy">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Officials, staff and applicants may be named for what they say in public meetings. In our notes on who argued what, residents are shown only as &ldquo;Resident&rdquo;.</li>
            <li>The police activity page leaves out names and home addresses.</li>
            <li>You don&apos;t need an account. We count how many people read each topic using a random ID in a cookie, without storing your name or IP address, and we skip the count if your browser sends a Do Not Track or Global Privacy Control signal.</li>
            <li>Other cookies only remember your choices on this site, such as Simple or Research, the schools and boards you follow, and that you have seen the tour.</li>
            <li>A plan you build on the Borrowing page (costs, years, your own projects, saved scenarios) stays in that browser tab until you close it. It is never sent to us.</li>
          </ul>
        </Section>

        {(SITE.runBy || SITE.email) && (
          <Section title="Who runs it, and how to report a mistake" id="contact">
            {SITE.runBy && <p>{SITE.runBy}</p>}
            {SITE.email && <p className="mt-1.5">Found something wrong? Write to <a href={`mailto:${SITE.email}`} className={link}>{SITE.email}</a> with a link to the page.</p>}
          </Section>
        )}
      </div>
    </div>
  );
}
