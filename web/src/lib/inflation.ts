/**
 * Inflation adjustment. CPI-U, U.S. city average, annual average (1982-84 = 100), from the Bureau of Labor
 * Statistics. A Massachusetts fiscal year runs July–June, so FY N is priced as the average of calendar years
 * N-1 and N. The newest calendar year here (2025) is an estimate; add a row when BLS publishes the next one.
 * Fiscal years that need a calendar year not listed are left out of inflation-adjusted charts.
 */
const CPI: Record<number, number> = {
  1987: 113.6, 1988: 118.3, 1989: 124.0, 1990: 130.7, 1991: 136.2, 1992: 140.3, 1993: 144.5, 1994: 148.2,
  1995: 152.4, 1996: 156.9, 1997: 160.5, 1998: 163.0, 1999: 166.6, 2000: 172.2, 2001: 177.1, 2002: 179.9,
  2003: 184.0, 2004: 188.9, 2005: 195.3, 2006: 201.6, 2007: 207.3, 2008: 215.3, 2009: 214.5, 2010: 218.1,
  2011: 224.9, 2012: 229.6, 2013: 233.0, 2014: 236.7, 2015: 237.0, 2016: 240.0, 2017: 245.1, 2018: 251.1,
  2019: 255.7, 2020: 258.8, 2021: 271.0, 2022: 292.7, 2023: 304.7, 2024: 313.7, 2025: 322.2,
};

/** Consumer prices in a calendar year (1982-84 = 100). */
export const cpiForYear = (y: number): number | undefined => CPI[y];

/** Price level for a fiscal year, or undefined if we don't have the data. */
export function cpiForFY(fy: number): number | undefined {
  const a = CPI[fy - 1], b = CPI[fy];
  return a && b ? (a + b) / 2 : undefined;
}

export const lastCpiYear = Math.max(...Object.keys(CPI).map((y) => Number(y) + 1)) - 1; // newest fully-priced FY

/**
 * Re-express dollar amounts in the dollars of `baseFy` (default: the newest year that can be priced).
 * Years without CPI data are dropped, since leaving them nominal would mix two kinds of dollar.
 */
export function toRealDollars<T extends { fiscal_year: number; value: number }>(points: T[], baseFy?: number): { points: T[]; baseFy: number } | null {
  const priced = points.filter((p) => cpiForFY(p.fiscal_year) !== undefined);
  if (priced.length < 2) return null;
  const base = baseFy ?? Math.max(...priced.map((p) => p.fiscal_year));
  const baseCpi = cpiForFY(base);
  if (!baseCpi) return null;
  return { baseFy: base, points: priced.map((p) => ({ ...p, value: p.value * (baseCpi / cpiForFY(p.fiscal_year)!) })) };
}

/** Dollar-valued units that inflation applies to (not percentages or counts). */
export const isMoney = (unit: string) => unit === "usd" || unit === "usd_per_1000";
