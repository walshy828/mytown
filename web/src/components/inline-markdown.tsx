import Link from "next/link";
import type { ReactNode } from "react";

/** Only links that go somewhere safe: a page here, a web page, or an email address. Anything else stays as typed. */
const SAFE = /^(?:\/(?!\/)|#|https?:\/\/|mailto:)/i;

/**
 * **bold** and [links](url) in one line of text, for the guides (lib/learn.tsx) and editor text (editor-blocks.tsx).
 * `leaf` renders the plain text between them, e.g. with glossary terms (<Rich>).
 */
export function inlineMarkdown(text: string, leaf: (plain: string) => ReactNode = (s) => s): ReactNode[] {
  const out: ReactNode[] = [];
  const add = (s: string) => { if (s) out.push(<span key={out.length}>{leaf(s)}</span>); };
  let last = 0;
  for (const m of text.matchAll(/\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    const href = m[3];
    if (href && !SAFE.test(href)) continue;
    add(text.slice(last, m.index));
    const cls = "text-[var(--brand)] underline-offset-2 hover:underline";
    out.push(m[1]
      ? <strong key={out.length} className="font-semibold text-stone-900">{inlineMarkdown(m[1], leaf)}</strong>
      : href.startsWith("/")
        ? <Link key={out.length} href={href} className={cls}>{m[2]}</Link>
        : <a key={out.length} href={href} className={cls} rel="noopener">{m[2]}</a>);
    last = m.index + m[0].length;
  }
  add(text.slice(last));
  return out;
}
