import { Term } from "@/components/help";
import { GLOSSARY } from "@/lib/budget-help";

const MARK = /\{\{([a-z0-9-]+)(?:\|([^}]+))?\}\}/g;

/**
 * Plain text from the planning yaml with glossary markup: `{{circuit-breaker}}` or `{{circuit-breaker|Circuit Breaker}}`
 * becomes a <Term> (dotted underline, tap for the definition). Mark a term once per block, at its first use; the
 * worker's `schools --check` fails on a key that isn't in GLOSSARY (lib/budget-help.ts).
 */
export function Rich({ children }: { children: string }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of children.matchAll(MARK)) {
    out.push(children.slice(last, m.index));
    out.push(<Term key={m.index} k={m[1]}>{m[2] ?? GLOSSARY[m[1]]?.term ?? m[1]}</Term>);
    last = m.index + m[0].length;
  }
  out.push(children.slice(last));
  return <>{out}</>;
}
