from towndigest.money import estimate_payoff, excluded_names, parse_debt_projects, parse_future_payments, parse_revcap

REVCAP = """
              4/10/2026                       FY2025             FY2026             FY2027             FY2028           26-27       27-28
   LEVY                                               52,147,244      54,062,823      56,003,150      57,778,228      3.6%      3.2%
   TAX RATE                                            13.81              14.36             15.02              16.64       4.60%     10.75%
                                             2025 RECAP        2026 RECAP         2027 RECAP         2028 RECAP          26-27       27-28
   OVERLAY                                            454,996           495,832           450,000           450,000     -9.2%      0.0%
   TOWN
   EMPLOYEE BENEFITS                    4,682,027        4,959,452        5,714,558        6,114,577    15.2%      7.0%
   SCHOOL
   EMPLOYEE BENEFITS                    5,601,425        6,334,891        7,021,611        7,513,124    10.8%      7.0%
   TOTAL EXPENDITURES                           65,905,288        71,525,592         74,057,970         78,613,661         3.5%        6.2%
   LEVY BALANCE                               3,663,819          1,556,303             575,090        -2,614,077
"""


def test_revcap_sections_and_negative_balance():
    r = parse_revcap(REVCAP)
    assert r["years"] == [2025, 2026, 2027, 2028]
    by = {(x["section"], x["label"]): x["values"] for x in r["rows"]}
    assert by[("revenue", "TAX RATE")] == [13.81, 14.36, 15.02, 16.64]
    assert by[("charges", "OVERLAY")][0] == 454996
    assert by[("town", "EMPLOYEE BENEFITS")][3] == 6114577
    assert by[("school", "EMPLOYEE BENEFITS")][3] == 7513124
    assert by[("total", "LEVY BALANCE")][3] == -2614077


DEBT = """Dept.: Treasurer/Collector (Debt)                     FY2023      FY2024      FY2025      FY2026      FY2027     PERCENT
59100   Long Term Debt Principal                                  2,230,097   1,015,116   1,246,464   1,567,547   1,529,565   -2.4%
    122        Public Safety Complex June 2019              380,000     395,000     415,000     440,000     460,000    4.5%
    135        Breakneck Hill Remediation                         -           -      95,000      95,000      95,000    0.0%
    135        Breakneck Hill Remediation                         -           -           -     105,000     105,000    0.0%
    142        DPW Tractor                                                                       45,000      40,000  -11.1%
59150 Long Term Debt Interest                                       826,375     811,104     838,051     934,400     858,851   -8.1%
    122        Public Safety Complex June 2019              448,669     429,669     409,919     389,169     367,169   -5.7%
    142        DPW Tractor                                                                        9,125       7,000  -23.3%
57880-752Continuing Disclosure                                          500           -         500       1,200       1,000
"""


def test_debt_projects_right_aligned_and_numbered():
    d = parse_debt_projects(DEBT)
    assert d["years"] == [2023, 2024, 2025, 2026, 2027]
    names = [(p["name"], p["issue"]) for p in d["projects"]]
    assert ("Breakneck Hill Remediation", 2) in names
    tractor = next(p for p in d["projects"] if p["name"] == "DPW Tractor")
    assert tractor["principal"] == [0, 0, 0, 45000, 40000]
    assert tractor["interest"] == [0, 0, 0, 9125, 7000]


def test_payoff_estimate_level_principal_bond():
    d = parse_debt_projects(DEBT)
    psc = next(p for p in d["projects"] if p["name"].startswith("Public Safety"))
    e = estimate_payoff(psc, d["years"])
    assert e["rate"] == 0.05
    assert 2042 <= e["payoff_fy"] <= 2044


def test_excluded_and_future_payments():
    assert excluded_names("Neary Renovations Ph 2                          23,575                    SCHOOL EXCLUDED DEBT") == {"Neary Renovations Ph 2": "school"}
    rows = parse_future_payments("""Governmental Activities
2025 1,380,000$    951,336$       145,679$       6,601$
2030-2034 6,465,000      2,608,104      50,602           -
Business-Type Activities: Water
2025 380,000$       102,028$       18,408$         1,315$""")
    assert rows == [
        {"years": "2025", "from": 2025, "to": 2025, "principal": 1525679, "interest": 957937},
        {"years": "2030-2034", "from": 2030, "to": 2034, "principal": 6515602, "interest": 2608104},
    ]
