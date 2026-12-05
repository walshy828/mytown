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

/** The always-available explanation under a chart: what it is, what's good, what to watch. */
export function HowToRead({ help }: { help: ChartHelp }) {
  return (
    <details className="mt-2 text-xs text-stone-600">
      <summary className="cursor-pointer text-stone-500">How to read this</summary>
      <dl className="mt-2 space-y-1.5 leading-relaxed">
        <div><dt className="inline font-medium text-stone-800">What it is: </dt><dd className="inline">{help.what}</dd></div>
        <div><dt className="inline font-medium text-stone-800">Which way is better: </dt><dd className="inline">{LEAN_NOTE[help.lean]}.{help.good ? ` ${help.good}` : ""}</dd></div>
        {help.watch && <div><dt className="inline font-medium text-stone-800">Watch for: </dt><dd className="inline">{help.watch}</dd></div>}
      </dl>
    </details>
  );
}
