"""Town elections and ballot questions (docs/town-record-design.md), read from the Town Clerk's results and kept in
towns/<slug>/elections.yaml. Every contest's parts must add to its total and every figure must be printed on its page.

  python -m towndigest.elections --export DIR          # election-in-<year>.md, one per report
  python -m towndigest.elections --validate FILE       # election-out-<year>.json
  python -m towndigest.elections --merge FILE ...      # into elections.yaml
  python -m towndigest.elections [--check]             # web/content/elections/elections.json
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

import yaml

# year -> (document, pages that print election results). A new report or results file = a line here.
SOURCES = {
    "2013": (292, [(110, 112)]), "2014": (290, [(117, 123)]), "2015": (288, [(131, 132)]),
    "2016": (280, [(79, 81), (137, 143), (154, 157)]), "2017": (279, [(133, 135)]), "2018": (278, [(113, 123)]),
    "2019": (275, [(106, 107)]), "2020": (266, [(70, 82)]), "2021": (258, [(76, 77)]), "2022": (262, [(131, 131), (144, 152)]),
    "2023": (155, [(78, 79)]), "2024": (154, [(82, 87)]), "2025": (160, [(84, 85)]), "2026": (447, [(1, 30)]),
}

HEAD = """# Town election results

Below are pages of a Town Clerk's report. List every TOWN election in them (annual town election and any special town
election, including ballot questions on a town ballot). Leave out state elections, state primaries, presidential primaries
and Town Meeting. Write one JSON file: a list of elections.

[{"date": "2023-05-09", "kind": "annual", "page": 78, "ballots_cast": 1065, "registered_voters": null,
  "contests": [{"office": "Town Clerk", "term": "3 years", "seats": 1, "page": 78,
                "candidates": [{"name": "James F. Hegarty", "votes": 932}], "others": 2, "blanks": 131, "total": 1065}],
  "questions": [{"num": "1", "page": 79, "text": "Shall the Town ... (word for word as printed, whole question)",
                 "yes": 500, "no": 400, "blanks": 10, "total": 910}]}]

- Copy figures exactly. With precincts, use the TOTALS column. A regional school contest with a Southborough and a
  Northborough column: use Southborough's figures only, and name the office with the town the candidate is from.
- candidates: every named person, including write-ins the clerk names. others: the "All Others"/"Others" figure.
  A dash is 0. seats: how many to vote for. total = candidates + others + blanks, as printed.
- kind: annual or special. ballots_cast and registered_voters: only if printed, else null.
- Columns are side by side in some years: keep each contest's own numbers together.
- Never compute or guess a figure. If a figure is unreadable, leave the whole contest out and report it.
- A page with no town election: ignore it. No town election at all: write [].

Then run, from the worker folder, until it prints OK:
  .venv/bin/python -m towndigest.elections --validate <your file>
