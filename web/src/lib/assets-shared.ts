/** Town assets: the types, labels and small helpers the server page and the client list and map both use (lib/assets.ts reads the files). */
import type { IconName } from "@/lib/visual";

export type AssetKind = "vehicle" | "equipment" | "building" | "land";
export type Link = { href: string; label: string };
export type Fact = { group: string; text: string; cite: Link };
/** What land is for, in page order. */
export const LAND_SECTIONS = {
  conservation: { title: "Conservation land and town forest", short: "Conservation" },
  school: { title: "School grounds with town fields", short: "School grounds" },
  fields: { title: "Playing fields, courts and golf", short: "Fields and golf" },
  open: { title: "Other town open land", short: "Other open land" },
  parks: { title: "Parks, playgrounds and greens", short: "Parks" },
  trails: { title: "Trails on land the town looks after", short: "Trails" },
} as const;
export type LandSection = keyof typeof LAND_SECTIONS;
/** What a visitor finds there, in the order the picker shows it. The keys are checked against the row's cited text (worker/towndigest/assets.py). */
export const OFFERS = {
  playground: { label: "Playground", icon: "ToyBrick" },
  walk: { label: "Trails", icon: "Footprints" },
  field: { label: "Soccer and fields", icon: "Goal" },
  diamond: { label: "Ball fields", icon: "Diamond" },
  tennis: { label: "Tennis", icon: "CircleDot" },
  pickleball: { label: "Pickleball", icon: "CircleDot" },
  basketball: { label: "Basketball", icon: "Volleyball" },
  track: { label: "Track", icon: "Timer" },
  golf: { label: "Golf", icon: "Flag" },
  picnic: { label: "Picnic", icon: "Utensils" },
  gardens: { label: "Gardens", icon: "Sprout" },
  dogs: { label: "Dogs", icon: "PawPrint" },
  lights: { label: "Lights", icon: "Lightbulb" },
} as const satisfies Record<string, { label: string; icon: IconName }>;
export type Offer = keyof typeof OFFERS;
export type MissingField = "year" | "what" | "acres" | "address" | "sqft";
export type Asset = {
  id: string; kind: AssetKind; name: string; year?: number | null; what?: string | null; notes?: string | null;
  cite: Link; missing: MissingField[];
  address?: string | null; sqft?: number | null; acres?: number | null; section?: LandSection | null;
  /** Dollars new, off the insurance schedule. */ cost?: number | null;
  /** The assessor's value of the building (not the land). */ assessed?: number | null;
  /** Land on the list that isn't the town's: the state's, offered and not yet accepted, or of an owner no record confirms. */ owner?: "state" | "offered" | "unconfirmed" | null;
  /** The site's own page or topic about it. */ page?: Link | null;
  parcels?: string[];
  /** Land only: what is there now, not what is planned. */ offers?: Offer[];
  /** Land with no public access on record. */ access?: "closed" | null;
  /** Longer cited detail, grouped under short headings. */
  facts?: Fact[];
};
export type Gap = {
  kind: AssetKind; state: "empty" | "partial"; what: string | null;
  known: { text: string; cite: Link }[]; fill: FillStep[];
};
export type Department = { id: string; name: string; slug: string; expects: AssetKind[]; assets: Asset[]; gaps: Gap[]; facts: Fact[] };

export const KIND: Record<AssetKind, { icon: IconName; label: string; plural: string }> = {
  building: { icon: "Building2", label: "Building", plural: "Buildings" },
  land: { icon: "Trees", label: "Land", plural: "Land and parks" },
  vehicle: { icon: "Truck", label: "Vehicle", plural: "Vehicles" },
  equipment: { icon: "Hammer", label: "Equipment", plural: "Equipment" },
};
export const KIND_ORDER: AssetKind[] = ["building", "land", "vehicle", "equipment"];
export const MISSING_LABEL: Record<MissingField, string> = { year: "Year", what: "Description", acres: "Size", address: "Address", sqft: "Size" };
export const OWNER_LABEL = { state: "State land", offered: "Offered to the town", unconfirmed: "Owner not confirmed" } as const;

export type FillStep = "records_request" | "department_page" | "capital_plan" | "assessor_gis" | "audit_ledger" | "ask_department";
/** How a gap gets filled, in words a volunteer can act on. */
export const FILL: Record<FillStep, { label: string; how: string }> = {
  records_request: { label: "Public records request", how: "Ask the Town Administrator or the department for its fleet or equipment list (or the insurance schedule of values)." },
  department_page: { label: "Department web page", how: "Check the department's page on southboroughma.gov for a roster." },
  capital_plan: { label: "Capital plan and warrant articles", how: "Read purchase years and costs off the capital plan, Town Meeting warrants and annual reports." },
  assessor_gis: { label: "Assessor and MassGIS parcels", how: "Town-owned parcels with owner and use code come from the Assessor's records and MassGIS parcel data." },
  audit_ledger: { label: "Audit asset ledger", how: "The audited statements rest on an item-level asset ledger; ask Finance for it." },
  ask_department: { label: "Ask the department", how: "A short call or email to the department head can confirm what is in service." },
};

export const num = (n: number, digits = 0) => n.toLocaleString("en-US", { maximumFractionDigits: digits });
export const acres = (n: number) => `${num(n, 2)} ${n === 1 ? "acre" : "acres"}`;
export const usd = (n: number) => `$${num(n)}`;
/** "Public Works (highway, fleet and transfer station)" -> "Public Works" */
export const shortDept = (name: string) => name.replace(/\s*\(.*\)$/, "");

// ---------- the map ----------

/** What a shape on the map is. One group per shape: the land's use, else a site with only buildings on it. */
export const MAP_GROUPS = {
  building: { label: "Town buildings", fill: "#1f3a5f", stroke: "#14263f" },
  conservation: { label: "Conservation and forest", fill: "#8fae8b", stroke: "#4c6b4a" },
  fields: { label: "Parks, fields and golf", fill: "#d9b54a", stroke: "#8a6c17" },
  school: { label: "School grounds", fill: "#8fb0d9", stroke: "#3f6596" },
  open: { label: "Other open land", fill: "#c9b8a4", stroke: "#7d6a54" },
  unknown: { label: "Town-owned, use not on record", fill: "#ffffff", stroke: "#57534e" },
} as const;
export type MapGroup = keyof typeof MAP_GROUPS;
export type MapPlace = {
  key: string; group: MapGroup; title: string; acres: number | null; d: string; x: number; y: number;
  /** Too small to see at this scale: drawn with a dot. */ small: boolean;
  /** The listed assets there; none for an unexplained parcel. */ assets: { id: string; name: string; what: string | null }[];
};
/** The town outline and streets every map is drawn on. */
export type TownBase = { w: number; h: number; boundary: string; streets: string; roads: { name: string; d: string; x: number; y: number }[] };
export type AssetMapData = TownBase & { places: MapPlace[]; source: string };
/** A street a reader can measure from: the middle of it, in map units. */
export type StreetPoint = { key: string; name: string; x: number; y: number };
