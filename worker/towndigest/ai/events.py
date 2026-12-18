"""A tiny hook so AI providers can tell the running enrichment what is happening (rate limits, retries, account
switches) without knowing about runs. The enrich run sets a sink for its duration (`Progress.attach`); with none set,
`emit` does nothing. Kinds: wait (sleeping before a retry), retry, quota (account out of quota / cooling down),
switch (another account served the call), auth (key rejected)."""
from __future__ import annotations

_sink = None


def set_sink(fn) -> None:
    global _sink
    _sink = fn


def emit(kind: str, message: str, **info) -> None:
    fn = _sink
    if fn is None:
        return
    try:
        fn(kind, message, **info)
    except Exception:  # noqa: BLE001  reporting must never break an AI call
        pass
