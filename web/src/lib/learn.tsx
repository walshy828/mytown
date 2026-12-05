import "server-only";
import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import type { ReactNode } from "react";

/** Explainers live in web/content/learn/*.md (frontmatter: title, summary, order). */
const DIR = path.join(process.cwd(), "content", "learn");

export type Explainer = { slug: string; title: string; summary: string; order: number; body: string };

function parse(slug: string, raw: string): Explainer {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(raw);
  const meta: Record<string, string> = {};
  if (m) for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, "$1");
  }
  return { slug, title: meta.title ?? slug, summary: meta.summary ?? "", order: Number(meta.order ?? 99), body: m ? raw.slice(m[0].length) : raw };
}

export function listExplainers(): Explainer[] {
  return fs.readdirSync(DIR).filter((f) => f.endsWith(".md"))
    .map((f) => parse(f.replace(/\.md$/, ""), fs.readFileSync(path.join(DIR, f), "utf8")))
    .sort((a, b) => a.order - b.order);
}

export function getExplainer(slug: string): Explainer | null {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const file = path.join(DIR, `${slug}.md`);
  return fs.existsSync(file) ? parse(slug, fs.readFileSync(file, "utf8")) : null;
}

// ---------- tiny Markdown → React (headings, paragraphs, lists, tables, **bold**, [links](url)) ----------

function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0, m: RegExpExecArray | null, k = key;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<strong key={k++} className="font-semibold text-stone-900">{inline(m[1], k * 100)}</strong>);
    else {
      const href = m[3];
      const cls = "text-[var(--brand)] underline-offset-2 hover:underline";
      out.push(href.startsWith("/")
        ? <Link key={k++} href={href} className={cls}>{m[2]}</Link>
        : <a key={k++} href={href} className={cls} rel="noopener">{m[2]}</a>);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source }: { source: string }) {
  const blocks = source.trim().split(/\n{2,}/);
  return (
    <div className="space-y-4 leading-relaxed text-stone-700">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (/^## /.test(b)) return <h2 key={i} className="pt-2 text-xl font-semibold text-[var(--brand)]">{inline(b.slice(3))}</h2>;
        if (/^### /.test(b)) return <h3 key={i} className="font-semibold text-stone-900">{inline(b.slice(4))}</h3>;
        if (lines.every((l) => /^\s*[-*] /.test(l)))
          return <ul key={i} className="list-disc space-y-1 pl-5">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*] /, ""))}</li>)}</ul>;
        if (lines.every((l) => /^\d+\. /.test(l)))
          return <ol key={i} className="list-decimal space-y-1 pl-5">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\d+\. /, ""))}</li>)}</ol>;
        if (lines.length >= 2 && lines.every((l) => l.trim().startsWith("|"))) {
          const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
          const [head, , ...rows] = lines;
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b border-stone-300">{cells(head).map((c, j) => <th key={j} className="py-2 pr-4 font-semibold">{inline(c)}</th>)}</tr></thead>
                <tbody>{rows.map((r, j) => <tr key={j} className="border-b border-stone-100 align-top">{cells(r).map((c, k) => <td key={k} className="py-2 pr-4">{inline(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        return <p key={i}>{inline(lines.join(" "))}</p>;
      })}
    </div>
  );
}
