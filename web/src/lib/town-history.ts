import "server-only";
import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import type { IconName } from "@/lib/visual";

/** The town's history, built by `python -m towndigest.town_history` from towns/<slug>/history.yaml. */
export type Cite = { href: string; label: string };
type Cited = { cite: Cite; also?: Cite };
export type Theme = "town" | "people" | "building" | "school" | "faith" | "work" | "travel" | "water";
export type HistoryEvent = Cited & { year: number; theme: Theme; title: string; text: string; /** What to print instead of the year. */ when?: string; /** One of the turning points. */ big?: boolean };
export type TownHistory = {
  town: string; as_of: string; incorporated: string; narrative: Cite;
  eras: { id: string; title: string; from: number; to: number; line: string }[];
  events: HistoryEvent[];
  families: { id: string; name: string; line: string; about: string; items: (Cited & { when: string; text: string })[] }[];
  places: (Cited & { name: string; where: string; year: string })[];
  population: Cited & { counts: [number, number][] };
  anniversary: Cited & { note: string; topic: string; board: string; events: { when: string; what: string }[] };
  disputes: (Cited & { what: string; text: string })[];
  missing: string[];
};

export const THEME: Record<Theme, { icon: IconName; label: string }> = {
  town: { icon: "Landmark", label: "Town" }, people: { icon: "Users", label: "People" }, building: { icon: "Building2", label: "Buildings" },
  school: { icon: "GraduationCap", label: "Schools" }, faith: { icon: "Church", label: "Churches" }, work: { icon: "Hammer", label: "Work" },
  travel: { icon: "TrainFront", label: "Travel" }, water: { icon: "Droplets", label: "Water" },
};

const FILE = path.join(process.cwd(), "content/history/history.json");

export const getTownHistory = cache((): TownHistory | null => {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; }
});
