"""Build the town staff lists: towns/<slug>/staff.yaml -> web/content/government/staff.json.

Names, titles and departments only, from a public records release. The check refuses any pay field or dollar
figure, and any name on a job that is shown as a count.

Run:  cd worker && python -m towndigest.staff            (add --check to validate without writing)
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[2]

# Casual, seasonal and student jobs and the senior work-off program: a count, never a name.
COUNT_ONLY = re.compile(r"poll worker|work(ing)?[ -]off|seasonal|recreation staff|\bpages?\b|detail|call |registrar|intern\b|camp|counselor", re.I)
ALLOWED = {
    "top": {"source", "departments"},
    "source": {"title", "url", "released", "year"},
    "department": {"name", "page", "roles", "counted", "note", "note_url"},
    "role": {"title", "people"},
    "counted": {"title", "count"},
}


def check(data: dict[str, Any]) -> list[str]:
    errors: list[str] = []

    def keys(node: dict[str, Any], kind: str, at: str) -> None:
        for k in set(node) - ALLOWED[kind]:
            errors.append(f"{at}: unexpected field '{k}'")

    keys(data, "top", "top")
    keys(data.get("source", {}), "source", "source")
    for d in data.get("departments", []):
        at = d.get("name", "?")
        keys(d, "department", at)
        for r in d.get("roles", []):
            keys(r, "role", at)
            if COUNT_ONLY.search(r.get("title", "")):
                errors.append(f"{at}: '{r['title']}' is shown as a count, never by name")
            if not r.get("people"):
                errors.append(f"{at}: '{r.get('title')}' has no people")
        for c in d.get("counted", []):
            keys(c, "counted", at)
            if not isinstance(c.get("count"), int) or c["count"] < 1:
                errors.append(f"{at}: '{c.get('title')}' needs a count")
    if "$" in json.dumps(data, default=str):
        errors.append("a dollar figure: pay is never kept")
    return errors


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--town", default="southborough-ma")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    data = yaml.safe_load((ROOT / "towns" / args.town / "staff.yaml").read_text())
    errors = check(data)
    if errors:
        raise SystemExit("\n".join(errors))
    deps = data["departments"]
    named = sum(len(r["people"]) for d in deps for r in d.get("roles", []))
    counted = sum(c["count"] for d in deps for c in d.get("counted", []))
    print(f"{len(deps)} departments, {named} named, {counted} counted")
    if not args.check:
        out = ROOT / "web" / "content" / "government" / "staff.json"
        out.write_text(json.dumps(data, indent=1, ensure_ascii=False, default=str) + "\n")
        print(f"wrote {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
