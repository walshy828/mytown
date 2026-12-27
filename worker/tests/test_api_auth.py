"""Every worker API address but /health needs the shared secret, checked before anything else (no database needed)."""
from __future__ import annotations

import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

from towndigest.api import make_handler
from towndigest.config import Settings

PATHS = [("GET", p) for p in ("/schedules", "/youtube", "/page-image", "/page-image/info", "/transcribe/job", "/transcribe/outputs", "/nope")] \
    + [("POST", p) for p in ("/run", "/run/stop", "/ai", "/upload", "/catalog", "/topics", "/enrich", "/transcribe/import", "/schedules", "/nope")]


def _serve(token: str | None):
    s = Settings(database_url="postgresql://nobody@127.0.0.1:1/none", data_dir=Path("."), towns_dir=Path("."),
                 migrations_dir=Path("."), worker_api_token=token)
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(s, {}, None))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def _status(port: int, method: str, path: str, token: str | None) -> int:
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", method=method, data=b"{}" if method == "POST" else None,
                                 headers={"x-api-token": token} if token is not None else {})
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


@pytest.mark.parametrize("configured,sent", [("right", None), ("right", "wrong"), ("right", "\xe9"), (None, ""), ("", "")])
def test_refused_without_the_secret(configured, sent):
    httpd = _serve(configured)
    try:
        port = httpd.server_address[1]
        assert {_status(port, m, p, sent) for m, p in PATHS} == {401}
        assert _status(port, "GET", "/health", None) == 200
    finally:
        httpd.shutdown()


def test_accepted_with_the_secret():
    httpd = _serve("right")
    try:
        assert _status(httpd.server_address[1], "GET", "/nope", "right") == 404
    finally:
        httpd.shutdown()
