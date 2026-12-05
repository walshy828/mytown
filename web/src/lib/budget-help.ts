/** Plain-English help text for the budget page: glossary terms and "how to read this chart" notes. */

export const GLOSSARY: Record<string, { term: string; text: string }> = {
  levy: {
    term: "Property tax levy",
    text: "The total dollars the town collects from property taxes in a year. Your bill is your share of it, based on what your property is worth compared with everything else in town.",
  },
  "levy-limit": {
    term: "Levy limit",
    text: "The most the town is allowed to collect in property taxes. Under Proposition 2½ it can rise by 2.5% a year plus taxes from new construction (new growth), unless voters approve more. It also can never exceed 2.5% of the town's total property value (the levy ceiling).",
  },
  "excess-capacity": {
    term: "Excess levy capacity",
    text: "Room the town left unused under its levy limit. A small number means the town is taxing close to the maximum; a large number means it could raise more without a vote.",
  },
  override: {
    term: "Override",
    text: "A ballot vote to raise taxes permanently above the 2.5% limit. It raises the levy limit for every year after.",
  },
  "debt-exclusion": {
    term: "Debt exclusion",
    text: "A ballot vote to raise taxes above the limit only while the town repays a specific loan, such as a school building. It ends when the debt is paid off.",
  },
  "new-growth": {
    term: "New growth",
    text: "Tax dollars from new construction and renovations. They are added to the levy limit on top of the 2.5% increase, so growth in the tax base doesn't have to come from existing homeowners.",
  },
  "free-cash": {
    term: "Free cash",
    text: "Leftover money from the last budget year (revenue above estimates plus unspent appropriations), certified by the state. It's one-time money, best for one-time costs, so relying on it for the regular budget is a warning sign.",
  },
  "tax-rate": {
    term: "Tax rate",
    text: "Dollars of tax per $1,000 of assessed value. A $14.00 rate on a $700,000 home is a $9,800 bill. The rate moves up and down as home values change, so it is not the same as how much tax is collected.",
  },
  "operating-budget": {
    term: "Operating budget",
    text: "The yearly cost of running the town and schools: pay, benefits, supplies, plus debt payments. Voted at Town Meeting.",
  },
  "debt-service": {
    term: "Debt service",
    text: "Yearly principal and interest payments on money the town borrowed (bonds) for buildings, roads and big equipment. Spreads one-time costs over many years.",
  },
  cpi: {
    term: "Inflation (CPI)",
    text: "The Consumer Price Index measures how much everyday prices rise. Adjusting for it shows whether a dollar figure grew faster than prices (real growth) or just kept up.",
  },
};

export type Lean = "up-bad" | "up-good" | "neutral";

export type ChartHelp = {
  /** What the number is, in one sentence. */
  what: string;
  /** Which direction is good for a resident, and why. */
  good?: string;
  /** What to watch out for. */
  watch?: string;
  /** Which direction of travel is the worrying one (colors the trend note). */
  lean: Lean;
};

export const LEAN_NOTE: Record<Lean, string> = {
  "up-bad": "Rising costs you more",
  "up-good": "Rising is a good sign",
  neutral: "Neither good nor bad on its own",
};

/** Help for the headline series on the budget page, keyed by the series title. */
export const SERIES_HELP: Record<string, ChartHelp> = {
  "Residential tax rate": {
    what: "Dollars of property tax per $1,000 of assessed home value. Multiply by your home's value ÷ 1,000 for your bill.",
    good: "Flat or falling means a given home value is being taxed less. But the rate falls on its own when home values jump, so it can drop while bills still rise.",
    watch: "Compare with the average tax bill: if the bill keeps rising while the rate falls, rising home values are doing the work.",
    lean: "up-bad",
  },
  "Levy limit": {
    what: "The most the town may raise in property taxes under Proposition 2½.",
    good: "Steady growth of about 2.5–3.5% a year is normal: 2.5% plus new construction. Faster growth usually means voters approved an override or debt exclusion.",
    watch: "A jump above that pattern means voters approved more spending. A flat line can mean the town is not capturing new growth.",
    lean: "neutral",
  },
  "Property tax levy": {
    what: "What the town actually collected from property taxes.",
    good: "Growing slower than the budget means other revenue (state aid, fees, new construction) is covering more of the cost.",
    watch: "Growth well above 2.5% a year points to overrides or debt exclusions, or a levy that is catching up to the limit.",
    lean: "up-bad",
  },
  "Average single-family tax bill": {
    what: "The typical yearly property tax bill for a single-family home in town.",
    good: "A bill that grows no faster than inflation and local incomes is holding steady in real terms.",
    watch: "Bills growing faster than inflation squeeze household budgets. Turn on inflation-adjusted dollars to see the real change.",
    lean: "up-bad",
  },
  "Free cash": {
    what: "Certified leftover money from the prior year that the town can spend or save.",
    good: "A healthy, stable balance gives the town a cushion for emergencies and one-time projects.",
    watch: "Swings are normal. A town that uses free cash to balance its regular budget is spending one-time money on recurring costs. A shrinking balance leaves less cushion.",
    lean: "up-good",
  },
  "Operating budget": {
    what: "Total spending voted at Town Meeting: town departments, schools, benefits and debt.",
    good: "Growth near inflation (about 2–4%) means services are being maintained at the same real cost.",
    watch: "Growth faster than the 2.5% levy limit has to be covered by new growth, other revenue, or an override. Health insurance and school costs usually drive it.",
    lean: "up-bad",
  },
  "New growth": {
    what: "Extra tax capacity from new construction and improvements added during the year.",
    good: "More is better: new buildings add to the tax base, spreading the cost over more properties.",
    watch: "It varies with building activity from year to year. A long dry spell means budgets must live on the 2.5% alone.",
    lean: "up-good",
  },
  "Excess levy capacity": {
    what: "Dollars of taxing room left unused under the levy limit.",
    good: "Some cushion means the town can absorb a tough year without an override.",
    watch: "Near zero means the town is taxing at its limit. Any new need then requires cuts or a ballot vote.",
    lean: "up-good",
  },
};

