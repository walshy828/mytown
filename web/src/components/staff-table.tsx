"use client";

import { Download, List, Table2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

/** One person, or one casual job as a count (name is null). */
export type StaffRow = { name: string | null; count: number; role: string; department: string };

type Column = "name" | "role" | "department";
const COLUMNS: { key: Column; label: string }[] = [{ key: "name", label: "Name" }, { key: "role", label: "Role" }, { key: "department", label: "Department" }];

const nameText = (r: StaffRow) => r.name ?? `${r.count}, not named`;
// By last name; counts go after the people.
const sortKey: Record<Column, (r: StaffRow) => string> = {
  name: (r) => (r.name ? `0${r.name.split(" ").at(-1)} ${r.name}` : `1${r.role}`),
  role: (r) => r.role,
  department: (r) => r.department,
};

const csv = (rows: StaffRow[]) =>
  [["Name", "Role", "Department", "People"], ...rows.map((r) => [r.name ?? "Not named", r.role, r.department, String(r.count)])]
    .map((line) => line.map((v) => `"${v.replace(/"/g, '""')}"`).join(",")).join("\r\n");

/** Town staff two ways: by department (`list`, drawn on the server) or one table to sort, search and export. */
export function StaffViews({ list, rows, notes }: { list: React.ReactNode; rows: StaffRow[]; notes: { department: string; note: string }[] }) {
  const params = useSearchParams();
  const [table, setTable] = useState(params.get("as") === "table");
  const [text, setText] = useState(params.get("q") ?? "");
  const [department, setDepartment] = useState(params.get("dept") ?? "");
  const [sort, setSort] = useState<{ by: Column; down: boolean }>({ by: "department", down: false });

  // The view and filters stay in the address, so a link shows the same thing.
  const keep = (next: { table?: boolean; text?: string; department?: string }) => {
    const v = { table, text, department, ...next };
    setTable(v.table); setText(v.text); setDepartment(v.department);
    const q = new URLSearchParams();
    if (v.table) q.set("as", "table");
    if (v.table && v.text) q.set("q", v.text);
    if (v.table && v.department) q.set("dept", v.department);
    window.history.replaceState(null, "", q.size ? `?${q}` : window.location.pathname);
  };

  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows
    .filter((r) => (!department || r.department === department) && words.every((w) => `${nameText(r)} ${r.role} ${r.department}`.toLowerCase().includes(w)))
    .sort((a, b) => (sort.down ? -1 : 1) * sortKey[sort.by](a).localeCompare(sortKey[sort.by](b)) || sortKey.name(a).localeCompare(sortKey.name(b)));
  const people = shown.reduce((n, r) => n + r.count, 0);

  const download = () => {
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv(shown)], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "town-staff.csv" });
    a.click();
    URL.revokeObjectURL(url);
  };

  const field = "min-h-9 rounded-md border border-stone-300 bg-white px-2 py-1 text-sm";
  const tab = (on: boolean) => `inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium ${on ? "bg-[var(--brand)] text-white" : "text-stone-600 hover:text-stone-900"}`;

  return (
    <>
      <div role="group" aria-label="How to show the list" className="mb-4 inline-flex gap-1 rounded-lg border border-stone-200 bg-white p-1">
        <button type="button" aria-pressed={!table} className={tab(!table)} onClick={() => keep({ table: false })}><List size={16} aria-hidden />By department</button>
        <button type="button" aria-pressed={table} className={tab(table)} onClick={() => keep({ table: true })}><Table2 size={16} aria-hidden />Table</button>
      </div>
      {!table ? list : (
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <input type="search" aria-label="Search staff" placeholder="Search name, role or department" className={`${field} w-full sm:w-72`} value={text} onChange={(e) => keep({ text: e.target.value })} />
            <select aria-label="Department" className={field} value={department} onChange={(e) => keep({ department: e.target.value })}>
              <option value="">Every department</option>
              {[...new Set(rows.map((r) => r.department))].map((d) => <option key={d}>{d}</option>)}
            </select>
            <p className="ml-auto text-sm tabular-nums text-stone-600" aria-live="polite">{people} people</p>
            <button type="button" className={`${field} inline-flex items-center gap-1.5 hover:bg-stone-50`} onClick={download}><Download size={15} aria-hidden />Export CSV</button>
          </div>
          <div className="rounded-lg border border-stone-200 bg-white">
            <table className="w-full table-fixed text-sm [overflow-wrap:anywhere]">
              <thead>
                <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
                  {COLUMNS.map((c) => (
                    <th key={c.key} className="px-2 py-1 font-medium sm:px-3" aria-sort={sort.by === c.key ? (sort.down ? "descending" : "ascending") : "none"}>
                      <button type="button" className="min-h-8 font-medium hover:text-stone-900" onClick={() => setSort((s) => ({ by: c.key, down: s.by === c.key && !s.down }))}>
                        {c.label}<span aria-hidden className="ml-1">{sort.by === c.key ? (sort.down ? "▼" : "▲") : "↕"}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={`${r.department}|${r.role}|${r.name}`} className="border-b border-stone-100 align-top last:border-0">
                    <td className={`px-2 py-1.5 sm:px-3 ${r.name ? "font-medium text-stone-900" : "tabular-nums text-stone-500"}`}>{nameText(r)}</td>
                    <td className="px-2 py-1.5 sm:px-3">{r.role}</td>
                    <td className="px-2 py-1.5 text-stone-600 sm:px-3">{r.department}</td>
                  </tr>
                ))}
                {!shown.length && <tr><td colSpan={3} className="px-3 py-3 text-stone-500">Nobody matches.</td></tr>}
              </tbody>
            </table>
          </div>
          {notes.filter((n) => !department || n.department === department).map((n) => <p key={n.department} className="mt-2 text-sm text-stone-500">{n.department}: {n.note}</p>)}
        </div>
      )}
    </>
  );
}
