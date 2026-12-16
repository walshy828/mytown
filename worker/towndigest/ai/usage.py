"""Token accounting for every stored AI output (table ai_usage, migration 0043).

API calls pass the provider's own counts. Agent hand-offs (Claude Code subagents) never report usage to the worker, so
their rows are estimates: the task file's characters in, the stored JSON's characters out, at CHARS_PER_TOKEN.
"""
from __future__ import annotations

import json
import logging

log = logging.getLogger(__name__)

CHARS_PER_TOKEN = 4


def tokens(chars: int | None) -> int | None:
    return None if chars is None else max(1, round(chars / CHARS_PER_TOKEN))


def record(conn, town_slug: str, pass_: str, ref: str | None, *, source: str, model: str | None,
           usage: dict | None = None, in_chars: int | None = None, out: object = None) -> None:
    """Log one output. `usage` (provider counts) wins; otherwise estimate from in_chars and the output's JSON size.
    Never fails the caller: accounting is best effort."""
    try:
        u = usage or {}
        inp, outp = u.get("input_tokens"), u.get("output_tokens")
        est = inp is None and outp is None
        if est:
            inp = tokens(in_chars)
            if out is not None:
                outp = tokens(len(out if isinstance(out, str) else json.dumps(out, ensure_ascii=False, default=str)))
        with conn.transaction():
            conn.execute(
                """INSERT INTO ai_usage (town_slug, pass, ref, source, model, input_tokens, output_tokens, estimated)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s)""",
                (town_slug, pass_, ref, source, model, inp, outp, est))
    except Exception as e:  # noqa: BLE001  e.g. migration 0043 not applied yet
        log.debug("ai_usage not recorded: %s", e)
