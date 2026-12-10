"""Pluggable AI providers. Each turns (system, prompt, pydantic schema) into a validated object.

AI_PROVIDER=gemini (default) | claude | openai | none
AI_MODEL / AI_DIGEST_MODEL override the default model for meeting summaries / the weekly digest.
AI_TRIAGE_MODEL overrides the lite model (default gemini-flash-lite-latest) used for bulk classification (get_provider("triage")).
Keys: GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY.
"""
from __future__ import annotations

import json
import logging
import os
import time
from dataclasses import dataclass, field
from typing import Protocol, TypeVar

from pydantic import BaseModel, ValidationError

from .schemas import strict_schema

log = logging.getLogger(__name__)
T = TypeVar("T", bound=BaseModel)

DEFAULT_MODELS = {
    # Gemini's "-latest" aliases track the current Flash/Pro release; override with AI_MODEL.
    "gemini": "gemini-flash-latest",
    "claude": "claude-opus-5-5",
    "openai": "gpt-5",
}
# Cheap/fast tier for bulk classification (purpose="triage"); override with AI_TRIAGE_MODEL.
LITE_MODELS = {
    "gemini": "gemini-flash-lite-latest",
    "claude": "claude-haiku-5-5",
    "openai": "gpt-5-mini",
}


class AIError(RuntimeError):
    pass


class AIRateLimited(AIError):
    pass


@dataclass
class Result:
    data: BaseModel
    provider: str
    model: str
    usage: dict = field(default_factory=dict)


class Provider(Protocol):
    name: str
    model: str

    def generate(self, system: str, prompt: str, schema: type[T], *, max_output_tokens: int = 16000) -> Result: ...


def _validate(text: str, schema: type[T]) -> T:
    try:
        return schema.model_validate(json.loads(text))
    except (json.JSONDecodeError, ValidationError) as e:
        raise AIError(f"model output did not match {schema.__name__}: {e}") from e


def _retry(fn, *, attempts: int = 3, rate_limit_exc: tuple = ()):
    for i in range(attempts):
        try:
            return fn()
        except rate_limit_exc as e:
            if i == attempts - 1:
                raise AIRateLimited(str(e)) from e
            time.sleep(30 * (i + 1))
        except AIError:
            if i == attempts - 1:
                raise
            log.warning("invalid model output; retrying (%d/%d)", i + 1, attempts)


class GeminiProvider:
    name = "gemini"

    def __init__(self, model: str | None = None, api_key: str | None = None):
        from google import genai
        from google.genai import types

        self.model = model or DEFAULT_MODELS["gemini"]
        # google-genai 3.x defaults to the stable "v1" API, which doesn't serve the "-latest" aliases; v1beta does.
        self.client = genai.Client(api_key=api_key or os.environ["GEMINI_API_KEY"],
                                   http_options=types.HttpOptions(api_version="v1beta"))

    def generate(self, system, prompt, schema, *, max_output_tokens=16000):
        from google.genai import errors, types

        def call():
            try:
                r = self.client.models.generate_content(
                    model=self.model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system,
                        response_mime_type="application/json",
                        response_json_schema=strict_schema(schema),
                        max_output_tokens=max_output_tokens,
                    ),
                )
            except errors.APIError as e:
                if getattr(e, "code", None) == 429:
                    raise _GeminiRateLimit(str(e)) from e
                raise AIError(f"Gemini API error: {e}") from e
            if not r.text:
                raise AIError(f"Gemini returned no text (finish reason: {_finish_reason(r)})")
            u = r.usage_metadata
            usage = {"input_tokens": getattr(u, "prompt_token_count", None),
                     "output_tokens": getattr(u, "candidates_token_count", None)} if u else {}
            return Result(_validate(r.text, schema), self.name, self.model, usage)

        return _retry(call, rate_limit_exc=(_GeminiRateLimit,))


class _GeminiRateLimit(Exception):
    pass


def _finish_reason(r) -> str:
    try:
        return str(r.candidates[0].finish_reason)
    except Exception:  # noqa: BLE001
        return "unknown"


