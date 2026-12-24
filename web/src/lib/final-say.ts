/**
 * Who makes the final decision on something a board took up, read by rule from the words in a meeting summary's
 * `decided_by_body` ("Planning Board (public hearing), then Annual Town Meeting", "Voters at the May election").
 * The furthest step named wins: an election, then Town Meeting, then another board, then this board itself.
 */
export type FinalSay = { kind: "voters" | "town-meeting" | "board" | "other" | "own"; key: string; name: string };
export type NamedBody = { slug: string; name: string; /** Every name it goes by. */ names: string[] };

export const normName = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
const TOWN_MEETING = /\btown meeting\b/i, POLLS = /\b(ballot|town election|(?:annual|special|may|state) election|at the polls)\b/i, VOTERS = /\bvoters?\b/i;

/** Every name, longest first, worked out once per list of bodies: a busy board asks hundreds of times. */
const sorted = new WeakMap<NamedBody[], { n: string; b: NamedBody }[]>();
function namesOf(bodies: NamedBody[]) {
  let names = sorted.get(bodies);
  if (!names) sorted.set(bodies, names = bodies.flatMap((b) => b.names.map((n) => ({ n: normName(n), b }))).filter((x) => x.n.length > 2).sort((a, b) => b.n.length - a.n.length));
  return names;
}

/** The bodies named in a phrase, in the order they are named; a longer name hides a shorter one inside it. */
export function bodiesNamed(phrase: string, bodies: NamedBody[]): NamedBody[] {
  let hay = ` ${normName(phrase)} `;
  const found = new Map<NamedBody, number>();
  for (const { n, b } of namesOf(bodies)) {
    const at = hay.indexOf(` ${n} `);
    if (at < 0) continue;
    found.set(b, Math.min(at, found.get(b) ?? Infinity));
    hay = hay.slice(0, at + 1) + "_".repeat(n.length) + hay.slice(at + 1 + n.length);
  }
  return [...found.entries()].sort((a, b) => a[1] - b[1]).map(([b]) => b);
}

export function finalSay(phrase: string, own: string, bodies: NamedBody[]): FinalSay {
  const tm = TOWN_MEETING.test(phrase);
  if (POLLS.test(phrase) || (VOTERS.test(phrase) && !tm)) return { kind: "voters", key: "voters", name: "Voters at an election" };
  if (tm) return { kind: "town-meeting", key: "town-meeting", name: "Town Meeting" };
  const named = bodiesNamed(phrase, bodies);
  if (!named.length) return { kind: "other", key: normName(phrase), name: phrase.replace(/\s*\([^)]*\)/g, "").trim() || phrase };
  // "Select Board, then the Planning Board": the last step decides. Two boards side by side: the other one is news here.
  const last = /\bthen\b/i.test(phrase) ? named[named.length - 1] : named.find((b) => b.slug !== own) ?? named[0];
  return last.slug === own ? { kind: "own", key: own, name: last.name } : { kind: "board", key: last.slug, name: last.name };
}

/** Housekeeping votes: true for minutes, adjourning and going into executive session, which say nothing about its work. */
export const isRoutine = (title: string) => /\bminutes\b|\badjourn|\bexecutive session\b|\bnext meeting\b|\bmeeting (?:dates?|schedule)\b/i.test(title);

/** "M.G.L. c. 44, § 55C" → the law on the Legislature's site. Null for a chapter outside the titles below. */
export function lawUrl(law: string | null | undefined): string | null {
  const m = law?.match(/\bc(?:h(?:apter)?)?\.?\s*(\d+)([A-Z]{0,2})\b(?:\s*,?\s*(?:§|s(?:ec(?:tion)?)?\.?)\s*(\d+[A-Z]*(?:½)?))?/i);
  if (!m) return null;
  const n = +m[1];
  const title = n >= 39 && n <= 49 ? "VII" : n >= 111 && n <= 114 ? "XVI" : n >= 115 && n <= 123 ? "XVII" : n >= 128 && n <= 132 ? "XIX" : null;
  return title && `https://malegislature.gov/Laws/GeneralLaws/PartI/Title${title}/Chapter${n}${m[2].toUpperCase()}${m[3] ? `/Section${m[3].toUpperCase()}` : ""}`;
}
