/** Plain-English help text for the budget page: glossary terms and "how to read this chart" notes. */

/** `more`: optional link to a longer explainer on the page ("How it works"). Keep `text` to two sentences. */
export const GLOSSARY: Record<string, { term: string; text: string; more?: string }> = {
  msba: {
    term: "MSBA",
    text: "The Massachusetts School Building Authority, a state agency that pays part of the cost of approved school building projects, such as a roof or a new school.",
    more: "https://www.massschoolbuildings.org/",
  },
  "circuit-breaker": {
    term: "Circuit Breaker",
    text: "State money that repays a school district for part of the cost of its most expensive special education students, once a student's cost passes a set amount. The state pays for last year's costs, so it arrives a year late and the amount isn't certain until the state budget passes.",
    more: "#circuit-breaker",
  },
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
  "capital-exclusion": {
    term: "Capital exclusion",
    text: "A ballot vote to raise taxes above the limit for one year only, to pay for a one-time purchase such as a fire truck or a roof repair. Unlike a debt exclusion, no loan is repaid over the following years.",
  },
  underride: {
    term: "Underride",
    text: "A ballot vote to lower the town's tax limit for good, the opposite of an override. It is rare.",
  },
  "cherry-sheet": {
    term: "Cherry sheet",
    text: "The state's yearly list, printed on cherry-colored paper, of the aid it will send the town (receipts, mostly school aid) and the charges it will take back (assessments, such as the bus system and charter school tuition). The figures for the newest year are the state's estimates until its budget is final.",
  },
  "two-thirds-vote": {
    term: "Two-thirds vote",
    text: "Some articles pass only if two of every three voters in the hall vote yes: changes to the zoning bylaw, borrowing, and money into or out of a stabilization fund, among others. A majority isn't enough. Some housing zoning (accessory apartments, MBTA Communities) needs only a majority under state law. The moderator says which rule applies before the vote.",
  },
  "warrant-article": {
    term: "Warrant article",
    text: "One item of business on the Town Meeting warrant, the official list posted before the meeting. Town Meeting can only act on what an article says; the motion made at the meeting may narrow it but not widen it. The Select Board and the Advisory Committee each recommend for or against most articles.",
  },
  "stabilization-fund": {
    term: "Stabilization fund",
    text: "The town's rainy-day savings account. Spending from it takes a two-thirds vote of Town Meeting, so it is harder to dip into than free cash.",
  },
  "new-growth": {
    term: "New growth",
    text: "Tax dollars from new construction and renovations. They are added to the levy limit on top of the 2.5% increase, so growth in the tax base doesn't have to come from existing homeowners.",
  },
  "free-cash": {
    term: "Free cash",
    text: "Leftover money from the last budget year (revenue above estimates plus unspent appropriations), certified by the state. It's one-time money, best for one-time costs, so relying on it for the regular budget is a warning sign.",
  },
  "split-rate": {
    term: "Split tax rate",
    text: "A town can charge business property (commercial, industrial, equipment) a higher rate than homes. The total the town collects stays the same; a split rate just moves some of the bill from homes to businesses. Southborough charges one rate to everyone.",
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
  /** Why a resident should care. */
  why?: string;
  /** Which direction is good for a resident, and why. */
  good?: string;
  /** What to watch out for. */
  watch?: string;
  /** Which direction of travel is the worrying one (colors the trend note). */
  lean: Lean;
  /** What a rise / a fall means in this chart's own terms, when it isn't money ("more students missing school").
   *  Without these the trend note speaks of taxpayers' cost (lean up-bad) or the town's cushion (up-good). */
  upMeans?: string; downMeans?: string;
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
    why: "It is the multiplier on your home's assessed value, so it directly sets your bill. It also tells you how the town balances its budget against the total value of property.",
    good: "Flat or falling means a given home value is being taxed less. But the rate falls on its own when home values jump, so it can drop while bills still rise.",
    watch: "Compare with the average tax bill: if the bill keeps rising while the rate falls, rising home values are doing the work.",
    lean: "up-bad",
  },
  "Levy limit": {
    what: "The most the town may raise in property taxes under Proposition 2½.",
    why: "It is the town's spending ceiling from property taxes. When the budget needs more than the limit allows, the town must cut or ask voters for an override.",
    good: "Steady growth of about 2.5–3.5% a year is normal: 2.5% plus new construction. Faster growth usually means voters approved an override or debt exclusion.",
    watch: "A jump above that pattern means voters approved more spending. A flat line can mean the town is not capturing new growth.",
    lean: "neutral",
  },
  "Property tax levy": {
    what: "What the town actually collected from property taxes.",
    why: "This is the money your tax bill pays into. Your bill is your share of it, so a bigger levy means bigger bills unless the tax base grows too.",
    good: "Growing slower than the budget means other revenue (state aid, fees, new construction) is covering more of the cost.",
    watch: "Growth well above 2.5% a year points to overrides or debt exclusions, or a levy that is catching up to the limit.",
    lean: "up-bad",
  },
  "Property tax levy vs. levy limit": {
    what: "The solid line is what the town actually collected from property taxes; the gray line is the most it was allowed to collect under Proposition 2½. The small panel underneath shows the levy as a percentage of the limit.",
    why: "The gap between the two is the town's financial room. A town at 100% of its limit has nothing left to absorb a bad year without an override vote, so the ratio is an early warning of an override or cuts.",
    good: "Staying below the limit leaves some cushion. A ratio in the high 90s is normal for a town that budgets carefully; 100% means the town is taxing at its ceiling.",
    watch: "A ratio that creeps up toward 100% year after year, or the two lines running together. If the limit jumps while the levy does not, voters approved more room than the town has used.",
    lean: "up-bad",
  },
  "Average single-family tax bill": {
    what: "The typical yearly property tax bill for a single-family home in town.",
    why: "It is the figure that lands in your mailbox: what a typical household pays each year for town and school services.",
    good: "A bill that grows no faster than inflation and local incomes is holding steady in real terms.",
    watch: "Bills growing faster than inflation squeeze household budgets. Turn on inflation-adjusted dollars to see the real change.",
    lean: "up-bad",
  },
  "Free cash": {
    what: "Certified leftover money from the prior year that the town can spend or save.",
    why: "It is the town's savings account for one-time needs. It affects how well the town can cover surprises without raising taxes or borrowing.",
    good: "A healthy, stable balance gives the town a cushion for emergencies and one-time projects.",
    watch: "Swings are normal. A town that uses free cash to balance its regular budget is spending one-time money on recurring costs. A shrinking balance leaves less cushion.",
    lean: "up-good",
  },
  "Operating budget": {
    what: "Total spending voted at Town Meeting: town departments, schools, benefits and debt.",
    why: "It is the cost of running the town and schools every year. Most of it is paid from your property taxes, so growth here becomes growth in your bill.",
    good: "Growth near inflation (about 2–4%) means services are being maintained at the same real cost.",
    watch: "Growth faster than the 2.5% levy limit has to be covered by new growth, other revenue, or an override. Health insurance and school costs usually drive it.",
    lean: "up-bad",
  },
  "New growth": {
    what: "Extra tax capacity from new construction and improvements added during the year.",
    why: "New construction adds taxes without raising anyone's rate, so more of it eases the pressure on existing homeowners.",
    good: "More is better: new buildings add to the tax base, spreading the cost over more properties.",
    watch: "It varies with building activity from year to year. A long dry spell means budgets must live on the 2.5% alone.",
    lean: "up-good",
  },
  "Excess levy capacity": {
    what: "Dollars of taxing room left unused under the levy limit.",
    why: "It shows how much the town could still raise without a vote, which is a measure of how much financial slack the town has left.",
    good: "Some cushion means the town can absorb a tough year without an override.",
    watch: "Near zero means the town is taxing at its limit. Any new need then requires cuts or a ballot vote.",
    lean: "up-good",
  },
};

