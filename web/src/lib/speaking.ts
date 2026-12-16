/**
 * Where a meeting's time went, and who spoke. Pure computation from the summary items' transcript_times and the
 * transcript text; no AI, no database. Estimates only: an item's stamps say where it comes up, never where it ends.
 */

export const LINE_RE = /^\[(\d+):(\d{2}):(\d{2})\]\s?(.*)$/;
/** "Speaker 2: ..." or "Kathryn Cook: ..." at the start of an enhanced (Whisper) transcript line (after the stamp). */
export const SPEAKER_RE = /^(Speaker \d+|[A-Z][\w.'’-]*(?: [A-Z][\w.'’-]*){0,3}): (.*)$/;

const MAX_STRETCH = 20 * 60;
const UNKNOWN_END = 5 * 60;
const MAX_LINE = 3 * 60;

export const toSec = (t: string) => {
  const p = t.split(":").map(Number);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : 0;
};

export type TimedItem = { transcript_times: string[]; editor_removed?: unknown };
export type Window = [number, number];

/**
 * The stretches of the video each item owns. Every stamp (of any non-removed item, 0:00:00 ignored) owns the time
 * until the next later stamp; the last runs to endSec (5 minutes if unknown); no stretch is longer than 20 minutes.
 * Stamps at the same second share that stretch between their items.
 */
export function itemWindows(items: TimedItem[], endSec?: number): Map<number, Window[]> {
  const stamps: { t: number; i: number }[] = [];
  items.forEach((it, i) => {
    if (it.editor_removed) return;
    for (const s of it.transcript_times ?? []) {
      const t = toSec(s);
      if (t > 0) stamps.push({ t, i });
    }
  });
  stamps.sort((a, b) => a.t - b.t || a.i - b.i);
  const out = new Map<number, Window[]>();
  const add = (i: number, w: Window) => {
    if (w[1] > w[0]) out.set(i, [...(out.get(i) ?? []), w]);
  };
  let k = 0;
  while (k < stamps.length) {
    let e = k;
    while (e + 1 < stamps.length && stamps[e + 1].t === stamps[k].t) e++;
    const t = stamps[k].t;
    const next = e + 1 < stamps.length ? stamps[e + 1].t : endSec && endSec > t ? endSec : t + UNKNOWN_END;
    const len = Math.min(next - t, MAX_STRETCH);
    const group = [...new Set(stamps.slice(k, e + 1).map((x) => x.i))];
    const share = len / group.length;
    group.forEach((i, g) => add(i, [t + g * share, t + (g + 1) * share]));
    k = e + 1;
  }
  return out;
}

const span = (ws: Window[]) => ws.reduce((n, [a, b]) => n + (b - a), 0);

/** Estimated seconds per item index. */
export function itemMinutes(items: TimedItem[], endSec?: number): Map<number, number> {
  return new Map([...itemWindows(items, endSec)].map(([i, ws]) => [i, span(ws)]));
}

export type TopicRef = { id: string; title: string; href: string | null };
export type TopicTime = { key: string; title: string; href: string | null; seconds: number; items: number[] };

/** Seconds per topic (items sharing a topic add up), biggest first. */
export function topicMinutes(
  items: (TimedItem & { topic_id?: string; topic?: string })[],
  topicOf: Record<number, TopicRef> | undefined,
  endSec?: number,
): TopicTime[] {
  const mins = itemMinutes(items, endSec);
  const groups = new Map<string, TopicTime>();
  items.forEach((it, i) => {
    const sec = mins.get(i);
    if (!sec) return;
    const t = topicOf?.[i] ?? { id: it.topic_id ?? "", title: it.topic ?? "", href: null };
    const key = t.id || `item-${i}`;
    const g = groups.get(key);
    if (g) { g.seconds += sec; g.items.push(i); }
    else groups.set(key, { key, title: t.title || it.topic || "Other", href: t.href, seconds: sec, items: [i] });
  });
  return [...groups.values()].sort((a, b) => b.seconds - a.seconds);
}

export type SpeakerLine = { t: number; speaker: string };

/** "[h:mm:ss] Name: text" lines → who was speaking from when. Lines without a speaker label are skipped. */
export function parseSpeakerLines(body: string): SpeakerLine[] {
  const out: SpeakerLine[] = [];
  for (const line of body.split("\n")) {
    const m = LINE_RE.exec(line);
    if (!m) continue;
    const sp = SPEAKER_RE.exec(m[4]);
    if (sp) out.push({ t: Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]), speaker: sp[1] });
  }
  return out;
}

/** Seconds per speaker inside the windows. A line lasts until the next line (at most 3 minutes). */
export function voicesFor(lines: SpeakerLine[], windows: Window[], endSec?: number): { speaker: string; seconds: number }[] {
  const by = new Map<string, number>();
  lines.forEach((l, k) => {
    const nextT = k + 1 < lines.length ? lines[k + 1].t : endSec ?? l.t + 10;
    const end = Math.min(nextT, l.t + MAX_LINE);
    for (const [a, b] of windows) {
      const o = Math.min(end, b) - Math.max(l.t, a);
      if (o > 0) by.set(l.speaker, (by.get(l.speaker) ?? 0) + o);
    }
  });
  return [...by].map(([speaker, seconds]) => ({ speaker, seconds })).sort((a, b) => b.seconds - a.seconds);
}

export const isUnidentified = (speaker: string) => /^Speaker \d+$/.test(speaker);

export type ItemVoices = { voices: { name: string; seconds: number }[]; others: boolean };

/** Top 3 named speakers with at least 30 s in the item; `others` when unidentified voices spoke 30 s or more. */
export function mainVoices(lines: SpeakerLine[], windows: Window[], endSec?: number): ItemVoices {
  const all = voicesFor(lines, windows, endSec);
  const voices = all.filter((v) => !isUnidentified(v.speaker) && v.seconds >= 30).slice(0, 3).map((v) => ({ name: v.speaker, seconds: v.seconds }));
  const others = all.filter((v) => isUnidentified(v.speaker)).reduce((n, v) => n + v.seconds, 0) >= 30;
  return { voices, others };
}

export type SpeakerStat = { label: string; name: string | null; seconds: number | null; turns: number | null };
export type WhoData = { named: { name: string; seconds: number }[]; unknownCount: number; unknownSeconds: number };

/** Whole-meeting totals from `meta.speakers`: named speakers with a minute or more, and the unidentified lumped. */
export function whoSpoke(speakers: Record<string, SpeakerStat> | undefined | null): WhoData | null {
  const all = Object.values(speakers ?? {});
  if (!all.length) return null;
  const named = all.filter((s) => s.name && (s.seconds ?? 0) >= 60)
    .map((s) => ({ name: s.name as string, seconds: s.seconds ?? 0 })).sort((a, b) => b.seconds - a.seconds);
  const unknown = all.filter((s) => !s.name);
  return { named, unknownCount: unknown.length, unknownSeconds: unknown.reduce((n, s) => n + (s.seconds ?? 0), 0) };
}

/** Meeting length: the transcript's own duration, else its last stamp. */
export function endOf(durationS: unknown, body: string): number | undefined {
  if (typeof durationS === "number" && durationS > 0) return durationS;
  let last = 0;
  for (const line of body.split("\n")) {
    const m = LINE_RE.exec(line);
    if (m) last = Math.max(last, Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
  }
  return last > 0 ? last : undefined;
}
