# Taking in a new capital plan

How a new ten-year list reaches `/borrowing`, and what to ask the capital committee for so it takes less hand work.

## Where the data lives

`towns/<slug>/money_plan.yaml`, under `capital`:

- `bond_plan`: the committee's list as printed, by bond year, cited to the page.
- `proposed.projects`: one entry per project, with a stable `id`, `category`, bond year, amount, term, who pays, whether a vote is likely and why.
- `categories`: the buckets the page groups by. `loans` patterns put each loan in the town budget into exactly one.

## Today: the committee publishes slides

1. The refresh plan (Admin → Refresh plan) flags a new Capital Improvement and Planning Committee presentation.
2. Copy the debt outlook and bond-plan pages into `debt_outlook` and `bond_plan`.
3. `cd worker && .venv/bin/python -m towndigest.money_plan --check` fails for every line with no project, or whose year or amount moved.
4. Fix `proposed.projects`. Keep the `id` of a project that was only renamed. A new one needs a `category`, `term`, `pays`, `likely` and `why`.
5. Build (drop `--check`). The page regroups itself.

A new loan in the town budget that matches no category also fails the check: widen a pattern in `categories`.

What makes this slow: projects have no number on the town's side, names change between years, one line can hold two projects
("$8.0M each"), and the slides give no term or funding source.

## Better: the same list as a spreadsheet

```bash
cd worker && .venv/bin/python -m towndigest.money_plan --sheet ../data/capital-plan-sheet.csv
```

writes the current list. Send it to the committee and ask them to keep it with each update. Columns:

| Column | What goes in it |
|---|---|
| `project_id` | Never changes once given. Blank for a new project. |
| `project` | Its name. |
| `category` | `schools`, `roads`, `safety`, `fire`, `dpw`, `cleanup`, `town` or `water`. |
| `bond_year` | Fiscal year the money would be borrowed. |
| `amount` | Dollars to be borrowed. |
| `term_years` | Years to repay. |
| `paid_by` | `general` (taxes), `water`, `cpa` or `ambulance`. |
| `note` | Anything else, such as expected state aid. |

When one comes back:

```bash
cd worker && .venv/bin/python -m towndigest.money_plan --compare ../data/returned.csv
```

It lists new, changed and dropped projects and unknown categories. It changes nothing: a person edits the yaml, and the
figures still need a public source to cite, so ask for the sheet to be posted or put in a meeting packet.

Two things worth asking for beyond the list: **payments on existing debt loan by loan** (the slides give only totals for FY28 on,
which is why the page has a "Not broken down" part), and the **term and expected state aid** for each project.
