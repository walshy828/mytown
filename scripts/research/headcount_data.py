#!/usr/bin/env python3
"""Rebuild the raw data files behind /budget/why (web/content/taxes/data).

  python3 scripts/research/headcount_data.py --census DIR [--out web/content/taxes/data]

DIR holds the Census public employment individual-unit files, unzipped into DIR/<year>/x/ (2012, 2017, 2022), from
https://www2.census.gov/programs-surveys/apes/datasets/ (record layouts are in each zip's Tech Doc PDF).
State school data is fetched from educationtocareer.data.mass.gov, inflation from api.bls.gov.
"""
import argparse, collections, csv, glob, json, time, urllib.parse, urllib.request

E2C = "https://educationtocareer.data.mass.gov/resource/{}.json?"
DISTRICTS = "('Southborough','Northborough','Hopkinton','Westborough','Ashland','Northboro-Southboro')"
TOWNS = ["SOUTHBOROUGH", "NORTHBOROUGH", "HOPKINTON", "WESTBOROUGH", "ASHLAND"]
FUNCTIONS = {"000": "Total", "012": "Schools: instructional", "112": "Schools: other", "023": "Financial administration",
             "029": "Other administration", "025": "Judicial and legal", "062": "Police: sworn", "162": "Police: other",
             "024": "Fire: firefighters", "124": "Fire: other", "044": "Highways", "052": "Libraries", "061": "Parks and recreation",
             "079": "Public welfare", "032": "Health", "059": "Natural resources", "089": "All other", "091": "Water supply",
             "080": "Sewerage", "081": "Solid waste", "092": "Electric power", "093": "Gas", "094": "Transit", "050": "Housing"}


def get(url, data=None):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "towndigest research", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.load(r)


def write(path, header, rows):
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)
    print(path, len(rows))


def schools(out):
    rows = get(E2C.format("j5ue-xkfn") + urllib.parse.urlencode({
        "$select": "org_type,dist_name,sy,jobclass_cat,jobclass,sum(fte_total) as fte",
        "$where": f"org_type='State' or (org_type='District' and dist_name in {DISTRICTS})",
        "$group": "org_type,dist_name,sy,jobclass_cat,jobclass", "$limit": 50000}))
    write(f"{out}/school-staff-fte.csv", ["district", "school_year_ending", "category", "job", "fte"], sorted(
        [r["dist_name"] if r["org_type"] == "District" else "Massachusetts", r["sy"], r["jobclass_cat"], r["jobclass"], r["fte"]] for r in rows))
    rows = get(E2C.format("t8td-gens") + urllib.parse.urlencode({
        "$where": f"org_type='State' or (org_type='District' and dist_name in {DISTRICTS})", "$limit": 5000}))
    write(f"{out}/enrollment.csv", ["district", "school_year_ending", "students", "disabilities_share", "english_learner_share"], sorted(
        [r["dist_name"] if r["org_type"] == "District" else "Massachusetts", r["sy"], r.get("total_cnt"), r.get("swd_pct"), r.get("el_pct")]
        for r in rows))


def cpi(out):
    rows = []
    for series in ("CUUR0000SA0", "CUURS11ASA0"):
        for start, end in ((2008, 2017), (2018, 2026)):
            d = get("https://api.bls.gov/publicAPI/v1/timeseries/data/",
                    json.dumps({"seriesid": [series], "startyear": str(start), "endyear": str(end)}).encode())
            for r in d["Results"]["series"][0]["data"]:
                rows.append([series, r["year"], r["period"], r["value"]])
            time.sleep(2)
    write(f"{out}/inflation-cpi.csv", ["series", "year", "period", "value"], sorted(rows))


def census(base, out):
    rows = []
    for year in ("2012", "2017", "2022"):
        ids = {}
        for f in glob.glob(f"{base}/{year}/x/*empid*"):
            for line in open(f, encoding="latin-1"):
                name = line[14:78].strip().upper().replace(" TOWN", "")
                if line[0:2] == "22" and line[2] in "23" and name in TOWNS:
                    ids[line[:14]] = (name.title(), line[125:134].strip(), line[134:136])
        for f in glob.glob(f"{base}/{year}/x/*empst*"):
            for line in open(f, encoding="latin-1"):
                if line[:14] in ids:
                    code = line[17:20]
                    rows.append([year, ids[line[:14]][0], code, FUNCTIONS.get(code, code), int(line[20:30] or 0),
                                 int(line[32:44] or 0), int(line[46:56] or 0), line[31]])
    write(f"{out}/census-town-staff.csv",
          ["year", "town", "function_code", "function", "full_time", "full_time_march_payroll", "part_time", "full_time_flag"], sorted(rows))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--census", required=True)
    p.add_argument("--out", default="web/content/taxes/data")
    a = p.parse_args()
    census(a.census, a.out)
    schools(a.out)
    cpi(a.out)
