"""Money on Town Meeting articles (docs/town-record-design.md): what the voted motion spends, saves or rescinds, and from
which source. Rules read only the plain cases (one amount, one source, one motion); everything else is read by an agent
from an exported block and kept in towns/<slug>/tm_money.yaml, every line with a quote that prints its amount.

  python -m towndigest.tm_money --town X --export DIR      # money-in-NNN.md for the articles rules can't read
  python -m towndigest.tm_money --town X --validate FILE   # money-out-NNN.json
  python -m towndigest.tm_money --town X --merge FILE ...  # into tm_money.yaml, then `towndigest town-meeting --load`
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from functools import lru_cache
from pathlib import Path

import yaml

USES = ("spend", "save", "limit", "rescind")
SOURCES = ("levy", "free_cash", "borrowing", "cpa", "enterprise", "stabilization", "other", "unstated")

DOLLARS = re.compile(r"\$\s?(\d{1,3}(?:\s?,\s?\d{3})+|\d+)(?:\.\d{2})?")
MONEY_WORDS = re.compile(r"(?i)\$\s?\d|appropriat|borrow|rescind|transfer\s+(?:from|a\s+sum|the\s+sum)|raise\s+and")
MOTION = re.compile(r"(?im)^[ \t]*(?:main\s+)?motion(?:\s+made)?\s*:")
RULING = re.compile(r"(?im)^[ \t]*(?:(?:main\s+|original\s+)?motion\b[^\n]{0,60}?\b(?:passe[sd]|passed|failed|carried)|the\s+moderator\s+declared)")


def norm(s: str | None) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


def amounts(text: str) -> list[float]:
    """Every dollar figure printed, in order. Commas may carry stray spaces in the reports' text."""
    return [float(re.sub(r"[\s,]", "", m.group(1))) for m in DOLLARS.finditer(text)]


def repair(text: str) -> str:
    """Two things the reports' text does to a figure: a space inside it ("$10 0,000") and a period for a comma
    ("$ 31.464.00")."""
    t = re.sub(r"(\$\s?\d{1,2}) (\d{1,2},\d{3})", r"\1\2", text)
    return re.sub(r"(?<![\d.])(\d{1,3})\.(\d{3})\.00(?!\d)", r"\1,\2.00", t)


def printed(amount: float, text: str) -> bool:
    """Is this whole figure printed, with or without a dollar sign (tables drop it)?"""
    t = re.sub(r"(?<=\d)[ \t]?,[ \t]?(?=\d{3})", ",", repair(text))
    forms = {f"{int(amount):,}", str(int(amount))}
    return any(re.search(rf"(?<![\d,.]){re.escape(f)}(?!\d|,\d)", t) for f in forms)


def _sources(t: str) -> set[str]:
    low = t.lower()
    found = set()
    if re.search(r"free\s+cash", low):
        found.add("free_cash")
    if re.search(r"\bborrow(?!ing in anticipation)", low):
        found.add("borrowing")
    if re.search(r"raise\s+and\s+appropriate|raised\s+and\s+appropriated|from\s+taxation", low):
        found.add("levy")
    if re.search(r"(?:from|transfer)\b[^.;]{0,80}community\s+preservation|community\s+preservation[^.;]{0,60}(?:reserve|fund balance|revenues)", low):
        found.add("cpa")
    if re.search(r"from\b[^.;]{0,60}(?:enterprise|water\s+(?:surplus|reserve|fund|retained)|receipts\s+reserved\s+water|retained\s+earnings)", low):
        found.add("enterprise")
    if re.search(r"from\b[^.;]{0,60}stabilization", low):
        found.add("stabilization")
    if re.search(r"from\b[^.;]{0,60}(?:overlay|ambulance|receipts\s+reserved(?!\s+water)|betterment|premium|trust\s+fund|donation)", low):
        found.add("other")
    return found


# The motion names taxes "or" something else and doesn't say which.
EITHER = re.compile(r"(?i)raised?\s+and\s+appropriated?,?\s+(?:and\s*/\s*)?or\s+(?:to\s+)?(?:borrow|transfer)")


