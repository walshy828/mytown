"""The admin page's path: POST /topics {"action": "radar"} pins, hides and clears a card and picks the week again."""
from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

from psycopg.types.json import Jsonb
from test_collect_db import ROOT, settings  # noqa: F401  (pytest fixture)

from towndigest import db
from towndigest.api import make_handler
from towndigest.config import load_town

TOKEN = "test-token-radar"


def _post(port: int, body: dict) -> tuple[int, dict]:
    req = urllib.request.Request(f"http://127.0.0.1:{port}/topics?town=southborough-ma", method="POST",
                                 data=json.dumps(body).encode(), headers={"x-api-token": TOKEN, "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_radar_pin_hide_clear(settings):  # noqa: F811
    town = load_town(ROOT / "towns" / "southborough-ma.yaml")
    with db.connect(settings.database_url) as conn:
        db.sync_town(conn, town)
        conn.execute(
            """INSERT INTO gaps (town_slug, gap_key, what, missing, known, who, who_label, ask, page, origin)
               VALUES ('southborough-ma','capital:test-plan','What is in the plan?','The plan itself.',%s,'cipc',
                       'Capital Improvement and Planning Committee','Could the Committee post it?','capital','yaml')""",
            (Jsonb([]),))
        conn.commit()
    s = settings.model_copy(update={"worker_api_token": TOKEN})
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(s, {town.slug: town}, None))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    port = httpd.server_address[1]
    try:
        code, out = _post(port, {"action": "radar", "op": "pin", "ref": "gap:capital:test-plan", "author": "ed@example.org"})
        assert code == 200, out
        assert any("What is in the plan?" in c for c in out["result"]["cards"])

        code, out = _post(port, {"action": "radar", "op": "hide", "ref": "gap:capital:test-plan", "reason": "answered by phone"})
        assert code == 200 and not any("What is in the plan?" in c for c in out["result"]["cards"])
        with db.connect(settings.database_url) as conn:
            live = conn.execute("SELECT action, reason FROM radar_overrides WHERE revoked_at IS NULL").fetchall()
        assert [(r["action"], r["reason"]) for r in live] == [("hide", "answered by phone")]   # the hide replaced the pin

        code, out = _post(port, {"action": "radar", "op": "clear", "ref": "gap:capital:test-plan"})
        assert code == 200
        with db.connect(settings.database_url) as conn:
            assert conn.execute("SELECT count(*) AS n FROM radar_overrides WHERE revoked_at IS NULL").fetchone()["n"] == 0

        assert _post(port, {"action": "radar", "op": "pin", "ref": "nonsense"})[0] == 400
        assert _post(port, {"action": "radar", "op": "delete", "ref": "gap:x:y"})[0] == 400
        assert _post(port, {"action": "radar", "op": "rebuild"})[0] == 200
    finally:
        httpd.shutdown()
