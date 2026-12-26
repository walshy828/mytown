/**
 * The site's visual vocabulary: which icon stands for each board, department and topic area, and the one status
 * palette. Pages use these through the components in components/visual.tsx, never their own colors or icons, so
 * a thing looks the same everywhere. Rules: docs/visual-language.md.
 */
import bodyIcons from "./body-icons.json";

/** Lucide icon names this site uses (components/visual.tsx maps each to its component). */
export const ICON_NAMES = [
  // bodies
  "Landmark", "Rss", "Vote", "Gavel", "Briefcase", "Calculator", "Hammer", "School", "Shield", "Flame", "Siren", "PawPrint",
  "Droplet", "Truck", "Building2", "Library", "Stamp", "Banknote", "ClipboardList", "Map", "Scale", "Trees",
  "Footprints", "Mountain", "Sprout", "HeartPulse", "HeartHandshake", "Users", "Mail", "Bike", "Flag", "House", "Store",
  "ScrollText", "Flower", "IdCard", "Medal", "Monitor", "Palette", "Bus", "Accessibility", "MonitorPlay", "Building", "Tv", "Network", "HandCoins",
  // what a park offers (lib/assets-shared.ts)
  "ToyBrick", "Diamond", "Goal", "CircleDot", "Volleyball", "Timer", "Utensils", "Lightbulb",
  // areas
  "PiggyBank", "GraduationCap", "Construction", "Droplets", "ShieldPlus",
  // status and tags
  "TriangleAlert", "Clock", "Check", "ArrowRight", "Minus", "CircleDashed", "Target", "CircleAlert", "CircleHelp", "Circle", "CalendarDays", "TrendingUp",
  // document types
  "Milestone", "BookOpen", "SearchCheck", "NotebookPen", "Handshake", "Tag", "Megaphone", "PartyPopper", "Newspaper", "Image", "File",
  // meeting stages and agenda items (lib/meeting-page.ts)
  "Church", "TrainFront", "Presentation", "UserPlus", "X", "CalendarClock", "Hourglass", "MapPin", "History",
  // meeting attachments and documents
  "ListChecks", "Files", "FileText", "Video", "Sparkles", "MessagesSquare", "ChevronRight", "ChevronDown", "ExternalLink",
  // editing (signed-in editors only)
  "LogIn", "LogOut", "PencilLine", "EyeOff", "Trash2", "Undo2", "UserCheck", "Pin", "PinOff",
  // admin schedules
  "Download", "Pause", "Play", "Server",
  // meeting video player
  "ArrowUp", "Maximize2", "Minimize2",
  // admin navigation and quick find
  "Menu", "Search", "Settings", "Inbox", "ArrowLeft",
] as const;
export type IconName = (typeof ICON_NAMES)[number];

// ---------- bodies (boards, committees, departments) ----------

const BODY_RULES: [RegExp, IconName][] = (bodyIcons.rules as [string, string][]).map(([p, i]) => [new RegExp(p), i as IconName]);

/** The icon for a board or department slug ("police", "planning-board"); a generic one if none matches. */
export function bodyIcon(slug: string | null | undefined): IconName {
  if (slug) for (const [re, icon] of BODY_RULES) if (re.test(slug)) return icon;
  return bodyIcons.fallback as IconName;
}

/** Board names as they appear in text ("Select Board", "Zoning Board of Appeals") → slug, for places that only
 *  have the name (decided_by_body, "who decides"). Unknown names return null. */
const NAME_TO_SLUG: [RegExp, string][] = [
  [/^select board/i, "select-board"], [/^town meeting/i, "town-meeting"], [/^town administrator/i, "town-administrator"],
  [/^advisory/i, "advisory"], [/capital improvement/i, "cipc"], [/school (committee|building)|superintendent|^school/i, "school-committee"],
  [/^planning board/i, "planning-board"], [/zoning board|^zba/i, "zba"], [/^conservation/i, "conservation"],
  [/board of health/i, "board-of-health"], [/community preservation/i, "community-preservation-committee"],
  [/housing/i, "affordable-housing-trust"], [/^police/i, "police"], [/^fire/i, "fire"], [/public works|^dpw/i, "public-works"],
  [/library/i, "library"], [/council on aging|senior center/i, "council-on-aging"], [/recreation/i, "recreation-commission"],
  [/assessors/i, "assessors"], [/town clerk/i, "town-clerk"], [/treasurer|collector/i, "treasurer-collector"],
  [/personnel/i, "personnel-board"], [/historical/i, "historical-commission"], [/open space/i, "open-space-preservation-commission"],
  [/golf/i, "golf-course-committee"], [/trails/i, "trails-committee"], [/stewardship/i, "stewardship-committee"],
];
export function bodySlugFromName(name: string | null | undefined): string | null {
  if (!name) return null;
  const n = name.trim();
  for (const [re, slug] of NAME_TO_SLUG) if (re.test(n)) return slug;
  // Otherwise the name as a slug ("Board of Health" -> "board-of-health"), if a rule knows it.
  const s = n.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return BODY_RULES.some(([re]) => re.test(s)) ? s : null;
}

/** "Jane Q. Smith" -> "JS": for a person's initials circle. */
export const initials = (name: string) =>
  name.replace(/\(.*?\)/g, "").replace(/,?\s+(II|III|IV|Jr\.?|Sr\.?)$/i, "").split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).map((w) => w[0].toUpperCase())
    .filter((_, i, a) => i === 0 || i === a.length - 1).join("");

