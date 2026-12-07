import { GLOSSARY, LEAN_NOTE, type ChartHelp } from "@/lib/budget-help";

/**
 * A small "?" that shows a tooltip on hover, keyboard focus or tap. CSS only (group-hover / focus-within),
 * so it works in server components with no client JavaScript.
 */
export function Help({ children, label = "What does this mean?", align = "left" }: {
  children: React.ReactNode; label?: string; align?: "left" | "right" | "center";
}) {
  const pos = align === "right" ? "right-0" : align === "center" ? "left-1/2 -translate-x-1/2" : "left-0";
  return (
    <span className="group relative inline-flex align-middle">
      <button type="button" aria-label={label}
        className="ml-1 inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-stone-300 bg-white text-[10px] font-semibold leading-none text-stone-500 hover:border-[var(--brand)] hover:text-[var(--brand)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]">
        ?
      </button>
      <span role="tooltip"
        className={`pointer-events-none absolute top-full hidden z-30 mt-1.5 w-60 whitespace-normal max-w-[80vw] rounded-md border border-stone-200 bg-white p-3 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-stone-700 shadow-lg group-hover:block group-focus-within:block ${pos}`}>
        {children}
      </span>
    </span>
  );
}

/** A budget word with its definition one tap away: <Term k="levy-limit">levy limit</Term>. */
export function Term({ k, children, align }: { k: keyof typeof GLOSSARY | string; children: React.ReactNode; align?: "left" | "right" | "center" }) {
  const g = GLOSSARY[k];
  if (!g) return <>{children}</>;
  return (
    <span className="whitespace-nowrap">
      <span className="border-b border-dotted border-stone-400">{children}</span>
      <Help label={`What is ${g.term.toLowerCase()}?`} align={align}>
        <strong className="block text-stone-900">{g.term}</strong>{g.text}
      </Help>
    </span>
  );
}

const LEAN_ARROW = { "up-bad": "▲", "up-good": "▲", neutral: "↔" } as const;

/**
 * The always-available explanation under a chart, as four small cards: what it is, why it matters,
 * which way is better, and what to watch for. The heading colors make each card scannable at a glance.
 */
export function HowToRead({ help }: { help: ChartHelp }) {
  const lean = help.lean === "up-bad" ? "text-red-700 bg-red-50" : help.lean === "up-good" ? "text-emerald-700 bg-emerald-50" : "text-stone-600 bg-stone-100";
  return (
    <details className="group/how mt-3 text-xs text-stone-600">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full border border-stone-200 px-2.5 py-1 text-stone-600 hover:border-stone-300 hover:text-stone-900 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="text-[10px] text-stone-400 transition-transform group-open/how:rotate-90">▶</span>
        How to read this
      </summary>
      <div className="mt-2 grid gap-2 leading-relaxed sm:grid-cols-2">
        <Tile title="What it is" accent="border-sky-400" heading="text-sky-800">{help.what}</Tile>
        {help.why && <Tile title="Why it matters" accent="border-violet-400" heading="text-violet-800">{help.why}</Tile>}
        <Tile title="Which way is better" accent="border-emerald-500" heading="text-emerald-800">
          <span className={`mb-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${lean}`}><span aria-hidden>{LEAN_ARROW[help.lean]}</span>{LEAN_NOTE[help.lean]}</span>
          {help.good && <span className="block">{help.good}</span>}
        </Tile>
        {help.watch && <Tile title="Watch for" accent="border-amber-500" heading="text-amber-800">{help.watch}</Tile>}
      </div>
    </details>
  );
}

function Tile({ title, accent, heading, children }: { title: string; accent: string; heading: string; children: React.ReactNode }) {
  return (
    <section className={`rounded-md border-l-4 bg-stone-50 p-2.5 ${accent}`}>
      <h4 className={`mb-0.5 text-[11px] font-semibold uppercase tracking-wide ${heading}`}>{title}</h4>
      <div>{children}</div>
    </section>
  );
}
