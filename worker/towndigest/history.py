"""Department histories from the annual town reports (2013 onward): what each department said it would do, whether a
later report says it happened, and the numbers it reports year after year.

The reports are already read into document cards (one card per part, one section per department). This module:

1. Merges each department's sections across years under one id (the readers named some departments differently).
2. `--export DIR` writes one task file per department for a reader agent:
     promises-in-<body>.json  every commitment, and every later item (accomplishment, initiative, commitment,
                              challenge) it may be followed up by, each with an id like "2019:a3"
     metrics-in-<body>.json   every metric, each with an id, to be grouped into year-by-year series
   The agent writes promises-out-<body>.json / metrics-out-<body>.json and checks them with `--validate`.
   Verdicts and series can only point at ids, so every claim traces back to a cited page.
3. `--build DIR --out ../web/content/government` merges the cards and the agents' outputs into history.json.

Run:  python -m towndigest.history --export DIR      (needs DATABASE_URL)
      python -m towndigest.history --validate DIR/promises-out-*.json DIR/metrics-out-*.json
      python -m towndigest.history --build DIR --out ../web/content/government
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

# Readers named some departments differently from year to year. Map each to one id.
ALIASES = {
    "dpw": "public-works", "public-works-planning-board": "public-works",
    "board-of-assessors": "assessors",
    "building": "building-department",
    "facilities": "facilities-management", "facilities-department": "facilities-management",
    "public-buildings": "facilities-management", "public-buildings-maintenance": "facilities-management",
    "fire-department": "fire", "police-department": "police",
    "animal-control-officer": "animal-control",
    "sema": "emergency-management", "sema-lepc": "emergency-management", "civil-defense": "emergency-management",
    "technology": "technology-department", "information-technology": "technology-department",
    "municipal-technology": "municipal-technology-committee",
    "treasurer": "treasurer-collector", "town-treasurer": "treasurer-collector", "town-collector": "treasurer-collector",
    "tax-collector": "treasurer-collector",
    "moderator": "town-moderator",
    "youth-family-services": "youth-and-family-services",
    "recreation": "recreation-commission", "recreation-department": "recreation-commission",
    "open-space": "open-space-preservation-commission", "open-space-committee": "open-space-preservation-commission",
    "school-department": "schools", "southborough-schools": "schools", "superintendent": "schools",
    "public-schools": "schools", "school-committee": "schools", "finn-school": "schools", "neary-school": "schools",
    "woodward-school": "schools", "p-brent-middle-school": "schools", "school-food-services": "schools",
}
# Not departments: votes, budget lines and one-off pages.
SKIP = {"", "town-meeting", "town-accountant", "audit", "reserve-fund", "liability-insurance", "legal",
        "other-operation-support", "trust-funds", "trust-funds-commissioners", "regional-school-district",
        "algonquin-regional-high-school", "assabet-valley-regional-technical-high-school",
        "assabet-valley-regional-vocational-school", "norfolk-county-agricultural-high-school", "public-safety",
        "town-administration", "town-counsel", "golf-course", "advisory-committee"}
MIN_YEARS = 3

# Readers tagged the same headcount "people" in one year and "count" in another.
UNIT_ALIAS = {"people": "count"}

PROMISE_STATUSES = {"done", "in_progress", "repeated", "changed", "no_word"}

PROMISE_INSTRUCTIONS = """You check whether a town department did what it said it would, using its own later annual reports.

For each commitment in `commitments` (made in year Y), look only at `later` items from years after Y and decide:
- done: a later item says it was finished, delivered, opened, adopted, hired, bought or completed.
- in_progress: a later item says work on it has started or is underway (design, study, bid, partial).
- repeated: a later report promises the same thing again, with no sign it was finished.
- changed: a later item says it was dropped, replaced, voted down, postponed indefinitely or changed course.
- no_word: no later item clearly refers to it. This is common and fine. Use it whenever you are not sure.

Rules:
- Match on substance, not words: "replace the roof at Fayville Hall" and "the Fayville Hall roof was completed" match;
  "improve communication" and "launched a newsletter" do not, unless the later item says it answers that goal.
- Vague goals (improve, continue, maintain, support) are almost always no_word.
- `evidence` lists the ids of the later items that support the verdict (one to three). Empty for no_word.
- `note` is one short plain sentence for residents, e.g. "The 2021 report says the roof was replaced." Empty for no_word.
- Use the latest relevant evidence: if 2016 says started and 2018 says finished, the verdict is done.

Write the output file named in `output` as JSON: {"body": ..., "verdicts": [{"id", "status", "evidence", "note"}]}
with exactly one verdict per commitment id, then run the `validate` command and fix the file until it prints OK."""

METRIC_INSTRUCTIONS = """You group a town department's reported numbers into year-by-year series for trend charts.

