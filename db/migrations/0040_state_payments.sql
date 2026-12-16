-- What the state paid the town, by fiscal year, department and appropriation (CTHRU, the state comptroller's payments
-- dataset). Sums per group from a server-side aggregate; grants, reimbursements and one-time money all count.
CREATE TABLE state_payments (
  town_slug     text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  fiscal_year   int  NOT NULL,          -- state fiscal year (July to June), named for the year it ends in
  department    text NOT NULL,          -- the paying state department
  appropriation text NOT NULL,          -- the state budget line, as the state prints it: "(61211317) NON-FEDERAL AID HIGHWAY"
  amount        numeric NOT NULL,
  payments      int NOT NULL,
  fetched_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, fiscal_year, department, appropriation)
);
