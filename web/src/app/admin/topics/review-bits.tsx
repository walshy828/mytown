import { type Freshness, freshness } from "@/lib/topics-admin";

const STYLE: Record<Freshness, string> = {
  recent: "bg-emerald-50 text-emerald-800",
  quiet: "bg-amber-50 text-amber-800",
  stale: "bg-stone-100 text-stone-600",
  undated: "bg-stone-100 text-stone-500",
};
const LABEL: Record<Freshness, string> = { recent: "recent", quiet: "quiet", stale: "stale", undated: "no date" };
const TIP: Record<Freshness, string> = {
  recent: "Came up within the last year",
  quiet: "Last came up one to three years ago",
  stale: "Nothing in over three years",
  undated: "None of its evidence has a date",
};

/** "3 years ago", "5 months ago", "this month". */
export function ago(d: string | null | undefined): string {
  if (!d) return "";
  const months = Math.round((Date.now() - new Date(`${d}T00:00:00`).getTime()) / (30.44 * 86_400_000));
  if (months < 1) return "this month";
  if (months < 18) return `${months} month${months === 1 ? "" : "s"} ago`;
  const years = Math.round(months / 12);
  return `${years} years ago`;
}

export function FreshBadge({ last }: { last: string | null | undefined }) {
  const f = freshness(last);
  return <span title={TIP[f]} className={`rounded px-1.5 text-xs ${STYLE[f]}`}>{LABEL[f]}</span>;
}

/** First → last, with how long ago the last one was. */
export function Span({ first, last }: { first: string | null; last: string | null }) {
  if (!last) return <span className="text-xs text-stone-400">no dates</span>;
  return (
    <span className="text-xs text-stone-500">
      {first && first !== last ? <>{first} → </> : null}{last} <span className="text-stone-400">({ago(last)})</span>
    </span>
  );
}

/** ts_headline output marks matches with «…»; show them highlighted without trusting the text as HTML. */
export function Snippet({ text }: { text: string }) {
  const parts = text.split(/«|»/);
  return <>{parts.map((s, i) => (i % 2 ? <mark key={i} className="rounded bg-amber-100 px-0.5">{s}</mark> : s))}</>;
}