/** Fallback for charts that have no hand-written help, based on the unit. */
export function genericHelp(unit: string): ChartHelp {
  if (unit === "usd_per_1000") return { what: "A tax rate: dollars of tax per $1,000 of assessed value.", why: "It sets your bill: multiply it by your home's value in thousands.", lean: "up-bad", good: "Lower means a lower tax for the same property value." };
  if (unit === "pct") return { what: "A percentage figure from the town or the state.", why: "Percentages let you compare years and towns of different sizes on equal terms.", lean: "neutral", watch: "Look at the direction over several years rather than any one year." };
  if (unit === "count") return { what: "A count (such as parcels or households).", why: "Counts show how the town is growing, which shapes the tax base and the demand for services.", lean: "neutral" };
  return {
    what: "A dollar figure reported by the town or the state, by fiscal year.",
    why: "It is one of the building blocks of the town's finances: how much comes in, goes out, or is set aside.",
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

/** For the budget waffle and the plain chart that stands in for it. */
export const DRILL_HELP: ChartHelp = {
  what: "How the voted operating budget divides among the town's functions. Each row opens to show the departments or accounts inside it.",
  why: "This is where your tax dollars go. Knowing the split shows which decisions (schools, benefits, debt) have the biggest effect on your bill.",
  good: "Shares that stay steady year to year mean the town's priorities aren't shifting. A function growing faster than the total is taking a bigger bite of the budget.",
  watch: "Employee benefits and debt grow regardless of service levels, so a rising share there can crowd out services. Look at the amber ▲ marks to see which pieces are driving the increase.",
  lean: "neutral",
};
