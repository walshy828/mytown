"use client";

import { Download } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { FilterMenu } from "@/components/filter-menu";
import { Icon, StatusPill } from "@/components/visual";
import { type Asset, type AssetKind, type Fact, KIND, KIND_ORDER, LAND_SECTIONS, type Link as Cite, MISSING_LABEL, type MissingField, num, OWNER_LABEL, shortDept, usd } from "@/lib/assets-shared";

export type AssetRow = Asset & { dept: string; deptName: string; /** The department's or board's page. */ deptHref: string | null };

type Column = {
  key: string; label: string; /** For sorting; null sorts last either way. */ value: (r: AssetRow) => string | number | null | undefined;
  text: (r: AssetRow) => string | null; /** Which missing field an empty cell stands for. */ needs?: MissingField;
  number?: boolean; /** Folded into the line under the name on a phone. */ wide?: boolean;
};
const C = {
  name: { key: "name", label: "Name", value: (r) => r.name, text: (r) => r.name },
  kind: { key: "kind", label: "Type", value: (r) => KIND_ORDER.indexOf(r.kind), text: (r) => KIND[r.kind].label, wide: true },
  dept: { key: "dept", label: "Department", value: (r) => shortDept(r.deptName), text: (r) => shortDept(r.deptName), wide: true },
  year: { key: "year", label: "Year", value: (r) => r.year, text: (r) => (r.year ? String(r.year) : null), needs: "year", number: true },
  address: { key: "address", label: "Where", value: (r) => r.address?.replace(/^\d+\s+/, ""), text: (r) => r.address ?? null, needs: "address", wide: true },
  sqft: { key: "sqft", label: "Size (sq ft)", value: (r) => r.sqft, text: (r) => (r.sqft ? num(r.sqft) : null), needs: "sqft", number: true },
  assessed: { key: "assessed", label: "Assessed value", value: (r) => r.assessed, text: (r) => (r.assessed ? usd(r.assessed) : null), number: true, wide: true },
  use: { key: "use", label: "Used for", value: (r) => (r.section ? LAND_SECTIONS[r.section].short : null), text: (r) => (r.section ? LAND_SECTIONS[r.section].short : null), wide: true },
  acres: { key: "acres", label: "Acres", value: (r) => r.acres, text: (r) => (r.acres ? num(r.acres, 2) : null), needs: "acres", number: true },
  cost: { key: "cost", label: "Cost new", value: (r) => r.cost, text: (r) => (r.cost ? usd(r.cost) : null), number: true, wide: true },
} satisfies Record<string, Column>;
/** Each kind has the columns that say something about it, and starts sorted by the one that matters most. */
const VIEW: Record<AssetKind | "all", { columns: Column[]; by: string }> = {
  all: { columns: [C.name, C.kind, C.dept, C.year], by: "kind" },
  building: { columns: [C.name, C.address, { ...C.year, label: "Built", wide: true }, C.sqft, C.assessed], by: "sqft" },
  land: { columns: [C.name, C.use, C.address, C.acres], by: "acres" },
  vehicle: { columns: [C.name, C.dept, C.year, C.cost], by: "year" },
  equipment: { columns: [C.name, C.dept, C.year, C.cost], by: "year" },
};
const FIRST = 15;

const compare = (c: Column, down: boolean) => (a: AssetRow, b: AssetRow) => {
  const x = c.value(a), y = c.value(b);
  if (x == null || y == null) return x == null ? (y == null ? a.name.localeCompare(b.name) : 1) : -1;
  const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true });
  return (down ? -d : d) || (b.sqft ?? b.acres ?? b.year ?? 0) - (a.sqft ?? a.acres ?? a.year ?? 0) || a.name.localeCompare(b.name);
};
const plain = (r: AssetRow) => [r.name, r.what, r.notes, r.address, r.deptName, KIND[r.kind].label, KIND[r.kind].plural, r.section && LAND_SECTIONS[r.section].title, r.owner && OWNER_LABEL[r.owner], r.year]
  .filter(Boolean).join(" ").toLowerCase();

const csv = (rows: AssetRow[]) =>
  [["Name", "Type", "What it is", "Department", "Address", "Used for", "Year", "Square feet", "Acres", "Assessed value (building)", "Cost new", "Owner", "Notes", "Details missing", "Source", "Source link"],
    ...rows.map((r) => [r.name, KIND[r.kind].label, r.what, r.deptName, r.address, r.section && LAND_SECTIONS[r.section].title, r.year, r.sqft, r.acres, r.assessed, r.cost,
      r.owner ? OWNER_LABEL[r.owner] : "Town", r.notes, r.missing.map((m) => MISSING_LABEL[m]).join("; "), r.cite.label, r.cite.href.startsWith("/") ? window.location.origin + r.cite.href : r.cite.href])]
    // A leading = + - @ would run as a formula in a spreadsheet.
    .map((line) => line.map((v) => `"${String(v ?? "").replace(/^(?=[=+\-@])/, "'").replace(/"/g, '""')}"`).join(",")).join("\r\n");