"""


def tidy(s: str) -> str:
    return s.translate(str.maketrans({"Ɵ": "ti", "Ʃ": "tt", "ƫ": "tt", "Ō": "ft", "\xa0": " "}))


def pages_of(body: str) -> dict[int, str]:
    parts = re.split(r"(?m)^--- page (\d+)[^\n]*---[ \t]*$", body or "")
    if len(parts) == 1:
        return {1: tidy(body or "")}
    return {int(parts[i]): tidy(parts[i + 1]) for i in range(1, len(parts), 2)}


def printed(n: int, text: str) -> bool:
    if n == 0:
        return True   # printed as 0, a dash, or a blank cell
    t = re.sub(r"(?<=\d),(?=\d{3})", "", text)
    return re.search(rf"(?<![\d.]){n}(?![\d.])", t) is not None


def check(elections: list, pages: dict[int, str]) -> list[str]:
    errs: list[str] = []
    for e in elections:
        tag = str(e.get("date"))
        try:
            date.fromisoformat(tag)
        except ValueError:
            errs.append(f"{tag}: date must be YYYY-MM-DD")
        if e.get("kind") not in ("annual", "special"):
            errs.append(f"{tag}: kind must be annual or special")
        for c in (e.get("contests") or []) + (e.get("questions") or []):
            what = f"{tag} {c.get('office') or 'question ' + str(c.get('num'))}"
            page = pages.get(c.get("page"))
            if page is None:
                errs.append(f"{what}: page {c.get('page')} is not one of the pages given")
                continue
            if "office" in c:
                parts = [x.get("votes") for x in c.get("candidates") or []] + [c.get("others"), c.get("blanks")]
            else:
                parts = [c.get("yes"), c.get("no"), c.get("blanks")]
                if not str(c.get("text") or "").strip():
                    errs.append(f"{what}: no question text")
            total = c.get("total")
            if not all(isinstance(v, int) and v >= 0 for v in parts + [total]):
                errs.append(f"{what}: figures must be whole numbers")
                continue
            if sum(parts) != total:
                errs.append(f"{what}: parts add to {sum(parts)}, total says {total}")
            # image: true = a person or the reviewing model read it off the page image; the text layer lost it
            missing = [] if c.get("image") else [v for v in parts + [total] if not printed(v, page)]
            if missing:
                errs.append(f"{what}: not printed on page {c['page']}: {missing}")
            cast, seats = e.get("ballots_cast"), c.get("seats", 1)
            if cast and total not in (cast * seats, cast):
                errs.append(f"{what}: total {total} is not ballots cast ({cast}) times seats ({seats})")
    return errs


def combine(rows: list[dict]) -> list[dict]:
    """One entry per date: results that run over several pages may come listed page by page."""
    out: dict[str, dict] = {}
    for r in rows:
        e = out.setdefault(str(r.get("date")), {**r, "contests": [], "questions": []})
        e["contests"] += r.get("contests") or []
        e["questions"] += r.get("questions") or []
        for k in ("ballots_cast", "registered_voters"):
            e[k] = e.get(k) or r.get(k)
    return list(out.values())


def winners(contest: dict) -> list[str]:
    """The top `seats` named candidates; a tie at the last seat names no one for it."""
    ranked = sorted(contest.get("candidates") or [], key=lambda c: -c["votes"])
    seats = contest.get("seats", 1)
    if len(ranked) > seats and ranked[seats - 1]["votes"] == ranked[seats]["votes"]:
        return [c["name"] for c in ranked if c["votes"] > ranked[seats]["votes"]]
    return [c["name"] for c in ranked[:seats]]


# ---------------------------------------------------------------- files

def yaml_path(towns: Path, town: str) -> Path:
    return towns / town / "elections.yaml"


def read_yaml(towns: Path, town: str) -> list[dict]:
    p = yaml_path(towns, town)
    return (yaml.safe_load(p.read_text()) or []) if p.exists() else []


HAND = ("about", "article", "basis", "exclusion")   # written by a person on a ballot question; a re-merge keeps them


def keep_hand(new: dict, old: dict | None) -> dict:
    by_num = {str(q.get("num")): q for q in (old or {}).get("questions") or []}
    for q in new.get("questions") or []:
        q.update({k: v for k, v in by_num.get(str(q.get("num")), {}).items() if k in HAND})
    return new


def articles(conn, town: str) -> dict[tuple[str, int], dict]:
    """The Town Meeting articles ballot questions point to, with how Town Meeting voted."""
    rows = conn.execute(
        """SELECT a.tm_key, a.num, a.title, t.title AS meeting, t.meeting_date, o.action,
                  COALESCE(o.doc_id, a.warrant_doc_id) AS doc,
                  CASE WHEN o.doc_id IS NULL THEN a.warrant_page ELSE o.page END AS page
             FROM tm_articles a JOIN town_meetings t USING (town_slug, tm_key)
             LEFT JOIN LATERAL (SELECT action, doc_id, page FROM tm_outcomes o
                  WHERE o.town_slug=a.town_slug AND o.tm_key=a.tm_key AND o.num=a.num
                  ORDER BY certified DESC, seq DESC LIMIT 1) o ON true
            WHERE a.town_slug=%s""", (town,))
    return {(r["tm_key"], r["num"]): {
        "title": r["title"], "meeting": r["meeting"], "date": str(r["meeting_date"]), "num": r["num"],
        "action": r["action"], "doc": r["doc"], "page": r["page"]} for r in rows}


def build(elections: list[dict], arts: dict | None = None) -> dict:
    """What the web page reads: winners and pass/fail worked out here, newest first."""
    arts = arts or {}
    out = []
    for e in sorted(elections, key=lambda e: e["date"], reverse=True):
        out.append({
            "date": str(e["date"]), "kind": e["kind"], "doc": e["doc"], "page": e.get("page"),
            "ballots_cast": e.get("ballots_cast"), "registered_voters": e.get("registered_voters"),
            "contests": [{**c, "winners": winners(c), "contested": len(c.get("candidates") or []) > c.get("seats", 1)}
                         for c in e.get("contests") or []],
            "questions": [{**q, "passed": q["yes"] > q["no"],
                           "article": arts.get((q["article"]["meeting"], q["article"]["num"])) if q.get("article") else None}
                          for q in e.get("questions") or []],
        })
    return {"elections": out}


def main(argv: list[str] | None = None) -> int:
    from . import db
    from .config import Settings
    ap = argparse.ArgumentParser()
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--export", type=Path)
    ap.add_argument("--validate", type=Path)
    ap.add_argument("--merge", type=Path, nargs="+")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    settings = Settings.from_env()
    towns = settings.towns_dir
    with db.connect(settings.database_url) as conn:
        ids = [d for d, _ in SOURCES.values()]
        docs = {r["id"]: pages_of(r["body"]) for r in conn.execute("SELECT id, body FROM documents WHERE id = ANY(%s)", (ids,))}
        arts = articles(conn, args.town)
    if args.export:
        args.export.mkdir(parents=True, exist_ok=True)
        for year, (doc, spans) in SOURCES.items():
            text = "".join(f"\n\n=== page {n} ===\n{re.sub(r'[ \t]{4,}', '    ', t).rstrip()}"
                           for a, b in spans for n, t in docs.get(doc, {}).items() if a <= n <= b)
            (args.export / f"election-in-{year}.md").write_text(HEAD + text)
            print(year, len(text))
        return 0
    have = {(e["doc"], str(e["date"])): e for e in read_yaml(towns, args.town)}
    bad = 0
    for f in [args.validate] if args.validate else args.merge or []:
        year = re.search(r"-(\d{4})\.json$", f.name)
        if not year or year.group(1) not in SOURCES:
            print(f"{f.name}: the name must end in -<year>.json")
            return 1
        doc = SOURCES[year.group(1)][0]
        try:
            rows = json.loads(f.read_text())
            assert isinstance(rows, list)
        except Exception as ex:  # noqa: BLE001 - reported to the agent
            print(f"{f.name}: not a JSON list ({ex})")
            return 1
        errs = check(rows, docs[doc])
        for x in errs:
            print(f"{f.name}: {x}")
        bad += len(errs)
        if args.merge:
            for e in combine(rows):
                if not check([e], docs[doc]):
                    have[(doc, str(e["date"]))] = keep_hand({"doc": doc, **e}, have.get((doc, str(e["date"]))))
    if args.merge:
        ordered = sorted(have.values(), key=lambda e: str(e["date"]))
        yaml_path(towns, args.town).write_text(
            "# Town elections and ballot questions, from the Town Clerk's results (worker/towndigest/elections.py).\n"
            "# Each contest's parts add to its total and each figure is printed on its page. Rebuild the page with\n"
            "# `python -m towndigest.elections` after editing.\n" + yaml.safe_dump(ordered, sort_keys=False, allow_unicode=True, width=120))
        print(f"elections.yaml: {len(ordered)} elections")
    if args.validate or args.merge:
        print("OK" if not bad else f"{bad} problems")
        return 1 if bad else 0
    elections = read_yaml(towns, args.town)
    errs = [x for e in elections for x in check([e], docs.get(e["doc"], {}))]
    errs += [f"{e['date']} question {q.get('num')}: no article {q['article']}" for e in elections
             for q in e.get("questions") or []
             if q.get("article") and (q["article"]["meeting"], q["article"]["num"]) not in arts]
    for x in errs:
        print(x)
    if not args.check and not errs:
        out = towns.parent / "web" / "content" / "elections" / "elections.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(build(elections, arts), indent=1, ensure_ascii=False) + "\n")
        print(f"wrote {out}: {len(elections)} elections")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