class ClaudeProvider:
    """Anthropic Messages API with structured output (output_config.format), streamed for long inputs."""
    name = "claude"

    def __init__(self, model: str | None = None):
        import anthropic

        self.model = model or DEFAULT_MODELS["claude"]
        self.client = anthropic.Anthropic()   # ANTHROPIC_API_KEY or an `ant auth login` profile

    def generate(self, system, prompt, schema, *, max_output_tokens=16000):
        import anthropic

        def call():
            try:
                with self.client.beta.messages.stream(
                    model=self.model,
                    max_tokens=max(max_output_tokens, 32000),
                    # Stable instructions first and cached; the meeting text follows.
                    system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
                    messages=[{"role": "user", "content": prompt}],
                    output_config={"effort": "medium",
                                   "format": {"type": "json_schema", "schema": strict_schema(schema)}},
                    # If a safety classifier declines, re-run on a fallback model chosen by the API.
                    betas=["server-side-fallback-2026-07-01"],
                    fallbacks="default",
                ) as stream:
                    msg = stream.get_final_message()
            except anthropic.RateLimitError as e:
                raise _ClaudeRateLimit(str(e)) from e
            except anthropic.APIStatusError as e:
                raise AIError(f"Claude API error {e.status_code}: {e.message}") from e
            except anthropic.APIConnectionError as e:
                raise AIError(f"Claude connection error: {e}") from e
            if msg.stop_reason == "refusal":
                cat = getattr(msg.stop_details, "category", None) if msg.stop_details else None
                raise AIError(f"Claude declined the request (category: {cat})")
            if msg.stop_reason == "max_tokens":
                raise AIError("Claude hit max_tokens before finishing the JSON")
            text = next((b.text for b in msg.content if b.type == "text"), "")
            usage = {"input_tokens": msg.usage.input_tokens, "output_tokens": msg.usage.output_tokens,
                     "cache_read_input_tokens": getattr(msg.usage, "cache_read_input_tokens", None)}
            return Result(_validate(text, schema), self.name, msg.model, usage)

        return _retry(call, rate_limit_exc=(_ClaudeRateLimit,))


class _ClaudeRateLimit(Exception):
    pass


class OpenAIProvider:
    name = "openai"

    def __init__(self, model: str | None = None):
        import openai

        self.model = model or DEFAULT_MODELS["openai"]
        self.client = openai.OpenAI()

    def generate(self, system, prompt, schema, *, max_output_tokens=16000):
        import openai

        def call():
            try:
                r = self.client.responses.create(
                    model=self.model,
                    instructions=system,
                    input=prompt,
                    max_output_tokens=max(max_output_tokens, 32000),
                    text={"format": {"type": "json_schema", "name": schema.__name__,
                                     "schema": strict_schema(schema), "strict": True}},
                )
            except openai.RateLimitError as e:
                raise _OpenAIRateLimit(str(e)) from e
            except openai.APIStatusError as e:
                raise AIError(f"OpenAI API error {e.status_code}: {e.message}") from e
            except openai.APIConnectionError as e:
                raise AIError(f"OpenAI connection error: {e}") from e
            usage = {"input_tokens": getattr(r.usage, "input_tokens", None),
                     "output_tokens": getattr(r.usage, "output_tokens", None)} if r.usage else {}
            return Result(_validate(r.output_text, schema), self.name, self.model, usage)

        return _retry(call, rate_limit_exc=(_OpenAIRateLimit,))


class _OpenAIRateLimit(Exception):
    pass


_KEYS = {"gemini": "GEMINI_API_KEY", "claude": "ANTHROPIC_API_KEY", "openai": "OPENAI_API_KEY"}
_CLASSES = {"gemini": GeminiProvider, "claude": ClaudeProvider, "openai": OpenAIProvider}


def configured_provider_name() -> str | None:
    name = (os.environ.get("AI_PROVIDER") or "gemini").strip().lower()
    if name in ("", "none", "off"):
        return None
    if name not in _CLASSES:
        raise AIError(f"unknown AI_PROVIDER {name!r}; use gemini, claude, openai or none")
    return name


def get_provider(purpose: str = "meeting") -> Provider | None:
    """Return the configured provider, or None when it isn't configured (no key) — then only
    Claude Desktop summaries are used."""
    name = configured_provider_name()
    if name is None:
        return None
    if name != "claude" and not os.environ.get(_KEYS[name]):
        return None
    if purpose == "triage":   # bulk sorting: lite model; AI_MODEL (summaries) deliberately doesn't apply
        model = os.environ.get("AI_TRIAGE_MODEL") or LITE_MODELS[name]
    else:
        model = (os.environ.get("AI_DIGEST_MODEL") if purpose == "digest" else None) or os.environ.get("AI_MODEL") or None
    return _CLASSES[name](model=model)
