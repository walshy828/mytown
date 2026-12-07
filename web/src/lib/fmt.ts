/** Number formatters shared by server and client components. Charts take a FmtName (a string) because functions can't cross into client components. */

export type Fmt = (n: number) => string;

export const usd: Fmt = (n) => {
  const a = Math.abs(n);
  const s = a >= 1e9 ? `$${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, "")}M`
    : a >= 1e4 ? `$${Math.round(a / 1e3)}K` : `$${a.toLocaleString("en-US")}`;
  return n < 0 ? `−${s}` : s;
};

export const FORMATS = {
  usd,
  /** whole dollars, no abbreviation */
  fullUsd: ((n) => `$${Math.round(n).toLocaleString("en-US")}`) as Fmt,
  /** tax rate per $1,000 */
  rate: ((n) => `$${n.toFixed(2)}`) as Fmt,
  pct: ((n) => `${n.toFixed(1)}%`) as Fmt,
  num: ((n) => Math.round(n).toLocaleString("en-US")) as Fmt,
  times: ((n) => `${n.toFixed(2)}×`) as Fmt,
  decimal: ((n) => n.toFixed(1)) as Fmt,
};

export type FmtName = keyof typeof FORMATS;
