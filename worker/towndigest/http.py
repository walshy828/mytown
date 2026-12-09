"""Polite HTTP client: one request at a time per host, minimum spacing, retries with backoff.

The Southborough site resets TLS connections when hit in bursts, so every collector goes
through this client rather than calling httpx directly.

The spacing is shared by every client in the process: the document catalog runs in its own thread beside the
daily collection, each with its own client, and together they must still keep to one request per
`min_interval` per host (two clients pacing alone would hit the site twice as often).
"""
from __future__ import annotations

import json
import logging
import threading
import time
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx

log = logging.getLogger(__name__)

USER_AGENT = "Mozilla/5.0 (compatible; TownDashboard/0.1; personal civic news reader)"


@dataclass
class Fetched:
    url: str
    status: int
    content_type: str
    content: bytes
    headers: dict[str, str]

    @property
    def text(self) -> str:
        return self.content.decode("utf-8", errors="replace")


class FetchError(RuntimeError):
    pass


# Process-wide request slots per host: the next moment a request to that host may start.
_pace_lock = threading.Lock()
_next_slot: dict[str, float] = {}


class PoliteClient:
    def __init__(self, min_interval: float = 2.0, retries: int = 4, timeout: float = 60.0,
                 max_bytes: int | None = None, sleep=time.sleep):
        self.min_interval = min_interval
        self.retries = retries
        self.max_bytes = max_bytes
        self._sleep = sleep
        # Tests pass a fake sleep that does not wait; real time would then pile up in the shared slots.
        self._shared = sleep is time.sleep
        self._last: dict[str, float] = {}
        self._client = httpx.Client(
            headers={"User-Agent": USER_AGENT, "Accept": "*/*"},
            follow_redirects=True,
            timeout=timeout,
            http2=False,
        )

    def close(self) -> None:
        self._client.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def _wait_turn(self, host: str) -> None:
        last = self._last.get(host)     # this client's own last answer: never start before it plus the interval
        if last is not None:
            delay = self.min_interval - (time.monotonic() - last)
            if delay > 0:
                self._sleep(delay)
        if not self._shared:
            return
        with _pace_lock:                # then take the next free slot for the host, shared with other clients
            now = time.monotonic()
            slot = max(now, _next_slot.get(host, 0.0))
            _next_slot[host] = slot + self.min_interval
        if slot > now:
            self._sleep(slot - now)

    def peek(self, url: str) -> tuple[int, str | None]:
        """GET without following redirects and without reading the body: (status, Location header).
        Lists a CivicPlus Document Center from its redirects (some sites answer HEAD with 404, so GET it is).
        Same pacing and retries as get(); 4xx is a normal answer here, not an error."""
        host = urlsplit(url).netloc
        last_err: Exception | None = None
        for attempt in range(self.retries + 1):
            self._wait_turn(host)
            try:
                with self._client.stream("GET", url, follow_redirects=False) as r:
                    self._last[host] = time.monotonic()
                    if r.status_code in (429, 500, 502, 503, 504):
                        raise FetchError(f"HTTP {r.status_code}")
                    if r.status_code == 202 and r.headers.get("x-amzn-waf-action"):
                        raise FetchError("blocked by a bot-detection challenge")
                    return r.status_code, r.headers.get("location")
            except FetchError as e:
                last_err = e
                if "bot-detection" in str(e):
                    break
            except (httpx.TransportError, httpx.TimeoutException) as e:
                self._last[host] = time.monotonic()
                last_err = e
                if "UNEXPECTED_EOF" in str(e) and attempt >= 1:
                    break
            if attempt < self.retries:
                backoff = min(120.0, 5.0 * (2 ** attempt))
                log.warning("GET %s failed (%s); retry %d in %.0fs", url, last_err, attempt + 1, backoff)
                self._sleep(backoff)
        raise FetchError(f"GET {url} failed: {last_err}")

    def get(self, url: str, *, max_bytes: int | None = None) -> Fetched:
        return self._send("GET", url, max_bytes=max_bytes)

    def post_json(self, url: str, payload: dict) -> object:
        """POST a JSON body and parse the JSON answer (the CivicPlus pages' own listing endpoints). Same pacing."""
        f = self._send("POST", url, json_body=payload)
        try:
            return json.loads(f.content)
        except ValueError as e:
            raise FetchError(f"POST {url}: not JSON ({f.content_type or 'unknown type'})") from e

    def _send(self, method: str, url: str, *, json_body: dict | None = None, max_bytes: int | None = None) -> Fetched:
        host = urlsplit(url).netloc
        limit = max_bytes or self.max_bytes
        last_err: Exception | None = None
        for attempt in range(self.retries + 1):
            self._wait_turn(host)
            try:
                with self._client.stream(method, url, json=json_body) as r:
                    self._last[host] = time.monotonic()
                    if r.status_code in (429, 500, 502, 503, 504):
                        raise FetchError(f"HTTP {r.status_code}")
                    if r.status_code == 202 and r.headers.get("x-amzn-waf-action"):
                        # Bot challenge: do not try to get around it.
                        raise FetchError("blocked by a bot-detection challenge; use a manual export instead")
                    clen = r.headers.get("content-length")
                    if limit and clen and int(clen) > limit:
                        raise FetchError(f"too large: {int(clen)} bytes > {limit}")
                    chunks, size = [], 0
                    for chunk in r.iter_bytes():
                        size += len(chunk)
                        if limit and size > limit:
                            raise FetchError(f"too large: > {limit} bytes")
                        chunks.append(chunk)
                    if r.status_code >= 400:
                        raise FetchError(f"HTTP {r.status_code} for {url}")
                    return Fetched(str(r.url), r.status_code, r.headers.get("content-type", ""),
                                   b"".join(chunks), dict(r.headers))
            except FetchError as e:
                last_err = e
                if "too large" in str(e) or "bot-detection" in str(e) or str(e).startswith("HTTP 4"):
                    break
            except (httpx.TransportError, httpx.TimeoutException) as e:
                self._last[host] = time.monotonic()
                last_err = e
                if "UNEXPECTED_EOF" in str(e) and attempt >= 1:
                    break   # handshake dropped twice: the site is refusing us; don't keep knocking
            if attempt < self.retries:
                backoff = min(120.0, 5.0 * (2 ** attempt))
                log.warning("%s %s failed (%s); retry %d in %.0fs", method, url, last_err, attempt + 1, backoff)
                self._sleep(backoff)
        raise FetchError(f"{method} {url} failed: {last_err}")
