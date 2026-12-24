import { fmtDate } from "./ui";
import type { TopicScore } from "@/lib/priority";

/** First clause of "who decides", without the parenthetical detail: "Town Meeting (…); Select Board (…)" → "Town Meeting, then Select Board". */
export function shortDecider(s: string | null | undefined, max = 3) {
  if (!s) return null;
  // "Capital Improvement and Planning Committee" is one body, not two.
  const parts = s.replace(/Improvement and Planning/g, "Improvement & Planning").split(/;\s*/).map((p) => p.replace(/\s*\([^)]*\)/g, "").replace(/^(the|and)\s+/i, "").trim()).filter(Boolean);
  // Keep pieces that read like a body's name ("Select Board", "Town Meeting"), not clauses.
  const uniq = [...new Set(parts.flatMap((p) => p.split(/,\s*(?:then\s+)?|\s+then\s+|\s+and\s+/))
    .map((p) => p.trim().replace(/[.:]$/, "").replace(/\s+(recommends?|votes?|decides?|approves?|reviews?)$/, "")).filter((p) => /^[A-Z]/.test(p) && p.length <= 40 && p.split(" ").length <= 6))];
  return uniq.slice(0, max).join(" → ") || null;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/** The topic's next step, or the most recent one if its date has passed. */
export function nextStep(t: Pick<TopicScore, "data">) {
  const d = t.data.next_deadline;
  if (!d) return null;
  const past = !!d.date && d.date < todayIso();
  return { ...d, past };
}

export function NextStep({ t, compact = false, step }: {
  t: Pick<TopicScore, "data">; compact?: boolean;
  /** The roadmap's next stage (`nextOf`), when the topic has a roadmap: it wins over data.next_deadline. */
  step?: ReturnType<typeof nextStep> | null;
}) {
  const n = step ?? nextStep(t);
  if (!n) return <p className="text-sm text-stone-500">No next step announced yet.</p>;
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{n.past ? "Latest step" : "What happens next"}</p>
      {n.date && (
        <p className={`mt-0.5 font-display text-lg font-semibold ${n.past ? "text-stone-600" : "text-[var(--brand)]"}`}>
          {"month" in n && n.month ? fmtDate(n.date, { month: "long", year: "numeric" }) : fmtDate(n.date, { weekday: "short", month: "long", day: "numeric" })}
        </p>
      )}
      <p className={`text-sm text-stone-700 ${compact ? "line-clamp-2 md:line-clamp-3" : ""}`}>{n.what}</p>
    </div>
  );
}

export function firstSentence(s: string | undefined | null, max = 220) {
  if (!s) return "";
  // Not after an initial or a short title: "the Margaret A. Neary School", "St. Mark's", "M.G.L. c. 40".
  const m = s.match(/^.*?(?<!\b[A-Z])(?<!\b(?:Mr|Mrs|Ms|Dr|St|No|vs|Rev|Jr|Sr|c|ch))[.!?](\s|$)/);
  const out = (m ? m[0] : s).trim();
  return out.length > max ? out.slice(0, max - 1).replace(/\s+\S*$/, "") + "…" : out;
}
