import fs from "node:fs";

/** Town staff by department, built by worker/towndigest/staff.py. Names and titles only; pay is never kept. */
export type StaffDepartment = {
  name: string;
  /** Its department page, /departments/<page>. */
  page?: string;
  /** What the list leaves out, from another dated source. */
  note?: string;
  note_url?: string;
  roles?: { title: string; people: string[] }[];
  /** Casual, seasonal and student jobs: how many, never who. */
  counted?: { title: string; count: number }[];
};
export type Staff = { source: { title: string; url: string; released: string; year: number }; departments: StaffDepartment[] };

export const getStaff = (): Staff => JSON.parse(fs.readFileSync("content/government/staff.json", "utf8"));

export const namedCount = (d: StaffDepartment) => (d.roles ?? []).reduce((n, r) => n + r.people.length, 0);
export const countedCount = (d: StaffDepartment) => (d.counted ?? []).reduce((n, c) => n + c.count, 0);
