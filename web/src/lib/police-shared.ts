/**
 * Police log data as the browser gets it, and the counting on it. No server code here (the dashboard is a client
 * component). Calls carry no names or home addresses.
 * Category and outcome keys come from worker/towndigest/police.py.
 */
export type Group = "traffic" | "road" | "safety" | "community";

/** Fixed order and color: a filter never repaints a group. Palette checked for color-vision separation. */
export const GROUPS: { key: Group; label: string; color: string; what: string }[] = [
  { key: "traffic", label: "Traffic enforcement", color: "#257de0", what: "Stops and radar posts, mostly started by officers" },
  { key: "road", label: "Crashes and road trouble", color: "#f47230", what: "Crashes, disabled cars, hazards, parking, complaints about drivers" },
  { key: "safety", label: "Safety calls", color: "#00b894", what: "Alarms, 911 hang-ups, suspicious activity, disturbances, crimes, animals, welfare" },
  { key: "community", label: "Community and other", color: "#f2a600", what: "Community policing, solicitor checks, paperwork, helping other agencies, general entries" },
];

export const CATEGORY: Record<string, { label: string; group: Group }> = {
  traffic_stop: { label: "Traffic stops", group: "traffic" },
  radar: { label: "Radar posts", group: "traffic" },
  crash: { label: "Crashes", group: "road" },
  disabled_vehicle: { label: "Disabled or abandoned vehicles", group: "road" },
  traffic_complaint: { label: "Complaints about drivers", group: "road" },
  road_hazard: { label: "Road hazards and signals", group: "road" },
  parking: { label: "Parking", group: "road" },
  alarm: { label: "Alarms", group: "safety" },
  hangup_911: { label: "911 hang-ups and open lines", group: "safety" },
  suspicious: { label: "Suspicious activity", group: "safety" },
  disturbance: { label: "Disturbance, noise, neighbors", group: "safety" },
  crime: { label: "Theft, fraud and other crimes", group: "safety" },
  welfare: { label: "Well-being and missing people", group: "safety" },
  animal: { label: "Animals", group: "safety" },
  community: { label: "Community policing", group: "community" },
  soliciting: { label: "Soliciting", group: "community" },
  assist: { label: "Helping other agencies, escorts", group: "community" },
  paperwork: { label: "Serving papers and warrants", group: "community" },
  other: { label: "Other entries", group: "community" },
};

export const CHARGE_LABEL: Record<string, string> = {
  driving: "Driving offenses (speeding, lanes, negligent driving)",
  paperwork_mv: "License, registration, insurance, sticker",
  impaired: "Impaired driving and open containers",
  warrant: "Outstanding warrants",
  drugs: "Drug possession",
  violence: "Assault, weapons, resisting, disorderly",
  property: "Theft, fraud, property damage",
  other: "Other charges",
};

/**
 * A call: day (from `start`), hour, category, outcome, street, cross street (-1 none), people arrested, minute,
 * call number, reason as printed, log file, page of that file, charge groups.
 */
export type CallRow = [number, number, number, number, number, number, number, number, string, number, number, number, number[]];

/** One key for a corner, whichever street the log names first. */
export const cornerKey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export const OUTCOME_LABEL: Record<string, string> = {
  citation_warning: "Written citation or warning", verbal: "Verbal", services: "Services rendered", no_action: "No action needed",
  report: "Report taken", criminal_application: "Criminal complaint", arrest: "Arrest", false_alarm: "False alarm",
  unfounded: "Unfounded", not_located: "Could not locate", building_checked: "Building checked", hazard_removed: "Hazard removed",
  towed: "Vehicle towed", referred: "Referred to another agency", hospital: "Taken to hospital", none: "Not stated", other: "Other",
};

export type PoliceData = {
  start: string; // first day, YYYY-MM-DD
  days: number; // calendar days from the first log to the last
  covered: number[]; // day numbers that have any entry (the town has not posted every period)
  categories: string[];
  outcomes: string[];
  charges: string[];
  streets: string[];
  reasons: string[];
  files: string[]; // addresses of the log PDFs
  calls: CallRow[];
};

export type MapData = {
  boundary: [number, number][][];
  streets: Record<string, { name: string; lines: [number, number][][] }>;
  /** cornerKey (street indexes) → [lon, lat] where the two meet. */
  corners: Record<string, [number, number]>;
  source: string;
};

export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export type Filter = { from: number; to: number; type: string; dow: string; time: string };

const DOW_SETS: Record<string, number[]> = {
  all: [0, 1, 2, 3, 4, 5, 6], weekday: [0, 1, 2, 3, 4], weekend: [5, 6],
  "0": [0], "1": [1], "2": [2], "3": [3], "4": [4], "5": [5], "6": [6],
};
export const TIMES: Record<string, { label: string; from: number; to: number }> = {
  all: { label: "Any time", from: 0, to: 24 },
  night: { label: "Midnight to 6 AM", from: 0, to: 6 },
  morning: { label: "6 AM to noon", from: 6, to: 12 },
  afternoon: { label: "Noon to 6 PM", from: 12, to: 18 },
  evening: { label: "6 PM to midnight", from: 18, to: 24 },
};

export const dateOf = (start: string, day: number) => {
  const d = new Date(start + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + day);
  return d;
};
export const isoOf = (start: string, day: number) => dateOf(start, day).toISOString().slice(0, 10);
export const dayOf = (start: string, iso: string) => Math.round((Date.parse(iso + "T12:00:00Z") - Date.parse(start + "T12:00:00Z")) / 86_400_000);
/** 0 = Monday. */
export const weekday = (start: string, day: number) => (dateOf(start, day).getUTCDay() + 6) % 7;

/** Whether a call (day, hour, category index) passes the filter; `dates: false` ignores the period. */
export function matcher(data: PoliceData, f: Filter) {
  const dows = new Set(DOW_SETS[f.dow] ?? DOW_SETS.all);
  const t = TIMES[f.time] ?? TIMES.all;
  const cats = new Set(data.categories.flatMap((c, i) =>
    f.type === "all" || f.type === c || f.type === `group:${CATEGORY[c]?.group}` ? [i] : []));
  const first = weekday(data.start, 0);
  return (day: number, hour: number, cat: number) =>
    day >= f.from && day <= f.to && hour >= t.from && hour < t.to && cats.has(cat) && dows.has((first + day) % 7);
}

/** Days in the period that have logs and are a chosen weekday: the fair denominator for "per day". */
export function coveredDays(data: PoliceData, f: Filter): number[] {
  const dows = new Set(DOW_SETS[f.dow] ?? DOW_SETS.all);
  const first = weekday(data.start, 0);
  return data.covered.filter((d) => d >= f.from && d <= f.to && dows.has((first + d) % 7));
}

export const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
export const num = (n: number) => n.toLocaleString("en-US");
export const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 || h === 24 ? "AM" : "PM"}`;
