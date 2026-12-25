import fs from "node:fs";
import path from "node:path";
import { cache } from "react";
import type { IconName } from "@/lib/visual";

/**
 * Town-owned assets, built by `python -m towndigest.assets` from towns/<slug>/assets.yaml into
 * web/content/assets/assets.json (design: docs/assets-design.md). Gaps are computed by the builder: an expected kind
 * with nothing listed is an "empty" gap, a kind with a hand-written gap note beside listed rows is "partial".
 */
export type AssetKind = "vehicle" | "equipment" | "building" | "land";
export type Link = { href: string; label: string };
export type Fact = { group: string; text: string; cite: Link };
/** How land is grouped on the page, in page order. */
export const LAND_SECTIONS = {
  parks: { title: "Parks, playgrounds and greens", trails: false },
  fields: { title: "Playing fields, courts and golf", trails: false },
  school: { title: "School grounds with town fields", trails: false },
  conservation: { title: "Conservation land and town forest", trails: false },
  open: { title: "Other town open land", trails: false },
  trails: { title: "Trails on land the town looks after", trails: true },
} as const;
export type LandSection = keyof typeof LAND_SECTIONS;
export type Asset = {
  kind: AssetKind; name: string; year?: number | null; what?: string | null; notes?: string | null;
  cite: Link; missing: ("year" | "what" | "acres")[];
  address?: string | null; sqft?: number | null;
  acres?: number | null; section?: LandSection | null;
  /** Longer cited detail about one building or property, grouped under short headings. */
  facts?: Fact[];
};
export type Gap = {
  kind: AssetKind; state: "empty" | "partial"; what: string | null;
  known: { text: string; cite: Link }[]; fill: FillStep[];
};
export type Department = { id: string; name: string; slug: string; expects: AssetKind[]; assets: Asset[]; gaps: Gap[]; facts: Fact[] };
export type AssetsData = {
  town: string; as_of: string;
  ledger: { cite: Link; note: string; lines: { label: string; amount: number }[] } | null;
  departments: Department[];
  totals: { assets: number; gaps: number; details_needed: number };
};

export const KIND: Record<AssetKind, { icon: IconName; label: string; plural: string; whatLabel: string }> = {
  vehicle: { icon: "Truck", label: "Vehicle", plural: "Vehicles", whatLabel: "Vehicle" },
  equipment: { icon: "Hammer", label: "Equipment", plural: "Equipment", whatLabel: "What it is" },
  building: { icon: "Building2", label: "Building", plural: "Buildings", whatLabel: "What it is" },
  land: { icon: "Trees", label: "Land", plural: "Land and parks", whatLabel: "What it is" },
};
export const KIND_ORDER: AssetKind[] = ["vehicle", "equipment", "building", "land"];

export type FillStep = "records_request" | "department_page" | "capital_plan" | "assessor_gis" | "audit_ledger" | "ask_department";
/** How a gap gets filled, in words a volunteer can act on. */
export const FILL: Record<FillStep, { label: string; how: string }> = {
  records_request: { label: "Public records request", how: "Ask the Town Administrator or the department for its fleet or equipment list (or the insurance schedule of values)." },
  department_page: { label: "Department web page", how: "Check the department's page on southboroughma.gov for a roster, then add an adapter if one exists." },
  capital_plan: { label: "Capital plan and warrant articles", how: "Read purchase years and costs off the capital plan, Town Meeting warrants and annual reports." },
  assessor_gis: { label: "Assessor and MassGIS parcels", how: "Town-owned parcels with owner and use code come from the Assessor's records and MassGIS parcel data." },
  audit_ledger: { label: "Audit asset ledger", how: "The audited statements rest on an item-level asset ledger; ask Finance for it." },
  ask_department: { label: "Ask the department", how: "A short call or email to the department head can confirm what is in service." },
};

const FILE = path.join(process.cwd(), "content", "assets", "assets.json");

export const getAssets = cache((): AssetsData | null => {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return null; }
});
