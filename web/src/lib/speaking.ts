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

export type ItemVoices = { voices: { name: string; seconds: number; role?: string | null }[]; others: boolean };

/** Top 3 named speakers with at least 30 s in the item; `others` when unidentified voices spoke 30 s or more. */
export function mainVoices(lines: SpeakerLine[], windows: Window[], endSec?: number, roles?: Map<string, SpeakerRole>): ItemVoices {
  const all = voicesFor(lines, windows, endSec);
  const voices = all.filter((v) => !isUnidentified(v.speaker) && v.seconds >= 30).slice(0, 3)
    .map((v) => ({ name: v.speaker, seconds: v.seconds, role: roles?.get(v.speaker)?.role ?? null }));
  const others = all.filter((v) => isUnidentified(v.speaker)).reduce((n, v) => n + v.seconds, 0) >= 30;
  return { voices, others };
}

/** What a speaker was at this meeting (worker/towndigest/speaker_roles.py): chair, member, liaison of this board;
 * staff; a member of another board; the applicant's side; the public; other. */
export type RoleKind = "chair" | "member" | "liaison" | "staff" | "official_guest" | "applicant" | "public" | "other";
export type SpeakerHintClip = { at: string; secs: number; why: string; before?: string; turn: string };
export type SpeakerHints = {
  status?: string;
  voice?: { name: string; score: number }[];
  note?: string | null;
  conflict?: string | null;
  ai?: { name?: string; confidence?: string; quote?: string; role?: string; role_kind?: string } | null;
  clips?: SpeakerHintClip[];
};
export type SpeakerStat = {
  label: string; name: string | null; seconds: number | null; turns: number | null;
  role?: string | null; role_kind?: RoleKind | null; role_source?: string | null;
  hints?: SpeakerHints | null;
};
export type SpeakerRole = { role: string; kind: RoleKind };
export type WhoData = { named: { name: string; seconds: number; role?: string | null }[]; unknownCount: number; unknownSeconds: number };

/** Transcript label ("Kathryn Cook") → the role that speaker had at this meeting. */
export function speakerRoles(speakers: Record<string, SpeakerStat> | undefined | null): Map<string, SpeakerRole> {
  const out = new Map<string, SpeakerRole>();
  for (const s of Object.values(speakers ?? {})) {
    if (s.role && !out.has(s.label)) out.set(s.label, { role: s.role, kind: (s.role_kind ?? "other") as RoleKind });
  }
  return out;
}

/** Groups for "Who's speaking", in this order; icons are identity, not status (docs/visual-language.md). */
export const ROLE_GROUPS: { key: string; kinds: RoleKind[]; label: string; icon: "Gavel" | "Briefcase" | "Landmark" | "Building" | "House" | "Circle" }[] = [
  { key: "board", kinds: ["chair", "member", "liaison"], label: "The board", icon: "Gavel" },
  { key: "staff", kinds: ["staff"], label: "Staff", icon: "Briefcase" },
  { key: "guests", kinds: ["official_guest"], label: "From other boards", icon: "Landmark" },
  { key: "applicant", kinds: ["applicant"], label: "Applicants and their teams", icon: "Building" },
  { key: "public", kinds: ["public"], label: "Residents and the public", icon: "House" },
  { key: "other", kinds: ["other"], label: "Others", icon: "Circle" },
];

export type SpeakerGroup = { key: string; label: string; icon: string; people: { name: string; role: string | null; seconds: number }[] };

/** Named speakers grouped by role (board first: chair, vice-chair, then by talk time); one row per person even when
 * the diarizer split them in two. `noRole`: named but no role known; `unknown*`: speakers without a name. */
export function speakerGroups(speakers: Record<string, SpeakerStat> | undefined | null):
  { groups: SpeakerGroup[]; noRole: SpeakerGroup["people"]; unknownCount: number; unknownSeconds: number } | null {
  const all = Object.values(speakers ?? {});
  if (!all.length) return null;
  const byName = new Map<string, { name: string; role: string | null; kind: RoleKind | null; seconds: number }>();
  for (const s of all) {
    if (!s.name) continue;
    const cur = byName.get(s.name);
    if (cur) { cur.seconds += s.seconds ?? 0; if (!cur.role && s.role) { cur.role = s.role; cur.kind = s.role_kind ?? "other"; } }
    else byName.set(s.name, { name: s.name, role: s.role ?? null, kind: s.role ? (s.role_kind ?? "other") : null, seconds: s.seconds ?? 0 });
  }
  const rank = (p: { kind: RoleKind | null; role: string | null }) =>
    p.kind === "chair" ? 0 : /^vice/i.test(p.role ?? "") ? 1 : p.kind === "member" ? 2 : 3;
  const people = [...byName.values()];
  const groups = ROLE_GROUPS.map((g) => ({
    key: g.key, label: g.label, icon: g.icon,
    people: people.filter((p) => p.kind && g.kinds.includes(p.kind))
      .sort((a, b) => (g.key === "board" ? rank(a) - rank(b) : 0) || b.seconds - a.seconds)
      .map(({ name, role, seconds }) => ({ name, role, seconds })),
  })).filter((g) => g.people.length);
  const noRole = people.filter((p) => !p.kind).sort((a, b) => b.seconds - a.seconds).map(({ name, seconds }) => ({ name, role: null, seconds }));
  const unknown = all.filter((s) => !s.name);
  return { groups, noRole, unknownCount: unknown.length, unknownSeconds: unknown.reduce((n, s) => n + (s.seconds ?? 0), 0) };
}

/** Whole-meeting totals from `meta.speakers`: named speakers with a minute or more, and the unidentified lumped. */
export function whoSpoke(speakers: Record<string, SpeakerStat> | undefined | null): WhoData | null {
  const all = Object.values(speakers ?? {});
  if (!all.length) return null;
  const named = all.filter((s) => s.name && (s.seconds ?? 0) >= 60)
    .map((s) => ({ name: s.name as string, seconds: s.seconds ?? 0, role: s.role ?? null })).sort((a, b) => b.seconds - a.seconds);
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