Each item in `metrics` is one number one annual report printed (id, year, label, value, unit, period).
Find the measures that the department reports in at least 3 different years, e.g. "Calls for service",
"Building permits issued", "Library circulation", "Dog licenses issued".

Rules:
- Only put items in one series when they count the same thing in the same unit ("people" and "count" are the same unit). "Calls for service" and
  "Total calls" can match; "Medical calls" and "Total calls" cannot; a dollar amount and a count cannot.
- At most one item per year in a series. If a year printed it twice, pick the one whose label best matches.
- Skip one-off numbers, budgets, percentages of different bases, and anything unclear.
- `label` is a short plain name residents understand; `unit` is the unit the items share; `higher_is` is "good",
  "bad" or "neutral" (neutral unless obvious).
- Order series by how useful they are to residents (staffing, workload and service use first). At most 8 series.

Write the output file named in `output` as JSON:
{"body": ..., "series": [{"label", "unit", "higher_is", "points": [ids...]}]}
then run the `validate` command and fix the file until it prints OK."""


def canon(body: str | None) -> str:
    b = (body or "").strip()
    return ALIASES.get(b, b)


def year_of(title: str, period: str | None) -> int:
    m = re.search(r"20\d\d", title) or re.search(r"20\d\d", period or "")
    return int(m.group(0)) if m else 0


def load_sections(conn) -> dict[str, dict[int, list[dict]]]:
    """body -> year -> sections (in page order), from every carded "Annual Report - YYYY" document."""
    rows = conn.execute(
        """SELECT d.id AS doc, d.title, d.url, c.part, c.card->>'period' AS period, x.s
             FROM document_cards c JOIN documents d ON d.id = c.document_id
             CROSS JOIN LATERAL jsonb_array_elements(c.card->'sections') WITH ORDINALITY x(s, n)
            WHERE d.title ILIKE 'annual report - 20%%'
            ORDER BY d.id, c.part, x.n""").fetchall()
    out: dict[str, dict[int, list[dict]]] = defaultdict(lambda: defaultdict(list))
    for r in rows:
        body = canon(r["s"].get("body"))
        if body in SKIP:
            continue
        y = year_of(r["title"], r["period"])
        out[body][y].append({**r["s"], "_doc": r["doc"], "_url": r["url"]})
    return out


def _text(x) -> str:
    return x if isinstance(x, str) else (x.get("what") or x.get("text") or x.get("note") or "")


def promise_task(body: str, years: dict[int, list[dict]], d: Path) -> dict | None:
    commitments, later = [], []
    for y in sorted(years):
        ci = ai = ii = hi = 0
        for s in years[y]:
            for c in s.get("commitments") or []:
                if c.get("kind") == "requirement":
                    continue
                ci += 1
                commitments.append({"id": f"{y}:c{ci}", "year": y, "what": c["what"], "kind": c.get("kind"),
                                    "by_when": c.get("by_when"), "page": (c.get("source") or {}).get("page")})
            for a in s.get("accomplishments") or []:
                ai += 1
                later.append({"id": f"{y}:a{ai}", "year": y, "kind": "accomplishment", "text": _text(a)})
            for i in s.get("initiatives") or []:
                ii += 1
                later.append({"id": f"{y}:i{ii}", "year": y, "kind": "initiative",
                              "text": f"{i.get('topic')}: {i.get('status') or ''}. {i.get('note') or ''}".strip()})
            for h in s.get("challenges") or []:
                hi += 1
                later.append({"id": f"{y}:h{hi}", "year": y, "kind": "challenge", "text": _text(h)})
    last = max(years)
    checkable = [c for c in commitments if c["year"] < last]
    if not checkable:
        return None
    # Commitments from later years are also evidence ("repeated").
    later += [{"id": c["id"], "year": c["year"], "kind": "commitment", "text": c["what"]} for c in commitments]
    return {"body": body, "instructions": PROMISE_INSTRUCTIONS, "commitments": checkable,
            "later": sorted(later, key=lambda x: (x["year"], x["id"])),
            "output": str(d / f"promises-out-{body}.json"),
            "validate": f"cd {Path(__file__).resolve().parents[1]} && .venv/bin/python -m towndigest.history "
                        f"--validate {d / f'promises-out-{body}.json'}"}


def metric_task(body: str, years: dict[int, list[dict]], d: Path) -> dict | None:
    metrics = []
    for y in sorted(years):
        n = 0
        for s in years[y]:
            for m in s.get("metrics") or []:
                n += 1
                metrics.append({"id": f"{y}:m{n}", "year": y, "label": m["label"], "value": m["value"],
                                "unit": m["unit"], "period": m.get("period")})
    if len({m["year"] for m in metrics}) < MIN_YEARS:
        return None
    return {"body": body, "instructions": METRIC_INSTRUCTIONS, "metrics": metrics,
            "output": str(d / f"metrics-out-{body}.json"),
            "validate": f"cd {Path(__file__).resolve().parents[1]} && .venv/bin/python -m towndigest.history "
                        f"--validate {d / f'metrics-out-{body}.json'}"}


def export(conn, d: Path) -> list[str]:
    d.mkdir(parents=True, exist_ok=True)
    written = []
    for body, years in sorted(load_sections(conn).items()):
        if len(years) < MIN_YEARS:
            continue
        for kind, task in (("promises", promise_task(body, years, d)), ("metrics", metric_task(body, years, d))):
            if task:
                p = d / f"{kind}-in-{body}.json"
                p.write_text(json.dumps(task, indent=1, ensure_ascii=False))
                written.append(p.name)
    return written


def validate(path: Path) -> list[str]:
    """Problems with an agent's output file, checked against its task file next to it."""
    kind = "promises" if path.name.startswith("promises-out-") else "metrics"
    task_path = path.with_name(path.name.replace("-out-", "-in-"))
    if not task_path.exists():
        return [f"no task file {task_path.name}"]
    task = json.loads(task_path.read_text())
    try:
        out = json.loads(path.read_text())
    except json.JSONDecodeError as e:
        return [f"not valid JSON: {e}"]
    probs = []
    if kind == "promises":
        want = {c["id"]: c for c in task["commitments"]}
        later = {x["id"]: x for x in task["later"]}
        seen = set()
        for v in out.get("verdicts", []):
            cid = v.get("id")
            if cid not in want:
                probs.append(f"{cid}: not a commitment id")
                continue
            if cid in seen:
                probs.append(f"{cid}: more than one verdict")
            seen.add(cid)
            if v.get("status") not in PROMISE_STATUSES:
                probs.append(f"{cid}: status must be one of {sorted(PROMISE_STATUSES)}")
            ev = v.get("evidence") or []
            if v.get("status") == "no_word":
                if ev:
                    probs.append(f"{cid}: no_word takes no evidence")
            elif not ev:
                probs.append(f"{cid}: {v.get('status')} needs evidence ids")
            for e in ev:
                if e not in later:
                    probs.append(f"{cid}: evidence {e} is not a later-item id")
                elif later[e]["year"] <= want[cid]["year"]:
                    probs.append(f"{cid}: evidence {e} is not from a later year than {want[cid]['year']}")
                elif e == cid:
                    probs.append(f"{cid}: cannot be its own evidence")
            if v.get("status") != "no_word" and not (v.get("note") or "").strip():
                probs.append(f"{cid}: needs a note")
        for cid in want.keys() - seen:
            probs.append(f"{cid}: missing verdict")
    else:
        ms = {m["id"]: m for m in task["metrics"]}
        for i, s in enumerate(out.get("series", [])):
            tag = f"series {i + 1} ({s.get('label')})"
            if not s.get("label") or not s.get("unit") or s.get("higher_is") not in {"good", "bad", "neutral"}:
                probs.append(f"{tag}: needs label, unit and higher_is good|bad|neutral")
            pts = [ms.get(p) for p in s.get("points", [])]
            if None in pts:
                probs.append(f"{tag}: unknown metric ids {[p for p in s.get('points', []) if p not in ms]}")
                continue
            ys = [p["year"] for p in pts]
            if len(set(ys)) != len(ys):
                probs.append(f"{tag}: more than one point in a year")
            if len(set(ys)) < MIN_YEARS:
                probs.append(f"{tag}: needs at least {MIN_YEARS} years")
            if len({UNIT_ALIAS.get(p["unit"], p["unit"]) for p in pts}) > 1:
                probs.append(f"{tag}: mixes units {sorted({p['unit'] for p in pts})}")
        if len(out.get("series", [])) > 8:
            probs.append("at most 8 series")
    return probs