def _use(t: str) -> str:
    low = t.lower()
    if re.search(r"\brescind", low):
        return "rescind"
    if re.search(r"revolving\s+fund", low) and re.search(r"spending\s+limit|limit", low):
        return "limit"
    if re.search(r"(?:\bto\b|\binto\b)\s+(?:the\s+)?[^.;]{0,50}(?:stabilization|opeb|post[- ]employment|trust)\b[^.;]{0,30}fund", low):
        return "save"
    return "spend"


def read_rules(kind: str, warrant_text: str, after: str) -> list[dict] | None:
    """The money lines, [] when the article moves none, or None when an agent has to read it.

    `after` is the report's text from the first motion on. With no written motion the article was moved as printed."""
    motions = list(MOTION.finditer(after))
    if not MONEY_WORDS.search(warrant_text or "") and not MONEY_WORDS.search(after[:4000]):
        return []
    if kind == "operating_budget" or len(motions) > 1 or re.search(r"(?i)amend", after[:6000]):
        return None
    if motions:
        end = RULING.search(after, motions[0].end())
        moved = after[motions[0].end(): end.start() if end else motions[0].end() + 3000]
        if re.search(r"(?i)as\s+printed|as\s+written", moved):
            moved = warrant_text
    else:
        moved = warrant_text
    moved = norm(moved)
    found, sources = amounts(moved), _sources(moved)
    if len(set(found)) != 1 or len(found) != 1 or len(sources) > 1 or found[0] < 100:
        return None
    if EITHER.search(moved) and sources <= {"levy"}:
        sources = {"unstated"}
    use = _use(moved)
    source = next(iter(sources)) if sources else None
    if source is None:
        if use not in ("rescind", "limit"):
            return None
        source = "unstated"
    return [{"what": None, "use": use, "source": source, "amount": found[0], "quote": moved[:300]}]


def recurring(kind: str, text: str) -> bool | None:
    """Does the money come back every year? Only where the article's kind settles it."""
    if kind == "operating_budget" or re.search(r"(?i)collective\s+bargaining|economic\s+cost\s+items", text or ""):
        return True
    return False if kind in ("capital", "cpa", "borrowing") else None


def check_entry(e: dict, text: str) -> list[str]:
    """An agent's reading of one article against the text it was given."""
    errs, flat = [], norm(text)
    if e.get("recurring") not in (True, False, None):
        errs.append("recurring must be true, false or null")
    for i, l in enumerate(e.get("lines") or [], 1):
        at = f"line {i}"
        if l.get("use") not in USES:
            errs.append(f"{at}: use must be one of {USES}")
        if l.get("source") not in SOURCES:
            errs.append(f"{at}: source must be one of {SOURCES}")
        q = norm(l.get("quote"))
        if not q or q not in flat:
            errs.append(f"{at}: the quote is not in the article's text, word for word")
        a = l.get("amount")
        if not isinstance(a, (int, float)) or a <= 0:
            errs.append(f"{at}: amount must be a positive number")
        elif not printed(a, q):
            errs.append(f"{at}: the quote does not print {a:,.0f}")
    return errs


# ---------------------------------------------------------------- files

def yaml_path(towns_dir: Path, town: str) -> Path:
    return towns_dir / town / "tm_money.yaml"


@lru_cache(maxsize=4)
def _parsed(text: str) -> dict[tuple[str, int], dict]:
    """A load reads the file once per meeting, and it takes most of a second to parse."""
    rows = yaml.load(text, Loader=getattr(yaml, "CSafeLoader", yaml.SafeLoader)) or []
    return {(r["meeting"], int(r["num"])): r for r in rows}


def read_yaml(towns_dir: Path, town: str) -> dict[tuple[str, int], dict]:
    p = yaml_path(towns_dir, town)
    return dict(_parsed(p.read_text())) if p.exists() else {}


