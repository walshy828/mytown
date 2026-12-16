import { Icon, IconHeading } from "./visual";
import type { TopicTime, WhoData } from "@/lib/speaking";

const mins = (sec: number) => Math.max(1, Math.round(sec / 60));

function Bar({ value, max }: { value: number; max: number }) {
  return (
    <span className="block h-2 w-full overflow-hidden rounded bg-stone-100" aria-hidden>
      <span className="block h-full rounded bg-[var(--brand)]/60" style={{ width: `${Math.max(3, (value / max) * 100)}%` }} />
    </span>
  );
}

/** "Where the time went": one bar per topic, from where each item comes up in the video. Both views. */
export function TimeByTopic({ topics, research }: { topics: TopicTime[]; research: boolean }) {
  const total = topics.reduce((n, t) => n + t.seconds, 0);
  if (topics.filter((t) => t.seconds > 0).length < 2 || total < 600) return null;
  const shown = topics.slice(0, 6);
  const max = Math.max(...shown.map((t) => t.seconds));
  return (
    <section aria-label="Where the time went" className="rounded-lg border border-stone-200 bg-white p-4">
      <IconHeading icon="Video" className="mb-2">Where the time went</IconHeading>
      <ul className="space-y-1.5 text-sm">
        {shown.map((t) => (
          <li key={t.key} className="grid grid-cols-[minmax(0,1fr)_7rem_5.5rem] items-center gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_6rem]">
            <a href={t.href ?? `#item-${t.items[0]}`} className="truncate text-stone-900 hover:underline" title={t.title}>{t.title}</a>
            <Bar value={t.seconds} max={max} />
            <span className="text-right tabular-nums text-stone-600">about {mins(t.seconds)} min</span>
          </li>
        ))}
      </ul>
      {topics.length > shown.length && (
        <p className="mt-1.5 text-xs text-stone-500">{topics.length - shown.length} more topics, each shorter</p>
      )}
      {research && <p className="mt-2 text-xs text-stone-500">Estimated from where each item comes up in the video.</p>}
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
        {who.named.map((s) => row(s.name, s.name, s.seconds))}
        {who.unknownCount > 0 && row("_others", <>Not yet identified ({who.unknownCount} {who.unknownCount === 1 ? "voice" : "voices"})</>, who.unknownSeconds, true)}
      </ul>
      <p className="mt-1.5 text-xs text-stone-500"><Icon name="MessagesSquare" size={11} className="mr-1 inline" />Told apart automatically from the audio; may be wrong.</p>
    </div>
  );
}