def merge_repeats(task: dict, res: dict) -> list[dict]:
    """One row per plan: a plan promised again in later reports is followed to its last repeat, which carries the
    final verdict, and the row lists every year it was promised."""
    later = {x["id"]: x for x in task["later"]}
    by_id = {v["id"]: v for v in res["verdicts"]}
    commits = {c["id"]: c for c in task["commitments"]}
    nxt: dict[str, str] = {}
    for cid, v in by_id.items():
        if v["status"] == "repeated":
            reps = [e for e in v.get("evidence", []) if later.get(e, {}).get("kind") == "commitment"]
            if reps:
                nxt[cid] = min(reps, key=lambda e: later[e]["year"])
    heads = [cid for cid in commits if cid not in set(nxt.values())]
    rows = []
    for head in heads:
        chain, cur = [head], head
        while cur in nxt and nxt[cur] not in chain:
            cur = nxt[cur]
            chain.append(cur)
        # The last link carries the verdict; if it is a commitment from the latest report it has none yet.
        final = next(by_id[x] for x in reversed(chain) if x in by_id)
        c = commits[head]
        years = sorted({int(x.split(":")[0]) for x in chain})
        rows.append({
            **{k: c[k] for k in ("id", "year", "what", "kind", "by_when", "page")},
            "years": years, "status": final["status"], "note": final.get("note") or "",
            "evidence": [{"year": later[e]["year"], "text": later[e]["text"]} for e in final.get("evidence", []) if e in later],
        })
    return rows


