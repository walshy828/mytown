"""The walkthrough for new readers (web/src/lib/tour.ts) points at real pages and at elements that are still marked, so
renaming a page or redrawing a card can't quietly break a stop. See docs/tour-design.md."""
from __future__ import annotations

import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[2] / "web/src"
TOUR = (WEB / "lib/tour.ts").read_text()
STOPS = re.findall(r'\{ target: "([^"]+)", page: ("[^"]+"|TOP_TOPIC), icon: "([^"]+)"', TOUR)


def test_every_stop_was_read():
    assert len(STOPS) == TOUR.count("{ target:") > 5


def test_pages_exist():
    pages = [p.strip('"') for _, p, _ in STOPS if p != "TOP_TOPIC"] + re.findall(r'\{ href: "([^"]+)"', TOUR)
    missing = [p for p in pages if not (WEB / "app" / p.strip("/") / "page.tsx").exists()]
    assert not missing, f"the tour opens pages that don't exist: {missing}"


def test_targets_are_marked():
    marked = {m for f in WEB.rglob("*.tsx") for m in re.findall(r'data-tour="([^"]+)"', f.read_text())}
    missing = [t for t, _, _ in STOPS if t not in marked]
    assert not missing, f'put data-tour="..." back on the element each stop points at: {missing}'


def test_icons_are_known():
    known = set(re.findall(r'"([A-Z][A-Za-z0-9]+)"', (WEB / "lib/visual.ts").read_text().split("as const")[0]))
    assert set(re.findall(r'icon: "([^"]+)"', TOUR)) <= known