// ---------- topic areas ----------

/** Defaults; an area's own icon and tint (topic_areas.icon / .tint, from towns/<slug>/topic_areas.yaml) win. */
const AREA_DEFAULT: Record<string, { icon: IconName; tint: string }> = {
  budget: { icon: "PiggyBank", tint: "#f3ead7" },
  schools: { icon: "GraduationCap", tint: "#e3ecf7" },
  development: { icon: "Construction", tint: "#f2e6dc" },
  "public-works": { icon: "Droplets", tint: "#dff0f0" },
  "town-buildings": { icon: "Building2", tint: "#ece8f3" },
  "open-space": { icon: "Trees", tint: "#e4efe2" },
  "safety-health": { icon: "ShieldPlus", tint: "#f5e3e3" },
  government: { icon: "Landmark", tint: "#e6e9ef" },
  community: { icon: "HeartHandshake", tint: "#f6e8ef" },
};
const isIcon = (s: string | null | undefined): s is IconName => !!s && (ICON_NAMES as readonly string[]).includes(s);

export function areaVisual(a: { area_id: string; icon?: string | null; tint?: string | null }): { icon: IconName; tint: string } {
  const d = AREA_DEFAULT[a.area_id] ?? { icon: "Landmark" as IconName, tint: "#eeece8" };
  return { icon: isIcon(a.icon) ? a.icon : d.icon, tint: a.tint || d.tint };
}

// ---------- status: one palette, one meaning per color, each with a glyph ----------

export type StatusKind = "urgent" | "attention" | "done" | "active" | "quiet" | "open";

/** color is a CSS variable from globals.css; icon is always shown with it so color is never the only cue. */
export const STATUS: Record<StatusKind, { color: string; icon: IconName; label: string; means: string }> = {
  urgent: { color: "var(--status-urgent)", icon: "TriangleAlert", label: "Urgent", means: "Trouble or pressing: hot topic, challenge, overdue, dropped" },
  attention: { color: "var(--status-attention)", icon: "Clock", label: "Needs attention", means: "Soon or slipping: warm topic, deadline within 14 days, promised again, term ending" },
  done: { color: "var(--status-done)", icon: "Check", label: "Done", means: "Done or good: promise kept, vote passed, seat filled" },
  active: { color: "var(--status-active)", icon: "ArrowRight", label: "Under way", means: "Under way or upcoming" },
  quiet: { color: "var(--status-quiet)", icon: "Minus", label: "Quiet", means: "Quiet, not mentioned again, or no data" },
  open: { color: "var(--status-open)", icon: "CircleDashed", label: "Open", means: "Vacant seat or missing document" },
};

/** Badge tones (components/ui.tsx) and what each means. The five status tones follow STATUS; the rest are identity. */
export const TONE_STATUS = { red: "urgent", amber: "attention", green: "done", sky: "active", stone: "quiet" } as const;

/** "5-0", "4-1 (roll call)", "4-0-1 on …" → counts, when the vote text starts with a tally. Anything else → null. */
export function parseVote(v: string | null | undefined): { yes: number; no: number; abstain: number } | null {
  const m = v?.match(/^\s*(\d{1,2})\s*[-–]\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?(?!\d)/);
  if (!m) return null;
  const [yes, no, abstain] = [+m[1], +m[2], +(m[3] ?? 0)];
  return yes + no + abstain > 0 && yes + no + abstain <= 15 ? { yes, no, abstain } : null;
}

/** Document types (doc_catalog.doc_type) → icon. Identity only, so any repeats with board icons are in another set. */
export const DOC_TYPE_ICON: Record<string, IconName> = {
  plan: "Milestone", report: "FileText", study: "BookOpen", budget: "PiggyBank", audit: "SearchCheck", policy: "ScrollText",
  decision: "Gavel", warrant: "Vote", minutes: "NotebookPen", agenda: "ListChecks", packet: "Files", bid: "Tag",
  contract: "Handshake", legal_notice: "Megaphone", map: "Map", form: "ClipboardList", flyer: "PartyPopper",
  newsletter: "Newspaper", log: "Shield", tax_record: "Banknote", image: "Image", other: "File",
};
export const docTypeIcon = (t: string | null | undefined): IconName => (t && DOC_TYPE_ICON[t]) || "File";

// ---------- school newsletter items (identity, not status: no status colors) ----------

/** What a newsletter item is (school_post_items.kind), and the Five's slots. One icon each. */
export const POST_KIND: Record<string, { icon: IconName; label: string }> = {
  achievement: { icon: "Medal", label: "Went well" },
  initiative: { icon: "Sparkles", label: "New or changing" },
  issue: { icon: "CircleAlert", label: "Issue" },
  policy: { icon: "ScrollText", label: "Rule" },
  event: { icon: "CalendarDays", label: "Event" },
  deadline: { icon: "Clock", label: "Deadline" },
  survey: { icon: "MessagesSquare", label: "Your input" },
  reminder: { icon: "ListChecks", label: "Reminder" },
  decision: { icon: "Gavel", label: "Being decided" },
};

export const FIVE_SLOT: Record<string, string> = {
  do: "Do this", coming: "Coming up", decided: "Being decided", well: "Went well", working: "Being worked on",
};
