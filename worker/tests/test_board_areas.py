"""Every board file names a group that /boards draws (AREAS in web/src/lib/boards.ts); one it doesn't know would drop off the page."""
from __future__ import annotations

import json
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]


def test_every_board_is_in_a_known_group_and_built():
    block = re.search(r"export const AREAS.*?\n\];", (ROOT / "web/src/lib/boards.ts").read_text(), re.S).group(0)
    known = set(re.findall(r'id: "([^"]+)"', block))
    files = {b["slug"]: b["area"] for b in (yaml.safe_load(f.read_text()) for f in (ROOT / "towns/southborough-ma/boards").glob("*.yaml"))}
    assert set(files.values()) == known
    built = {b["slug"]: b["area"] for b in json.loads((ROOT / "web/content/government/boards.json").read_text())["boards"]}
    assert built == files, "run python -m towndigest.board_profiles --build"
