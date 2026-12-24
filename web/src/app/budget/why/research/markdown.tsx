import Link from "next/link";

/** Enough Markdown for content/taxes/research.md, which we write ourselves: headings, tables, lists, links, bold, rules. */
export const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function inline(text: string): React.ReactNode[] {
  return text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) => {
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      const [, label, href] = link;
      const cls = "text-[var(--brand)] underline";
      if (href.endsWith(".csv")) return <a key={i} href={href} className={cls}>{label}</a>;
      if (href.startsWith("/")) return <Link key={i} href={href} className={cls}>{label}</Link>;
      // other documents in the repo are not pages
      return href.startsWith("http") ? <a key={i} href={href} className={cls} target="_blank" rel="noreferrer">{label}</a> : label;
    }
    if (part.startsWith("**")) return <b key={i}>{inline(part.slice(2, -2))}</b>;
    if (part.startsWith("`")) return <code key={i} className="rounded bg-stone-100 px-1 text-[0.9em] break-all">{part.slice(1, -1)}</code>;
    return part;
  });
}

const cells = (row: string) => row.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function Markdown({ source }: { source: string }) {
  const blocks = source.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className="space-y-3 text-sm leading-relaxed text-stone-700">
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        const heading = block.match(/^(#{1,4}) (.+)$/);
        if (heading) {
          const level = heading[1].length;
          if (level === 1) return <h2 key={i} id={slug(heading[2])} className="scroll-mt-28 pt-4 text-xl font-semibold text-stone-900">{heading[2]}</h2>;
          if (level === 2) return <h3 key={i} id={slug(heading[2])} className="scroll-mt-28 border-b border-stone-200 pb-1 pt-3 text-lg font-semibold text-[var(--brand)]">{heading[2]}</h3>;
          return <h4 key={i} className="pt-2 font-semibold text-stone-900">{heading[2]}</h4>;
        }
        if (block === "---") return <hr key={i} className="border-stone-300" />;
        if (lines[0].startsWith("|")) {
          const [head, , ...rows] = lines;
          return (
            <div key={i} className="overflow-x-auto">
              <table className="min-w-full border-collapse text-sm tabular-nums">
                <thead><tr>{cells(head).map((c, j) => <th key={j} className="border-b border-stone-300 px-2 py-1 text-left font-semibold">{inline(c)}</th>)}</tr></thead>
                <tbody>{rows.map((r, k) => <tr key={k}>{cells(r).map((c, j) => <td key={j} className="border-b border-stone-100 px-2 py-1 align-top">{inline(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        if (/^(-|\d+\.) /.test(lines[0])) {
          const List = lines[0].startsWith("-") ? "ul" : "ol";
          return <List key={i} className={`space-y-1 pl-5 ${List === "ul" ? "list-disc" : "list-decimal"}`}>{lines.map((l, k) => <li key={k}>{inline(l.replace(/^(-|\d+\.) /, ""))}</li>)}</List>;
        }
        return <p key={i}>{inline(lines.join(" "))}</p>;
      })}
    </div>
  );
}