function CiteLink({ c }: { c: Cite }) {
  const cls = "text-[var(--brand)] hover:underline";
  return /^https?:/.test(c.href) ? <a href={c.href} className={cls} rel="noreferrer">{c.label}</a> : <Link href={c.href} className={cls}>{c.label}</Link>;
}

/** Lines grouped under short headings, each with its source in Research. */
export function FactGroups({ facts, research }: { facts: Fact[]; research: boolean }) {
  return (
    <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
      {[...new Set(facts.map((f) => f.group))].map((g) => (
        <div key={g}>
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{g}</p>
          <ul className="mt-1 space-y-1.5 text-sm text-stone-700">
            {facts.filter((f) => f.group === g).map((f, i) => <li key={i}>{f.text}{research && <span className="text-xs"> (<CiteLink c={f.cite} />)</span>}</li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Everything the town owns in one list: search every word (the write-ups too), pick a kind and a department, sort any
 * column, open a row for its detail, download what is showing. The choices stay in the address (?kind=, ?q=, ?dept=,
 * ?missing=1), and a link to #<asset id> clears them, opens that row and goes to it.
 */
export function AssetList({ rows, research }: { rows: AssetRow[]; research: boolean }) {
  const sp = useSearchParams();
  const fromUrl = (p: { get(k: string): string | null }) => ({
    q: p.get("q") ?? "", kind: (KIND_ORDER as string[]).includes(p.get("kind") ?? "") ? (p.get("kind") as AssetKind) : ("all" as const), dept: p.get("dept") ?? "", missing: p.get("missing") === "1",
  });
  const [f, setF] = useState<{ q: string; kind: AssetKind | "all"; dept: string; missing: boolean }>(() => fromUrl(sp));
  const [sort, setSort] = useState<{ by: string; down: boolean } | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [whole, setWhole] = useState(false);
  const [target, setTarget] = useState<string | null>(null);

  // Follow the address when a link on the page changes it, not when this list wrote it.
  const now = sp.toString(), seen = useRef(now);
  useEffect(() => {
    if (now === seen.current) return;
    seen.current = now;
    setF(fromUrl(new URLSearchParams(now))); setSort(null); setWhole(false);
  }, [now]);
  const pick = (next: Partial<typeof f>) => { setF((v) => ({ ...v, ...next })); if (next.kind) setSort(null); setWhole(false); };
  useEffect(() => {
    const t = setTimeout(() => {
      const u = new URL(window.location.href);
      const put = (k: string, v: string) => { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); };
      put("q", f.q.trim()); put("kind", f.kind === "all" ? "" : f.kind); put("dept", f.dept); put("missing", f.missing ? "1" : "");
      if (u.search === window.location.search) return;
      seen.current = u.searchParams.toString();
      window.history.replaceState(null, "", u);
    }, 250);
    return () => clearTimeout(t);
  }, [f]);

  useEffect(() => {
    const go = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!rows.some((r) => r.id === id)) return;
      setF({ q: "", kind: "all", dept: "", missing: false }); setSort(null); setWhole(true); setOpen((o) => new Set(o).add(id)); setTarget(id);
    };
    go();
    window.addEventListener("hashchange", go);
    // The same link again changes no hash, so no event comes.
    const again = (e: MouseEvent) => { const a = (e.target as Element).closest?.('a[href^="#"]'); if (a && a.getAttribute("href") === window.location.hash) go(); };
    document.addEventListener("click", again);
    return () => { window.removeEventListener("hashchange", go); document.removeEventListener("click", again); };
  }, [rows]);
  useEffect(() => {
    if (!target) return;
    document.getElementById(target)?.scrollIntoView({ block: "center" });
    const t = setTimeout(() => setTarget(null), 2500);
    return () => clearTimeout(t);
  }, [target]);

  const text = useMemo(() => new Map(rows.map((r) => [r.id, { short: plain(r), facts: (r.facts ?? []).map((x) => x.text.toLowerCase()).join(" ") }])), [rows]);
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const matched = rows.filter((r) => {
    const t = text.get(r.id)!;
    return (!f.dept || r.dept === f.dept) && (!f.missing || r.missing.length > 0) && words.every((w) => t.short.includes(w) || t.facts.includes(w));
  });
  const view = VIEW[f.kind];
  const by = sort?.by ?? view.by, down = sort ? sort.down : by !== "kind";
  const shown = matched.filter((r) => f.kind === "all" || r.kind === f.kind).sort(compare(view.columns.find((c) => c.key === by) ?? C.name, down));
  const visible = whole ? shown : shown.slice(0, FIRST);
  const filtered = !!(f.q.trim() || f.dept || f.missing || f.kind !== "all");
  const departments = [...new Map(rows.map((r) => [r.dept, r.deptName]))].map(([key, name]) => ({ key, label: shortDept(name), href: `/assets?dept=${key}#list`, count: rows.filter((r) => r.dept === key).length }));
  const cols = view.columns.length + (research ? 1 : 0);
  const order = (c: Column) => setSort({ by: c.key, down: by === c.key ? !down : !!c.number });

  const download = () => {
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv(shown)], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: "town-assets.csv" }).click();
    URL.revokeObjectURL(url);
  };
  const cell = (r: AssetRow, c: Column) => c.text(r) ?? (c.needs && r.missing.includes(c.needs) ? <StatusPill kind="open">{MISSING_LABEL[c.needs]} needed</StatusPill> : <span className="text-stone-400">—</span>);
  /** When a search word is only in a row's write-up, the line it is in. */
  const hit = (r: AssetRow) => {
    const w = words.find((x) => !text.get(r.id)!.short.includes(x));
    return w ? r.facts?.find((x) => x.text.toLowerCase().includes(w))?.text : undefined;
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input type="search" aria-label="Search town assets" placeholder="Search a name, street, make or anything in the notes" value={f.q} onChange={(e) => pick({ q: e.target.value })}
          className="min-h-10 w-full rounded-full border border-stone-300 bg-white px-4 text-sm sm:w-96" />
        <FilterMenu label="Department" all="All" allHref="/assets#list" current={f.dept || null} options={departments} onPick={(dept) => pick({ dept })} />
        <button type="button" aria-pressed={f.missing} onClick={() => pick({ missing: !f.missing })}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border border-dashed px-3 text-sm ${f.missing ? "border-[var(--brand)] bg-[var(--brand)]/5 font-medium text-stone-900" : "border-stone-400 bg-white text-stone-700 hover:border-stone-500"}`}>
          <Icon name="CircleDashed" size={14} />Details missing
        </button>
        <button type="button" onClick={download} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3 text-sm text-stone-700 hover:border-stone-400 sm:ml-auto"><Download size={14} aria-hidden />Download</button>
      </div>
      <div role="group" aria-label="Type" className="mb-2 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none]">
        {(["all", ...KIND_ORDER] as const).map((k) => {
          const on = f.kind === k, n = k === "all" ? matched.length : matched.filter((r) => r.kind === k).length;
          return (
            <button key={k} type="button" aria-pressed={on} onClick={() => pick({ kind: k })}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border px-3 text-sm ${on ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-stone-200 bg-white text-stone-700 hover:border-stone-300"}`}>
              {k !== "all" && <Icon name={KIND[k].icon} size={14} />}{k === "all" ? "Everything" : k === "land" ? "Land" : KIND[k].plural}
              <span className={`text-xs tabular-nums ${on ? "text-white/80" : "text-stone-500"}`}>{n}</span>
            </button>
          );
        })}
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-600">
        <p aria-live="polite" className="tabular-nums">{shown.length ? `${visible.length < shown.length ? `First ${visible.length} of ${shown.length}` : shown.length === 1 ? "1 item" : `All ${shown.length} items`}` : "Nothing matches"}{f.missing ? " with a detail missing" : ""}</p>
        {filtered && <button type="button" className="font-medium text-[var(--brand)] hover:underline" onClick={() => pick({ q: "", kind: "all", dept: "", missing: false })}>Clear</button>}
        {/* On a phone some columns fold away, and their headings with them. */}
        <label className="ml-auto sm:hidden">Sort by{" "}
          <select className="min-h-9 rounded-md border border-stone-300 bg-white px-1.5 text-sm" value={`${by}|${down ? 1 : 0}`} onChange={(e) => { const [k, d] = e.target.value.split("|"); setSort({ by: k, down: d === "1" }); }}>
            {view.columns.flatMap((c) => [false, true].map((d) => <option key={`${c.key}|${d}`} value={`${c.key}|${d ? 1 : 0}`}>{c.label} {d ? "▼" : "▲"}</option>))}
          </select>
        </label>
      </div>
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500">
            <tr>
              {view.columns.map((c) => (
                <th key={c.key} aria-sort={by === c.key ? (down ? "descending" : "ascending") : "none"} className={`px-3 py-1 font-medium ${c.number ? "text-right" : ""} ${c.wide ? "max-sm:hidden" : ""}`}>
                  <button type="button" onClick={() => order(c)} className={`min-h-8 whitespace-nowrap font-medium hover:text-stone-900 ${by === c.key ? "text-stone-900" : ""}`}>
                    {c.label}<span aria-hidden className="ml-1">{by === c.key ? (down ? "▼" : "▲") : "↕"}</span>
                  </button>
                </th>
              ))}
              {research && <th className="px-3 py-1 font-medium max-md:hidden">Source</th>}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const more = !!(r.facts?.length || r.notes || r.page), on = open.has(r.id), found = hit(r);
              const what = r.what && !r.name.toLowerCase().includes(r.what.toLowerCase()) ? r.what : null;
              const under = view.columns.filter((c) => c.wide).map((c) => c.text(r)).filter(Boolean).join(" · ");
              return (
                <Fragment key={r.id}>
                  <tr id={r.id} className={`scroll-mt-32 border-t border-stone-100 align-top first:border-0 ${target === r.id ? "bg-[var(--accent)]/20" : "hover:bg-stone-50"}`}>
                    <th scope="row" className="px-3 py-2 font-normal">
                      <span className="flex items-start gap-1.5">
                        <Icon name={KIND[r.kind].icon} size={15} className="mt-0.5 shrink-0 text-[var(--brand)]" />
                        <span className="min-w-0">
                          {more ? (
                            <button type="button" aria-expanded={on} aria-controls={`${r.id}-more`} onClick={() => setOpen((o) => { const s = new Set(o); if (!s.delete(r.id)) s.add(r.id); return s; })}
                              className="text-left font-medium text-[var(--brand)] hover:underline">
                              {r.name}<span aria-hidden className={`ml-1 inline-block text-xs text-stone-500 transition-transform ${on ? "rotate-180" : ""}`}>▾</span>
                            </button>
                          ) : <span className="font-medium text-stone-900">{r.name}</span>}
                          {r.owner && <span className="ml-1.5 whitespace-nowrap rounded border border-stone-300 px-1 text-[11px] text-stone-600">{OWNER_LABEL[r.owner]}</span>}
                          {what && <span className="block text-stone-600">{what}</span>}
                          {r.missing.includes("what") && <span className="block"><StatusPill kind="open">Description needed</StatusPill></span>}
                          {under && <span className="block text-xs text-stone-500 sm:hidden">{under}</span>}
                          {found && !on && <span className="mt-0.5 block text-xs text-stone-500">In the details: {found}</span>}
                        </span>
                      </span>
                    </th>
                    {view.columns.slice(1).map((c) => (
                      <td key={c.key} className={`px-3 py-2 ${c.number ? "text-right tabular-nums" : "text-stone-600"} ${c.wide ? "max-sm:hidden" : ""}`}>{cell(r, c)}</td>
                    ))}
                    {research && <td className="px-3 py-2 text-xs max-md:hidden"><CiteLink c={r.cite} /></td>}
                  </tr>
                  {more && on && (
                    <tr id={`${r.id}-more`}>
                      <td colSpan={cols} className="bg-stone-50/70 px-4 pb-4 pt-2 sm:pl-9">
                        {r.notes && <p className="mb-2 text-sm text-stone-700">{r.notes}</p>}
                        {!!r.facts?.length && <FactGroups facts={r.facts} research={research} />}
                        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                          {r.page && <Link href={r.page.href} className="font-medium text-[var(--brand)] hover:underline">{r.page.label} →</Link>}
                          {r.deptHref && <Link href={r.deptHref} className="text-[var(--brand)] hover:underline">{shortDept(r.deptName)}</Link>}
                          {research && <span className="text-xs text-stone-500 md:hidden">Source: <CiteLink c={r.cite} /></span>}
                        </p>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!shown.length && <tr><td colSpan={cols} className="px-4 py-6 text-stone-600">Nothing on the list matches. Try fewer words, or look at <a href="#missing" className="text-[var(--brand)] hover:underline">what is missing</a>.</td></tr>}
          </tbody>
        </table>
      </div>
      {visible.length < shown.length && (
        <button type="button" onClick={() => setWhole(true)} className="mt-3 text-sm font-medium text-[var(--brand)] hover:underline">Show all {shown.length} ▾</button>
      )}
      {f.kind === "building" && <p className="mt-2 text-xs text-stone-500">Size is the town&apos;s own figure where it gives one, otherwise the assessor&apos;s; the two often differ. Assessed value is the building without its land.</p>}
      {(f.kind === "vehicle" || f.kind === "equipment") && <p className="mt-2 text-xs text-stone-500">Cost new is from the town&apos;s insurance schedule. Items from other lists have none.</p>}
    </div>
  );
}