HEAD = """# Money in Town Meeting articles

For each article below, list the money the motion actually voted on (after any amendment that passed; if the motion
failed or was postponed, list what was asked). Write one JSON file: a list, one object per article, in the order given:

{"meeting": "atm-2016-04-11", "num": 8, "recurring": true, "lines": [
  {"what": "Operating budget paid from free cash", "use": "spend", "source": "free_cash", "amount": 1155194,
   "quote": "Transfer from Free Cash 1,155,194"}]}

- One line per source (and per separate purpose when the text gives separate amounts for them). Lines must not overlap:
  never list both a total and its parts. A table of items under one source and a printed total = one line for the total.
- use: spend = pays for something; save = moves money into a stabilization, OPEB or trust fund; limit = only sets a
  spending cap (revolving funds); rescind = cancels earlier borrowing or appropriation.
- source: levy (raise and appropriate, taxation), free_cash, borrowing, cpa (Community Preservation), enterprise (water or
  sewer funds), stabilization, other (overlay, ambulance receipts, trust funds, anything else), unstated (the text names none).
  "Raise and appropriate or transfer" with no source chosen in the motion = unstated.
- quote: copied exactly from the article's text below (spacing may differ), printing that line's amount. Keep it short.
- recurring: true if the cost comes back every year (operating budget, salaries, contract raises), false if one-time,
  null if the text doesn't settle it.
- No money moved (a bylaw that only mentions a dollar figure, a report, an acceptance): "lines": [].
- Never compute or estimate an amount. Only figures printed in the text.

Then run, from the worker folder, until it prints OK:
  .venv/bin/python -m towndigest.tm_money --town {town} --validate <your file>
"""


def articles(conn, town: str, towns_dir: Path, key: str | None = None, meeting: dict | None = None) -> list[dict]:
    """Every loaded article with the report's text for it, from the first motion on."""
    from . import town_meeting as tm
    blocks: dict[tuple[str, int], str] = {}
    for m in [meeting] if meeting else tm.read_yaml(towns_dir, town):
        if key and m["id"] != key:
            continue
        doc = tm._section(tm._doc(conn, m.get("minutes_doc")), m.get("minutes_pages")) if m.get("minutes_doc") else None
        if not doc:
            continue
        b = doc["body"] or ""
        heads = list(tm.ARTICLE.finditer(b))
        for i, h in enumerate(heads):
            x = b[h.start(): heads[i + 1].start() if i + 1 < len(heads) else len(b)]
            k = (m["id"], int(h.group(1)))
            if len(x) > len(blocks.get(k, "")):
                blocks[k] = x
    out = []
    for r in conn.execute("""SELECT tm_key, num, kind, warrant_text FROM tm_articles
                              WHERE town_slug=%s AND (%s::text IS NULL OR tm_key=%s) ORDER BY tm_key, num""",
                          (town, key, key)).fetchall():
        out.append({**r, "after": after_motion(blocks.get((r["tm_key"], r["num"]), ""))})
    return out


def after_motion(block: str) -> str:
    """The report's text for an article from where its motion or result starts; '' when there is none."""
    m = re.search(r"(?m)^[ \t]*(?:(?:MAIN |ORIGINAL )?MOTION\b|Motion\b|A MOTION\b|AMENDMENT\b|PASSED\b|FAILED\b|"
                  r"INDEFINITELY\b|ARTICLE (?:PASSED|FAILED)\b|THE MODERATOR\b)", block)
    return block[m.start():] if m else ""


def text_for_agent(a: dict, limit: int = 14000) -> str:
    """Warrant text and the motion onward. A budget's long table is cut to the lines that move or total money."""
    after = a["after"]
    if len(after) > limit:
        keep = re.compile(r"(?i)motion|amend|passed|failed|transfer|raise|appropriat|total|borrow|balance|sum of")
        lines = after.splitlines()
        picked = [ln for i, ln in enumerate(lines) if i < 60 or i > len(lines) - 25 or keep.search(ln)]
        after = "\n".join(picked)[:limit * 2]
    body = f"WARRANT: {norm(a['warrant_text'])}\n\nTOWN CLERK:\n{after}"
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n", body)).strip()


