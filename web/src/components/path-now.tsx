/**
 * Where a decision stands, condensed: what was last done, the step it is on, and what comes after, with every other
 * step folded underneath. The step it is on is the focus; a reader who wants the whole plan opens it.
 */
import { stepDate, type Step } from "@/lib/decision-path";
import { FoldLine } from "./fold";
import { StepBar } from "./topic-row";
import { BodyName, Icon } from "./visual";

type Next = { date: string | null; what: string; body: string | null; past: boolean; month?: boolean } | null;

const far = (d: string | null) => !!d && Math.abs(new Date(d.slice(0, 10) + "T12:00:00").getTime() - Date.now()) > 183 * 86_400_000;
const day = (s: Pick<Step, "date" | "month">) => stepDate(s, far(s.date));

function Side({ label, s, tone, anchorless }: { label: string; s: Step; tone: "done" | "later"; anchorless: boolean }) {
  return (
    <div className="flex gap-2.5 p-4 md:p-5">
      <span aria-hidden className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${tone === "done" ? "bg-[var(--status-done)] text-white" : "border-2 border-[var(--status-quiet)] bg-white"}`}>
        {tone === "done" && <Icon name="Check" size={12} strokeWidth={3} />}
      </span>
      <div className="min-w-0">
        <p className="text-xs text-stone-500"><span className="font-semibold text-stone-700">{label}</span> · {s.date ? day(s) : "no date yet"}</p>
        {s.anchor && !anchorless
          ? <a href={`#${s.anchor}`} className="block font-medium leading-snug text-stone-900 hover:underline">{s.label ?? s.what}</a>
          : <p className="line-clamp-3 font-medium leading-snug text-stone-900">{s.label ?? s.what}</p>}
        {s.who && <BodyName name={s.who} className="mt-1 text-sm text-stone-600" />}
      </div>
    </div>
  );
}

export function PathNow({ steps, next, roadmap, today, children }: {
  steps: Step[]; next: Next; /** The steps are a whole round, so "step 5 of 7" means something. */ roadmap: boolean; today: string;
  /** Every step, for the fold. */ children?: React.ReactNode;
}) {
  const at = steps.findIndex((s) => !s.done);
  const now = at >= 0 ? steps[at] : null;
  const last = steps.filter((s) => s.done).at(-1) ?? null;
  const after = at >= 0 ? steps[at + 1] ?? null : null;
  // The step itself when there is one; a topic without steps falls back to its next deadline.
  const head = now ? { date: now.date, month: now.month, title: now.label ?? null, what: now.what, who: now.who }
    : next && !next.past ? { date: next.date, month: next.month, title: null, what: next.what, who: next.body } : null;
  const passed = !!now?.overdue || (!!head?.date && !head.month && head.date < today);
  const held = !!now?.items?.some((r) => r.meeting_date === now.date);
  if (!last && !head) return <p className="rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-600">No next step has been announced yet.</p>;
  const cols = last && after ? "lg:grid-cols-[1fr_1.6fr_1fr]" : last ? "lg:grid-cols-[1fr_1.6fr]" : after ? "lg:grid-cols-[1.6fr_1fr]" : "";
  return (
    <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
      <div className={`grid ${cols}`}>
        {last && <Side label="Last done" s={last} tone="done" anchorless={!children} />}
        {head ? (
          <div className="order-first bg-[var(--brand)] p-4 text-white md:p-5 lg:order-none">
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">Next</span>
              <span className="font-display text-2xl font-semibold leading-none">{head.date ? day(head) : "No date yet"}</span>
              {head.who && <span className="text-sm text-white/75">{head.who}</span>}
            </p>
            {head.title && <p className="mt-2 font-semibold leading-snug">{head.title}</p>}
            <p className={`${head.title ? "mt-0.5" : "mt-2"} text-sm leading-relaxed text-white/90`}>{head.what}</p>
            {passed && <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-white/75"><Icon name="Clock" size={14} />
              {held ? "The meeting was held; no vote is on record yet." : "The date has passed; no meeting record of it yet."}</p>}
          </div>
        ) : <p className="p-4 text-sm text-stone-600 md:p-5">{roadmap ? "Every step of this round is done." : "No next step has been announced yet."}</p>}
        {after && <Side label="After that" s={after} tone="later" anchorless={!children} />}
      </div>
      {children && (
        <div className="border-t border-stone-200 px-4 py-3 md:px-5">
          {roadmap && <StepBar steps={steps} className="mb-2" />}
          <FoldLine line={<span className="text-sm font-medium text-[var(--brand)]">
            {roadmap ? `See all ${steps.length} steps and who decides` : steps.length ? "See the steps so far and who decides" : "See who decides"}</span>}>
            <div className="-ml-[21px] pt-3">{children}</div>
          </FoldLine>
        </div>
      )}
    </div>
  );
}