def build(conn, d: Path, out_dir: Path) -> dict:
    """Merge the cards and the agents' verdicts and series into history.json."""
    secs = load_sections(conn)
    bodies = {}
    for body, years in sorted(secs.items()):
        if len(years) < MIN_YEARS:
            continue
        timeline = []
        for y in sorted(years):
            ss = years[y]
            main = max(ss, key=lambda s: len(s.get("summary") or "") + 200 * len(s.get("accomplishments") or []))
            timeline.append({
                "year": y, "doc": ss[0]["_doc"], "url": ss[0]["_url"], "name": main.get("name"),
                "summary": main.get("summary"),
                "pages": sorted({p for s in ss for p in (s.get("pages") or [])}),
                "staff": [{"name": p["name"], "role": p["role"]} for s in ss for p in (s.get("staff") or [])][:12],
                "accomplishments": [_text(a) for s in ss for a in (s.get("accomplishments") or [])][:8],
                "challenges": [_text(a) for s in ss for a in (s.get("challenges") or [])][:6],
            })
        entry = {"body": body, "years": [t["year"] for t in timeline], "timeline": timeline,
                 "promises": None, "series": []}

        pin, pout = d / f"promises-in-{body}.json", d / f"promises-out-{body}.json"
        if pin.exists() and pout.exists() and not validate(pout):
            task, res = json.loads(pin.read_text()), json.loads(pout.read_text())
            later = {x["id"]: x for x in task["later"]}
            by_id = {v["id"]: v for v in res["verdicts"]}
            entry["promises"] = merge_repeats(task, res)

        min_, mout = d / f"metrics-in-{body}.json", d / f"metrics-out-{body}.json"
        if min_.exists() and mout.exists() and not validate(mout):
            task, res = json.loads(min_.read_text()), json.loads(mout.read_text())
            ms = {m["id"]: m for m in task["metrics"]}
            entry["series"] = [{"label": s["label"], "unit": s["unit"], "higher_is": s["higher_is"],
                                "points": sorted(({"year": ms[p]["year"], "value": ms[p]["value"], "as_printed": ms[p]["label"]}
                                                  for p in s["points"]), key=lambda p: p["year"])}
                               for s in res["series"]]
        bodies[body] = entry
    result = {"source": "Southborough Annual Town Reports, read into document cards", "aliases": ALIASES, "bodies": bodies}
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "history.json").write_text(json.dumps(result, indent=1, ensure_ascii=False))
    return result


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="towndigest.history", description=__doc__.split("\n\n")[0])
    ap.add_argument("--export", type=Path, metavar="DIR")
    ap.add_argument("--validate", type=Path, nargs="+", metavar="FILE")
    ap.add_argument("--build", type=Path, metavar="DIR")
    ap.add_argument("--out", type=Path, default=Path("../web/content/government"))
    a = ap.parse_args(argv)
    if a.validate:
        bad = 0
        for f in a.validate:
            probs = validate(f)
            print(f"{f}: OK" if not probs else f"{f}: {len(probs)} problem(s)\n  " + "\n  ".join(probs[:30]))
            bad += bool(probs)
        sys.exit(1 if bad else 0)
    from .db import connect
    with connect(os.environ["DATABASE_URL"]) as conn:
        if a.export:
            print("\n".join(export(conn, a.export)))
        if a.build:
            r = build(conn, a.build, a.out)
            n = sum(1 for b in r["bodies"].values() if b["promises"])
            print(f"{len(r['bodies'])} departments, {n} with promises checked, "
                  f"{sum(len(b['series']) for b in r['bodies'].values())} trend series -> {a.out / 'history.json'}")


if __name__ == "__main__":
    main()
