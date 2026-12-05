/** Municipal Databank reports the budget page uses. The DLS site blocks automated downloads, so an admin
 * exports each one in a browser and uploads it on the Admin page; `file` becomes the report name
 * (metrics are stored as `<file>:<column>` with source `dls_databank:<file>`). */
const DLS = "https://dls-gw.dor.state.ma.us/reports/rdPage.aspx?rdReport=";

export const DATABANK_INDEX = "https://www.mass.gov/collections/DLS-databank-reports";

export type DatabankReport = { name: string; file: string; what: string; url: string };

export const DATABANK_REPORTS: DatabankReport[] = [
  { name: "Tax rates by class (Municipal)", file: "tax-rates-by-class", what: "Tax rates over time",
    url: DLS + "PropertyTaxInformation.taxratesbyclass.taxratesbyclass_main" },
  { name: "Excess Levy and Override Capacity FY2007 to Present", file: "levy-limit", what: "Levy, levy limit, excess capacity",
    url: DLS + "Prop2.5.ExcessLevyCapandOverride_MAIN" },
  { name: "Certified Free Cash", file: "free-cash", what: "Certified free cash by year",
    url: DLS + "Dashboard.Cat_1_Reports.CertifiedFreeCashBudget351" },
  { name: "General Fund Revenues and Expenditures", file: "expenditures-by-function", what: "General fund spending by category (Schedule A)",
    url: DLS + "ScheduleA.GenFund_MAIN" },
  { name: "Average single family tax bills", file: "average-single-family-tax-bill", what: "Typical tax bill",
    url: DLS + "AverageSingleTaxBill.SingleFamTaxBill_wRange" },
];

/** Massachusetts fiscal years start July 1: December 2026 is FY2027. */
export function currentFiscalYear(d = new Date()) {
  return d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear();
}