def apply(conn, town: str, towns_dir: Path, meeting: dict) -> list[str]:
    """Rebuild one meeting's money rows. Called by town_meeting.load after the articles and results are in."""
    key = meeting["id"]
    hand = read_yaml(towns_dir, town)
    warns = []
    conn.execute("DELETE FROM tm_money WHERE town_slug=%s AND tm_key=%s", (town, key))
    for a in articles(conn, town, towns_dir, key, meeting):
        e = hand.get((key, a["num"]))
        if e:
            lines, by, again = e.get("lines") or [], e.get("by") or "agent", e.get("recurring")
            if bad := check_entry(e, text_for_agent(a)):
                warns.append(f"tm_money.yaml article {a['num']}: {bad[0]}")
                lines, by, again = None, None, None
        else:
            lines = read_rules(a["kind"], a["warrant_text"] or "", a["after"]) if a["warrant_text"] else None
            by, again = ("rules", recurring(a["kind"], a["warrant_text"])) if lines is not None else (None, None)
        conn.execute("UPDATE tm_articles SET money_by=%s, recurring=%s WHERE town_slug=%s AND tm_key=%s AND num=%s",
                     (by, again if lines else None, town, key, a["num"]))
        for i, l in enumerate(lines or [], 1):
            conn.execute("""INSERT INTO tm_money (town_slug, tm_key, num, line, what, use, source, amount, quote, by)
                            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                         (town, key, a["num"], i, l.get("what"), l["use"], l["source"], l["amount"], norm(l.get("quote")), by))
    return warns


def main(argv: list[str] | None = None) -> int:
    from . import db
    from .config import Settings
    ap = argparse.ArgumentParser()
    ap.add_argument("--town", required=True)
    ap.add_argument("--export", type=Path)
    ap.add_argument("--validate", type=Path)
    ap.add_argument("--merge", type=Path, nargs="+")
    ap.add_argument("--chunk", type=int, default=45000)
    args = ap.parse_args(argv)
    settings = Settings.from_env()
    towns = settings.towns_dir
    with db.connect(settings.database_url) as conn:
        texts = {(a["tm_key"], a["num"]): (a, text_for_agent(a)) for a in articles(conn, args.town, towns)}
    if args.export:
        args.export.mkdir(parents=True, exist_ok=True)
        hand = read_yaml(towns, args.town)
        todo = [(k, t) for k, (a, t) in texts.items()
                if k not in hand and a["warrant_text"] and read_rules(a["kind"], a["warrant_text"], a["after"]) is None]
        parts, size = [[]], 0
        for k, t in todo:
            if parts[-1] and size + len(t) > args.chunk:
                parts.append([])
                size = 0
            parts[-1].append(f"\n\n## meeting {k[0]}, article {k[1]}\n\n{t}")
            size += len(t)
        for i, part in enumerate(parts if todo else [], 1):
            (args.export / f"money-in-{i:03d}.md").write_text(HEAD.replace("{town}", args.town) + "".join(part))
        print(f"{len(todo)} articles in {len(parts) if todo else 0} files")
        return 0
    bad, merged = 0, read_yaml(towns, args.town)
    for f in [args.validate] if args.validate else args.merge or []:
        try:
            rows = json.loads(f.read_text())
            assert isinstance(rows, list)
        except Exception as ex:  # noqa: BLE001 - reported to the agent
            print(f"{f.name}: not a JSON list ({ex})")
            return 1
        # every article of the matching input file must be answered
        src = f.with_name(f.name.replace("-out-", "-in-")).with_suffix(".md")
        if src.exists():
            want = {(m, int(n)) for m, n in re.findall(r"(?m)^## meeting (\S+), article (\d+)$", src.read_text())}
            missing = want - {(r.get("meeting"), r.get("num")) for r in rows}
            if missing:
                print(f"{f.name}: no answer for {sorted(missing)}")
                bad += 1
        for r in rows:
            k = (r.get("meeting"), r.get("num"))
            errs = ["no such article"] if k not in texts else check_entry(r, texts[k][1])
            for e in errs:
                print(f"{f.name}: {k[0]} article {k[1]}: {e}")
            bad += bool(errs)
            if not errs and args.merge:
                merged[k] = {"meeting": k[0], "num": k[1], "by": "agent", "recurring": r.get("recurring"),
                             "lines": [{x: l.get(x) for x in ("what", "use", "source", "amount", "quote")} for l in r.get("lines") or []]}
    if args.merge:
        yaml_path(towns, args.town).write_text(
            "# Money read from Town Meeting articles the rules can't (worker/towndigest/tm_money.py). Set `by: human` on a\n"
            "# corrected entry. Each quote must be in the article's text and print its amount.\n"
            + yaml.safe_dump([merged[k] for k in sorted(merged)], sort_keys=False, allow_unicode=True, width=120))
        print(f"tm_money.yaml: {len(merged)} articles")
    print("OK" if not bad else f"{bad} problems")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
