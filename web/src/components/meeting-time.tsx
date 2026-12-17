import { Icon, IconHeading } from "./visual";
import type { SpeakerGroup, TopicTime, WhoData } from "@/lib/speaking";
import type { IconName } from "@/lib/visual";

const mins = (sec: number) => Math.max(1, Math.round(sec / 60));

function Bar({ value, max }: { value: number; max: number }) {
  return (
    <span className="block h-2 w-full overflow-hidden rounded bg-stone-100" aria-hidden>
      <span className="block h-full rounded bg-[var(--brand)]/60" style={{ width: `${Math.max(3, (value / max) * 100)}%` }} />
    </span>
  );
}

/** "Where the time went": one bar per topic, from where each item comes up in the video. Both views. */
export function TimeByTopic({ topics, research, id, lead }: {
  topics: TopicTime[]; research: boolean; id?: string;
  /** Shown above the bars in the same card (the meeting page's video bar). */ lead?: React.ReactNode;
}) {
  const total = topics.reduce((n, t) => n + t.seconds, 0);
  const bars = topics.filter((t) => t.seconds > 0).length >= 2 && total >= 600;
  if (!bars && !lead) return null;
  const shown = topics.slice(0, 6);
  const max = Math.max(...shown.map((t) => t.seconds));
  return (
    <section id={id} aria-label="Where the time went" className="scroll-mt-28 rounded-lg border border-stone-200 bg-white p-4">
      <IconHeading icon="Video" className="mb-2 text-lg text-[var(--brand)]">Where the time went</IconHeading>
      {lead}
      {bars && <>
      <ul className={`space-y-1.5 text-sm ${lead ? "mt-4" : ""}`}>
        {shown.map((t) => (
          // Phones: name and minutes on one line, the bar under them. Wider: name, bar, minutes in one row.
          <li key={t.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_6rem]">
            <a href={t.href ?? `#item-${t.items[0]}`} className="truncate text-stone-900 hover:underline" title={t.title}>{t.title}</a>
            <span className="col-span-2 sm:order-none sm:col-span-1 order-last"><Bar value={t.seconds} max={max} /></span>
            <span className="text-right tabular-nums text-stone-600">about {mins(t.seconds)} min</span>
          </li>
        ))}
      </ul>
      {topics.length > shown.length && (
        <p className="mt-1.5 text-xs text-stone-500">{topics.length - shown.length} more topics, each shorter</p>
      )}
      {research && <p className="mt-2 text-xs text-stone-500">Estimated from where each item comes up in the video.</p>}
      </>}
    </section>
  );
}

/** "Who spoke": whole-meeting speaking time of named speakers (enhanced transcripts only). Research view. */
export function WhoSpoke({ who }: { who: WhoData }) {
  if (!who.named.length && !who.unknownCount) return null;
  const max = Math.max(1, ...who.named.map((s) => s.seconds), who.unknownSeconds);
  const row = (key: string, label: React.ReactNode, sec: number, muted = false) => (
    <li key={key} className="grid grid-cols-[minmax(0,1fr)_6rem_4rem] items-center gap-3">
      <span className={`truncate ${muted ? "text-stone-500" : "text-stone-900"}`}>{label}</span>
      <Bar value={sec} max={max} />
      <span className="text-right tabular-nums text-stone-600">{mins(sec)} min</span>
    </li>
  );
  return (
    <div>
      <IconHeading icon="Users" className="mb-1">Who spoke</IconHeading>
      <ul className="space-y-1 text-sm">
        {who.named.map((s) => row(s.name, <>{s.name}{s.role && <span className="text-stone-500"> · {s.role}</span>}</>, s.seconds))}
        {who.unknownCount > 0 && row("_others", <>Not yet identified ({who.unknownCount} {who.unknownCount === 1 ? "voice" : "voices"})</>, who.unknownSeconds, true)}
      </ul>
      <p className="mt-1.5 text-xs text-stone-500"><Icon name="MessagesSquare" size={11} className="mr-1 inline" />Told apart automatically from the audio; may be wrong.</p>
    </div>
  );
}

/** "Who's speaking" at the top of an enhanced transcript: named speakers grouped by what they were at this meeting
 * (the board, staff, other boards, applicants, the public), each with their role. Roles come from the rosters and
 * minutes in effect on the meeting date, or from the person who named the speakers. */
export function WhoIsSpeaking({ data }: { data: { groups: SpeakerGroup[]; noRole: SpeakerGroup["people"]; unknownCount: number } }) {
  if (!data.groups.length && !data.noRole.length) return null;
  const person = (p: SpeakerGroup["people"][number]) => (
    <li key={p.name}><span className="text-stone-900">{p.name}</span>{p.role && <span className="text-stone-500"> · {p.role}</span>}</li>
  );
  return (
    <div className="mb-3 rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm">
      <IconHeading icon="Users" className="mb-2">Who&apos;s speaking</IconHeading>
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {data.groups.map((g) => (
          <div key={g.key}>
            <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-stone-600">
              <Icon name={g.icon as IconName} size={13} className="text-stone-500" />{g.label}
            </p>
            <ul className="mt-1 space-y-0.5">{g.people.map(person)}</ul>
          </div>
        ))}
      </div>
      {data.noRole.length > 0 && (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-stone-600">
            <Icon name="CircleHelp" size={13} className="text-stone-500" />Role not known
          </p>
          <p className="mt-1 text-stone-900">{data.noRole.map((p) => p.name).join(", ")}</p>
        </div>
      )}
      <p className="mt-2 text-xs text-stone-500">
        Roles as of this meeting, from the town&apos;s rosters and minutes, or from what the speaker said.
        {data.unknownCount > 0 ? ` ${data.unknownCount} ${data.unknownCount === 1 ? "voice is" : "voices are"} not identified yet.` : ""}
      </p>
    </div>
  );
}
