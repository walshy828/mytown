"""State open-data sources: parsing of recorded Socrata rows (no network)."""
from __future__ import annotations

from towndigest.adapters.cthru_payments import parse_payments
from towndigest.adapters.dese_open_data import (
    parse_absence, parse_graduation, parse_nss, parse_populations, parse_resident)

ORGS = {"02760000": "Southborough", "02760050": "Woodward", "07300505": "Algonquin (all students)"}


def test_absence_keeps_all_students_end_of_year_and_scales_to_percent():
    rows = [
        {"sy": "2026", "attend_period": "End of Year", "org_code": "02760000", "stu_grp": "All Students", "pct_chron_abs_10": "0.074", "attend_rate": "0.953"},
        {"sy": "2026", "attend_period": "March", "org_code": "02760000", "stu_grp": "All Students", "pct_chron_abs_10": "0.09", "attend_rate": "0.95"},
        {"sy": "2026", "attend_period": "End of Year", "org_code": "02760000", "stu_grp": "Asian", "pct_chron_abs_10": "0.05"},
        {"sy": "2026", "attend_period": "End of Year", "org_code": "09999999", "stu_grp": "All Students", "pct_chron_abs_10": "0.5"},
        {"sy": "2025", "attend_period": "End of Year", "org_code": "02760050", "stu_grp": "All Students", "pct_chron_abs_10": "0.054"},   # no attend_rate
    ]
    got = parse_absence(rows, ORGS)
    assert ("dese_chronic_absent_pct", 2026, "Southborough", "", 7.4) in got
    assert ("dese_attend_rate", 2026, "Southborough", "", 95.3) in got
    assert ("dese_chronic_absent_pct", 2025, "Woodward", "", 5.4) in got
    assert len(got) == 3


def test_populations_split_percents_and_counts():
    rows = [{"sy": "2027", "org_code": "02760000", "total_cnt": "1279", "el_cnt": "93", "el_pct": "0.073", "flne_cnt": "471",
             "flne_pct": "0.368", "swd_pct": "0.186", "li_pct": "0.088", "hn_pct": "0.321"}]
    got = {k: v for k, _, _, _, v in parse_populations(rows, ORGS)}
    assert got["dese_el_pct"] == 7.3 and got["dese_flne_pct"] == 36.8 and got["dese_swd_pct"] == 18.6
    assert got["dese_low_income_pct"] == 8.8 and got["dese_high_needs_pct"] == 32.1
    assert got["dese_el_cnt"] == 93 and got["dese_flne_cnt"] == 471 and got["dese_enrollment_total"] == 1279


def test_resident_enrollment_uses_district_and_reason():
    rows = [{"sy": "2026", "dist_name": "Northboro-Southboro", "enr_reason": "Resident/Member", "enr_cnt": "465"},
            {"sy": "2026", "dist_name": "Brooke Charter School (District)", "enr_reason": "Charter School", "enr_cnt": "2"},
            {"sy": "2026", "dist_name": "", "enr_reason": "METCO", "enr_cnt": "1"}]
    got = parse_resident(rows)
    assert got == [("dese_resident_enrollment", 2026, "Northboro-Southboro", "Resident/Member", 465.0),
                   ("dese_resident_enrollment", 2026, "Brooke Charter School (District)", "Charter School", 2.0)]


def test_net_school_spending_percent_of_required():
    rows = [{"sy": "2022", "dist_code": "02760000", "req_nss_amt": "13107989.00", "actl_nss_amt": "26299271.00", "actl_nss_req_cnt": "2.01"},
            {"sy": "2022", "dist_code": "01110000", "req_nss_amt": "1", "actl_nss_amt": "1", "actl_nss_req_cnt": "1"}]
    got = {k: v for k, _, _, _, v in parse_nss(rows, {"02760000": "Southborough"})}
    assert got == {"dese_nss_actual": 26299271.0, "dese_nss_required": 13107989.0, "dese_nss_pct_required": 201.0}


def test_graduation_picks_the_configured_rate_type():
    rows = [{"sy": "2025", "org_code": "07300000", "stu_grp": "All Students", "grad_rate_type": "4-Year Adjusted Cohort Graduation Rate", "grad_pct": "0.989"},
            {"sy": "2025", "org_code": "07300000", "stu_grp": "All Students", "grad_rate_type": "4-Year Graduation Rate", "grad_pct": "0.977"},
            {"sy": "2025", "org_code": "07300000", "stu_grp": "Asian", "grad_rate_type": "4-Year Adjusted Cohort Graduation Rate", "grad_pct": "0.97"}]
    got = parse_graduation(rows, {"07300000": "Northboro-Southboro"}, "4-Year Adjusted Cohort Graduation Rate")
    assert got == [("dese_grad_rate_4yr", 2025, "Northboro-Southboro", "", 98.9)]


def test_state_payments_rows():
    rows = [{"budget_fiscal_year": "2025", "department": "DEPARTMENT OF ELEMENTARY AND SECONDARY EDUCATION (DOE)",
             "appropriation_name": "(70000000) CHAPTER 70", "amount": "1234567.50", "n": "12"},
            {"budget_fiscal_year": "2025", "department": "X", "appropriation_name": "Y", "amount": None, "n": "1"}]
    assert parse_payments(rows) == [(2025, "DEPARTMENT OF ELEMENTARY AND SECONDARY EDUCATION (DOE)", "(70000000) CHAPTER 70", 1234567.5, 12)]


def test_adapters_are_registered():
    from towndigest.adapters import registry
    assert {"dese_open_data", "cthru_payments"} <= set(registry())


def test_figures_changed_counts_real_differences_only():
    from towndigest.adapters.socrata import figures_changed

    before = {(2026, "swd", "District", "", 200), (2025, "swd", "District", "", 190)}
    assert figures_changed(before, set(before)) == 0
    revised = {(2026, "swd", "District", "", 201), (2025, "swd", "District", "", 190)}
    assert figures_changed(before, revised) == 1
    assert figures_changed(before, before | {(2027, "swd", "District", "", 1)}) == 1
