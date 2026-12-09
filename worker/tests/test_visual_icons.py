"""Every configured board and every department history has its own icon (web/src/lib/body-icons.json), so a new
board doesn't quietly get the generic one. See docs/visual-language.md §3a."""
from __future__ import annotations

import json
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
ICONS = json.loads((ROOT / "web/src/lib/body-icons.json").read_text())
RULES = [(re.compile(p), i) for p, i in ICONS["rules"]]


def icon_for(slug: str) -> str | None:
    return next((i for r, i in RULES if r.search(slug)), None)


def test_configured_boards_have_icons():
    boards = yaml.safe_load((ROOT / "towns/southborough-ma.yaml").read_text())["boards"]
    missing = [s for s in boards if not icon_for(s)]
    assert not missing, f"add these boards to web/src/lib/body-icons.json: {missing}"


def test_department_histories_have_icons():
    f = ROOT / "web/content/government/history.json"
    bodies = json.loads(f.read_text())["bodies"] if f.exists() else {}
    missing = [s for s in bodies if not icon_for(s)]
    assert not missing, f"add these departments to web/src/lib/body-icons.json: {missing}"


def test_area_icons_are_known():
    """Area icons in topic_areas.yaml must be names the web app imports (ICON_NAMES in web/src/lib/visual.ts)."""
    known = set(re.findall(r'"([A-Z][A-Za-z0-9]+)"', (ROOT / "web/src/lib/visual.ts").read_text().split("as const")[0]))
    areas = yaml.safe_load((ROOT / "towns/southborough-ma/topic_areas.yaml").read_text())["areas"]
    bad = [(a["id"], a.get("icon")) for a in areas if a.get("icon") and a["icon"] not in known]
    assert not bad, f"unknown icons (add to ICON_NAMES and components/visual.tsx): {bad}"
    body_icons = {i for _, i in ICONS["rules"]} | {ICONS["fallback"]}
    assert body_icons <= known, f"body icons missing from ICON_NAMES: {body_icons - known}"