/** Fallback for charts that have no hand-written help, based on the unit. */
export function genericHelp(unit: string): ChartHelp {
  if (unit === "usd_per_1000") return { what: "A tax rate: dollars of tax per $1,000 of assessed value.", lean: "up-bad", good: "Lower means a lower tax for the same property value." };
  if (unit === "pct") return { what: "A percentage figure from the town or the state.", lean: "neutral", watch: "Look at the direction over several years rather than any one year." };
  if (unit === "count") return { what: "A count (such as parcels or households).", lean: "neutral" };
  return {
    what: "A dollar figure reported by the town or the state, by fiscal year.",
    lean: "neutral",
    watch: "Compare the line with inflation: a rise of about 2–4% a year only keeps pace with prices. Turn on inflation-adjusted dollars to see.",
  };
}

/** Where each budget function's money goes. Keyed by the function slug in the town's budget document. */
export const FUNCTION_INFO: Record<string, { label: string; blurb: string }> = {
  education: {
    label: "Education",
    blurb: "Local schools plus Southborough's share of the regional high school (Algonquin, shared with Northborough) and vocational school costs. Employee benefits, insurance and debt for schools are counted in their own rows, not here.",
  },
  "general-government": { label: "General government", blurb: "Running the town: select board, finance offices, clerk, boards and commissions, IT and town buildings." },
  "public-safety": { label: "Public safety", blurb: "Police, fire, building inspection, emergency management and animal control." },
  "public-works": { label: "Public works", blurb: "Roads, drainage, snow removal, cemetery and trees." },
  "human-services": { label: "Human services", blurb: "Public health, the Council on Aging, the Youth Commission and veterans' services." },
  "culture-and-recreation": { label: "Culture & recreation", blurb: "The library, recreation programs, historical commission and Memorial Day." },
  "unclassified-benefits": { label: "Employee benefits", blurb: "Health insurance, retirement and other benefits for town and school employees." },
  "liability-insurance": { label: "Liability insurance", blurb: "Insurance covering town and school property and liability claims." },
  "debt-service-gen-fund": { label: "Debt service", blurb: "Principal and interest on money the town borrowed (bonds) for buildings, roads and equipment." },
  "unclassified-capital": { label: "Capital", blurb: "One-time purchases of long-lasting things: vehicles, equipment, building work." },
};

/** Friendly names for budget lines whose raw label is cryptic. */
export const LINE_INFO: Record<string, { label: string; note?: string }> = {
  "southborough-schools": { label: "Southborough public schools (K–8)", note: "Operating budget of the local school district, from the School Committee's request." },
  algonquin: { label: "Algonquin Regional High School", note: "Southborough's assessment for the regional high school it shares with Northborough." },
  assabet: { label: "Assabet Valley Vocational High School", note: "Tuition and assessment for students attending the regional vocational school." },
  "norfolk-county-agric": { label: "Norfolk County Agricultural High School", note: "Tuition for students attending the county agricultural school." },
  "norfolk-county-agriculture": { label: "Norfolk County Agricultural High School" },
  "algonquin-exempt-debt": { label: "Algonquin debt (exempt from the levy limit)", note: "Southborough's share of Algonquin's borrowing. \"Exempt\" debt is paid on top of the levy limit because voters approved a debt exclusion." },
  "elected-school-comm": { label: "School Committee (elected members' pay)" },
  dpw: { label: "Department of Public Works" },
  "dpw-highway-cemetery-tree": { label: "Department of Public Works" },
  "employee-benefits-town": { label: "Employee benefits", note: "Despite the label, this line covers both town and school employees." },
  "general-liability-ins": { label: "General liability insurance", note: "Covers both town and school." },
  "debt-service-budget": { label: "Principal & interest on town borrowing", note: "The yearly payment on bonds the town has already issued." },
  "continuing-disclosure": { label: "Bond disclosure filings" },
  "other-operation-supp": { label: "Other operating support" },
  "other-operation-support": { label: "Other operating support" },
  "management-information-sys": { label: "Information technology" },
  "information-technology": { label: "Information technology" },
  "town-counsel-153-sp-legal": { label: "Town counsel & special legal" },
  "reserve-fund": { label: "Reserve fund", note: "A cushion for unexpected costs during the year, released by the Advisory Committee." },
  "elected-boh-salaries": { label: "Board of Health (elected members' pay)" },
  "ada-committee": { label: "ADA (disability access) Committee" },
};

export const prettySlug = (s: string) => s.replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase());
