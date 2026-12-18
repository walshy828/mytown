"""Pluggable AI providers. Each turns (system, prompt, pydantic schema) into a validated object.

AI_PROVIDER=gemini (default) | claude | openai | openai_compat | none
AI_MODEL / AI_DIGEST_MODEL override the default model for meeting summaries / the weekly digest.
AI_TRIAGE_MODEL overrides the lite model (default gemini-flash-lite-latest) used for bulk classification (get_provider("triage")).
Keys: GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY.
openai_compat = any OpenAI-compatible Chat Completions endpoint (DeepSeek, gateways, local servers):
OPENAI_COMPAT_BASE_URL, OPENAI_COMPAT_API_KEY (falls back to OPENAI_API_KEY) and AI_MODEL (required, no default).
AI_TRIAGE_MODEL defaults to AI_MODEL there. AI_MAX_OUTPUT_TOKENS, when set, replaces every pass's own output-token cap
(thinking tokens count against it). A truncated answer is retried once with twice the room, then given up on; it is not
passed to the next account, because the same request would be cut short there too. Short mechanical passes (headlines)
call with thinking="off" so a reasoning model doesn't spend the cap thinking.

Several accounts, tried in order (failover): AI_PROFILES=default,deepseek,gemini_b
  "default" = the single-provider setup above; any other name NAME is read from
  AI_PROFILE_<NAME>_PROVIDER (gemini|claude|openai|openai_compat; defaults to NAME), _API_KEY, _MODEL,
  _TRIAGE_MODEL, _DIGEST_MODEL, _BASE_URL (openai_compat). When an account is rate limited or out of quota it
  cools down (AI_COOLDOWN_MINUTES, default 15, doubling while it keeps failing, 6h max) and the next account
  takes the call; a rejected key disables the account until the worker restarts. Every call starts again from the
  top of the list. If all accounts are cooling down the call raises AIRateLimited, which stops the run as before.
Per-job order: AI_PROFILES_TRIAGE (short, mechanical jobs such as headlines; lite models) and AI_PROFILES_DIGEST override
AI_PROFILES for that purpose; unset = the AI_PROFILES order.
"""
from __future__ import annotations

import json
import logging
import os
import re
import threading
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


class AIAuthError(AIError):
    """The key was rejected (401/403): retrying won't help."""


class AITruncated(AIError):
    """The model ran out of output tokens (thinking counts) before the JSON was done. The same request fails the same
    way on every account, so it is retried once with twice the room and then given up on, not passed down the list."""

    def __init__(self, message: str, cap: int = 0):
        super().__init__(message)
        self.cap = cap


def _output_cap(requested: int, scale: int = 1) -> int:
    """Output tokens for one call. AI_MAX_OUTPUT_TOKENS, when set, replaces the pass's own number (up or down);
    `scale` is 2 on the one retry after a truncated answer."""
    try:
        base = int(os.environ.get("AI_MAX_OUTPUT_TOKENS") or 0) or requested
    except ValueError:
        base = requested
    return max(base, 1) * scale


@dataclass
class Result:
    data: BaseModel
    provider: str
    model: str
    usage: dict = field(default_factory=dict)


class Provider(Protocol):
    name: str
    model: str

    def generate(self, system: str, prompt: str, schema: type[T], *, max_output_tokens: int = 16000,
                 thinking: str = "default") -> Result: ...
    # thinking="off" asks a reasoning model to answer straight away (short, mechanical passes: headlines, sorting).


def _validate(text: str, schema: type[T]) -> T:
    try:
        return schema.model_validate(json.loads(text))
    except (json.JSONDecodeError, ValidationError) as e:
        raise AIError(f"model output did not match {schema.__name__}: {e}") from e


def _who(p) -> str:
    """'gemini_a (gemini: gemini-2.5-flash)': the account label (set by FailoverProvider) and the model."""
    return f"{getattr(p, 'label', None) or p.name} ({p.name}: {p.model})"


def _timeout() -> float:
    """Seconds one model request may take before it is given up on (AI_TIMEOUT_SECONDS, default 180). The OpenAI
    SDK's own default is 10 minutes, retried twice, which looks like a hang from the admin page."""
    try:
        return max(float(os.environ.get("AI_TIMEOUT_SECONDS") or 180), 10.0)
    except ValueError:
        return 180.0


def _retry(fn, *, attempts: int = 3, rate_limit_exc: tuple = (), patient: bool = True, who: str = "", size: int = 0):
    """patient=False (another account can take over) raises on the first rate limit instead of sleeping.
    Each try is announced (kind "call") so the run page can say what it is waiting on, and ended ("call_end")."""
    from .events import emit
    scale = 1   # fn(scale): 2 after a truncated answer, so that one retry has twice the output room
    for i in range(attempts):
        emit("call", f"Asking {who}: {size // 1000}k characters in, try {i + 1} of {attempts}, gives up after "
                     f"{int(_timeout())}s", who=who, size=size, attempt=i + 1, attempts=attempts, timeout=_timeout())
        try:
            return fn(scale)
        except AITruncated as e:
            if scale > 1 or i == attempts - 1:
                raise
            scale = 2
            emit("retry", f"{who or 'Model'} ran out of output tokens (cap {e.cap}); retrying once with twice the room")
        except rate_limit_exc as e:
            if not patient or i == attempts - 1:
                raise AIRateLimited(str(e)) from e
            from .events import emit
            emit("wait", f"Rate limited; waiting {30 * (i + 1)}s, then retry {i + 2} of {attempts}", seconds=30 * (i + 1))
            time.sleep(30 * (i + 1))
        except AIAuthError:
            raise
        except AIError as e:
            if i == attempts - 1:
                raise
            log.warning("model call failed (%s); retrying (%d/%d)", str(e)[:120], i + 1, attempts)
            emit("retry", f"{who or 'Model'} failed ({str(e)[:100]}); retrying ({i + 2} of {attempts})")
        finally:
            emit("call_end", "", who=who)


class GeminiProvider:
    name = "gemini"

    def __init__(self, model: str | None = None, api_key: str | None = None):
        from google import genai
        from google.genai import types

        self.patient = True
        self.model = model or DEFAULT_MODELS["gemini"]
        # google-genai 3.x defaults to the stable "v1" API, which doesn't serve the "-latest" aliases; v1beta does.
        self.client = genai.Client(api_key=api_key or os.environ["GEMINI_API_KEY"],
                                   http_options=types.HttpOptions(api_version="v1beta"))

    _think_step = 0   # how far down the thinking-off ladder this model has been pushed (see _thinking_config)

    def _thinking_config(self, thinking: str):
        """thinking="off": thinking_level MINIMAL (Gemini 3), else thinking_budget 0 (2.5), else nothing, stepping
        down when the model answers 400 to the setting. Thinking tokens count against max_output_tokens, so a
        reasoning model given a small cap can spend it all thinking and return half a JSON string."""
        from google.genai import types
        if thinking != "off" or self._think_step >= 2:
            return None
        if self._think_step == 0:
            return types.ThinkingConfig(thinking_level=types.ThinkingLevel.MINIMAL)
        return types.ThinkingConfig(thinking_budget=0)

    def generate(self, system, prompt, schema, *, max_output_tokens=16000, thinking="default"):
        from google.genai import errors, types

        def call(scale=1):
            cap = _output_cap(max_output_tokens, scale)
            while True:
                tc = self._thinking_config(thinking)
                try:
                    r = self.client.models.generate_content(
                        model=self.model,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            system_instruction=system,
                            response_mime_type="application/json",
                            response_json_schema=strict_schema(schema),
                            max_output_tokens=cap,
                            thinking_config=tc,
                        ),
                    )
                except errors.APIError as e:
                    code = getattr(e, "code", None)
                    if code == 400 and tc is not None:   # this model doesn't take that thinking setting
                        self._think_step += 1
                        continue
                    if code == 429:
                        raise _GeminiRateLimit(str(e)) from e
                    if code in (401, 403):
                        raise AIAuthError(f"Gemini key rejected: {e}") from e
                    raise AIError(f"Gemini API error: {e}") from e
                break
            if "MAX_TOKENS" in _finish_reason(r):   # cut off: any text left is half a JSON string
                raise AITruncated(f"Gemini hit its output limit ({cap} tokens, thinking included) before finishing "
                                  "the JSON", cap)
            if not r.text:
                raise AIError(f"Gemini returned no text (finish reason: {_finish_reason(r)})")
            u = r.usage_metadata
            usage = {"input_tokens": getattr(u, "prompt_token_count", None),
                     "output_tokens": getattr(u, "candidates_token_count", None)} if u else {}
            return Result(_validate(r.text, schema), self.name, self.model, usage)

        return _retry(call, rate_limit_exc=(_GeminiRateLimit,), patient=self.patient, who=_who(self), size=len(system) + len(prompt))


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

    def __init__(self, model: str | None = None, api_key: str | None = None):
        import anthropic

        self.patient = True
        self.model = model or DEFAULT_MODELS["claude"]
        # An explicit key (a profile), else ANTHROPIC_API_KEY or an `ant auth login` profile.
        self.client = anthropic.Anthropic(api_key=api_key) if api_key else anthropic.Anthropic()

    def generate(self, system, prompt, schema, *, max_output_tokens=16000, thinking="default"):
        import anthropic

        def call(scale=1):
            try:
                with self.client.beta.messages.stream(
                    model=self.model,
                    max_tokens=max(_output_cap(max_output_tokens, scale), 32000),
                    # Stable instructions first and cached; the meeting text follows.
                    system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
                    messages=[{"role": "user", "content": prompt}],
                    output_config={"effort": "low" if thinking == "off" else "medium",
                                   "format": {"type": "json_schema", "schema": strict_schema(schema)}},
                    # If a safety classifier declines, re-run on a fallback model chosen by the API.
                    betas=["server-side-fallback-2026-07-01"],
                    fallbacks="default",
                ) as stream:
                    msg = stream.get_final_message()
            except anthropic.RateLimitError as e:
                raise _ClaudeRateLimit(str(e)) from e
            except anthropic.APIStatusError as e:
                if e.status_code in (401, 403):
                    raise AIAuthError(f"Claude key rejected: {e.message}") from e
                raise AIError(f"Claude API error {e.status_code}: {e.message}") from e
            except anthropic.APIConnectionError as e:
                raise AIError(f"Claude connection error: {e}") from e
            if msg.stop_reason == "refusal":
                cat = getattr(msg.stop_details, "category", None) if msg.stop_details else None
                raise AIError(f"Claude declined the request (category: {cat})")
            if msg.stop_reason == "max_tokens":
                raise AITruncated("Claude hit max_tokens before finishing the JSON", msg.usage.output_tokens)
            text = next((b.text for b in msg.content if b.type == "text"), "")
            usage = {"input_tokens": msg.usage.input_tokens, "output_tokens": msg.usage.output_tokens,
                     "cache_read_input_tokens": getattr(msg.usage, "cache_read_input_tokens", None)}
            return Result(_validate(text, schema), self.name, msg.model, usage)

        return _retry(call, rate_limit_exc=(_ClaudeRateLimit,), patient=self.patient, who=_who(self), size=len(system) + len(prompt))


class _ClaudeRateLimit(Exception):
    pass


class OpenAIProvider:
    name = "openai"

    def __init__(self, model: str | None = None, api_key: str | None = None):
        import openai

        self.patient = True
        self.model = model or DEFAULT_MODELS["openai"]
        self.client = openai.OpenAI(api_key=api_key, timeout=_timeout(), max_retries=0) if api_key else openai.OpenAI(timeout=_timeout(), max_retries=0)

    def generate(self, system, prompt, schema, *, max_output_tokens=16000, thinking="default"):
        import openai

        def call(scale=1):
            extra = {"reasoning": {"effort": "minimal"}} if thinking == "off" and self.model.startswith("gpt-5") else {}
            try:
                r = self.client.responses.create(
                    model=self.model,
                    instructions=system,
                    input=prompt,
                    max_output_tokens=max(_output_cap(max_output_tokens, scale), 32000),
                    text={"format": {"type": "json_schema", "name": schema.__name__,
                                     "schema": strict_schema(schema), "strict": True}},
                    **extra,
                )
            except openai.RateLimitError as e:
                raise _OpenAIRateLimit(str(e)) from e
            except openai.APIStatusError as e:
                if e.status_code in (401, 403):
                    raise AIAuthError(f"OpenAI key rejected: {e.message}") from e
                raise AIError(f"OpenAI API error {e.status_code}: {e.message}") from e
            except openai.APIConnectionError as e:
                raise AIError(f"OpenAI connection error: {e}") from e
            usage = {"input_tokens": getattr(r.usage, "input_tokens", None),
                     "output_tokens": getattr(r.usage, "output_tokens", None)} if r.usage else {}
            return Result(_validate(r.output_text, schema), self.name, self.model, usage)

        return _retry(call, rate_limit_exc=(_OpenAIRateLimit,), patient=self.patient, who=_who(self), size=len(system) + len(prompt))


class _OpenAIRateLimit(Exception):
    pass


class OpenAICompatProvider:
    """Chat Completions against any OpenAI-compatible base URL. Tries strict json_schema output first and
    falls back to json_object (schema spelled out in the prompt) when the endpoint rejects it."""
    name = "openai_compat"

    def __init__(self, model: str | None = None, api_key: str | None = None, base_url: str | None = None):
        import openai

        self.patient = True
        self.model = model or os.environ.get("AI_MODEL") or ""
        if not self.model:
            raise AIError("openai_compat needs a model id: set AI_MODEL")
        self.client = openai.OpenAI(
            base_url=(base_url or os.environ["OPENAI_COMPAT_BASE_URL"]).rstrip("/"),
            api_key=api_key or os.environ.get("OPENAI_COMPAT_API_KEY") or os.environ["OPENAI_API_KEY"],
            timeout=_timeout(), max_retries=0,
        )
        self._json_schema_ok = True
        self._reasoning_ok = True   # endpoint accepts reasoning_effort (dropped for good the first time it says no)

    def generate(self, system, prompt, schema, *, max_output_tokens=16000, thinking="default"):
        import openai

        sch = strict_schema(schema)
        cap = _output_cap(max_output_tokens)

        def create(strict: bool):
            if strict:
                fmt = {"type": "json_schema", "json_schema": {"name": schema.__name__, "schema": sch, "strict": True}}
                sys_msg = system
            else:
                fmt = {"type": "json_object"}
                sys_msg = (f"{system}\n\nReply with a single JSON object (no prose, no code fences) that matches "
                           f"this JSON Schema exactly:\n{json.dumps(sch)}")
            extra = {"reasoning_effort": "low"} if thinking == "off" and self._reasoning_ok else {}
            return self.client.chat.completions.create(
                model=self.model, max_tokens=cap, response_format=fmt,
                messages=[{"role": "system", "content": sys_msg}, {"role": "user", "content": prompt}],
                **extra,
            )

        def create_any():
            """json_schema first, json_object when the endpoint rejects it; reasoning_effort is dropped first
            when asked for (a 400 could be either setting, so try without the reasoning hint before blaming the schema)."""
            try:
                return create(self._json_schema_ok)
            except openai.BadRequestError:
                if thinking == "off" and self._reasoning_ok:
                    log.info("%s rejected reasoning_effort; not sending it again", self.model)
                    self._reasoning_ok = False
                    try:
                        return create(self._json_schema_ok)
                    except openai.BadRequestError:
                        pass
                if not self._json_schema_ok:
                    raise
                log.info("%s rejected json_schema output; using json_object", self.model)
                self._json_schema_ok = False
                return create(False)

        def call(scale=1):
            nonlocal cap
            cap = _output_cap(max_output_tokens, scale)
            try:
                r = create_any()
            except openai.RateLimitError as e:
                raise _OpenAICompatRateLimit(str(e)) from e
            except openai.APIStatusError as e:
                if e.status_code in (401, 403):
                    raise AIAuthError(f"OpenAI-compatible key rejected: {e.message}") from e
                raise AIError(f"OpenAI-compatible API error {e.status_code}: {e.message}") from e
            except openai.APIConnectionError as e:
                raise AIError(f"OpenAI-compatible connection error: {e}") from e
            if not r.choices:
                raise AIError("OpenAI-compatible endpoint returned no choices")
            ch = r.choices[0]
            if ch.finish_reason == "length":
                raise AITruncated(f"model hit its output limit ({cap} tokens, reasoning included) before finishing "
                                  "the JSON", cap)
            text = _strip_fences(ch.message.content or "")
            if not text:
                raise AIError(f"model returned no text (finish reason: {ch.finish_reason})")
            u = r.usage
            usage = {"input_tokens": getattr(u, "prompt_tokens", None),
                     "output_tokens": getattr(u, "completion_tokens", None)} if u else {}
            return Result(_validate(text, schema), self.name, self.model, usage)

        return _retry(call, rate_limit_exc=(_OpenAICompatRateLimit,), patient=self.patient, who=_who(self), size=len(system) + len(prompt))


class _OpenAICompatRateLimit(Exception):
    pass


def _strip_fences(text: str) -> str:
    t = text.strip()
    if t.startswith("```"):
        t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t, flags=re.DOTALL).strip()
    return t


_KEYS = {"gemini": "GEMINI_API_KEY", "claude": "ANTHROPIC_API_KEY", "openai": "OPENAI_API_KEY"}
_CLASSES = {"gemini": GeminiProvider, "claude": ClaudeProvider, "openai": OpenAIProvider,
            "openai_compat": OpenAICompatProvider}


def configured_provider_name() -> str | None:
    name = (os.environ.get("AI_PROVIDER") or "gemini").strip().lower()
    if name in ("", "none", "off"):
        return None
    if name not in _CLASSES:
        raise AIError(f"unknown AI_PROVIDER {name!r}; use gemini, claude, openai, openai_compat or none")
    return name


def _single_provider(purpose: str) -> Provider | None:
    """The one-provider setup: AI_PROVIDER plus its key and AI_MODEL / AI_TRIAGE_MODEL / AI_DIGEST_MODEL."""
    name = configured_provider_name()
    if name is None:
        return None
    if name == "openai_compat":
        if not (os.environ.get("OPENAI_COMPAT_BASE_URL") and os.environ.get("AI_MODEL")
                and (os.environ.get("OPENAI_COMPAT_API_KEY") or os.environ.get("OPENAI_API_KEY"))):
            return None
    elif name != "claude" and not os.environ.get(_KEYS[name]):
        return None
    if purpose == "triage":   # bulk sorting: lite model; AI_MODEL (summaries) deliberately doesn't apply
        model = os.environ.get("AI_TRIAGE_MODEL") or LITE_MODELS.get(name) or os.environ.get("AI_MODEL")
    else:
        model = (os.environ.get("AI_DIGEST_MODEL") if purpose == "digest" else None) or os.environ.get("AI_MODEL") or None
    return _CLASSES[name](model=model)


def _profile_names(purpose: str = "meeting") -> list[str]:
    """The account order for a purpose: AI_PROFILES_TRIAGE / AI_PROFILES_DIGEST when set, else AI_PROFILES."""
    raw = ""
    if purpose in ("triage", "digest"):
        raw = (os.environ.get(f"AI_PROFILES_{purpose.upper()}") or "").strip()
    raw = raw or os.environ.get("AI_PROFILES") or ""
    seen: list[str] = []
    for n in raw.replace(";", ",").split(","):
        n = n.strip().lower()
        if n and n not in seen:
            seen.append(n)
    return seen


def _profile_var(name: str, field: str) -> str:
    key = "".join(c if c.isalnum() else "_" for c in name.upper())
    return (os.environ.get(f"AI_PROFILE_{key}_{field}") or "").strip()


def _profile_provider(name: str, purpose: str) -> Provider | None:
    """One named account from AI_PROFILE_<NAME>_*; None (with a warning) when it is incomplete."""
    kind = (_profile_var(name, "PROVIDER") or name).lower()
    if kind not in _CLASSES:
        log.warning("AI profile %r: unknown provider %r; skipped", name, kind)
        return None
    key, base = _profile_var(name, "API_KEY"), _profile_var(name, "BASE_URL")
    model = _profile_var(name, "MODEL")
    if not key:
        log.warning("AI profile %r: no AI_PROFILE_%s_API_KEY; skipped", name, name.upper())
        return None
    if kind == "openai_compat" and not (base and model):
        log.warning("AI profile %r: openai_compat needs _BASE_URL and _MODEL; skipped", name)
        return None
    if purpose == "triage":
        model = _profile_var(name, "TRIAGE_MODEL") or LITE_MODELS.get(kind) or model
    elif purpose == "digest":
        model = _profile_var(name, "DIGEST_MODEL") or model
    kw = {"model": model or None, "api_key": key}
    if kind == "openai_compat":
        kw["base_url"] = base
    return _CLASSES[kind](**kw)


# Cooldowns outlive any one FailoverProvider (get_provider builds a new one per step), so they live here.
_STATE: dict[str, dict] = {}
_LOCK = threading.Lock()


def _cooldown_base() -> float:
    try:
        return max(float(os.environ.get("AI_COOLDOWN_MINUTES") or 15), 0.0) * 60
    except ValueError:
        return 15 * 60


class FailoverProvider:
    """Tries each account in order. A rate-limited one cools down; a rejected key is dropped until restart."""
    name = "failover"

    def __init__(self, members: list[tuple[str, Provider]]):
        if not members:
            raise AIError("FailoverProvider needs at least one account")
        self.members = members

    @property
    def model(self) -> str:
        return self.members[0][1].model

    def labels(self) -> list[str]:
        return [f"{label} ({p.name}: {p.model})" for label, p in self.members]

    def _usable(self) -> list[tuple[str, Provider]]:
        now = time.monotonic()
        with _LOCK:
            return [(l, p) for l, p in self.members
                    if not _STATE.get(l, {}).get("dead") and _STATE.get(l, {}).get("until", 0.0) <= now]

    def generate(self, system, prompt, schema, *, max_output_tokens=16000, thinking="default"):
        usable = self._usable()
        if not usable:
            raise AIRateLimited("every AI account is cooling down or disabled: " + ", ".join(l for l, _ in self.members))
        problems: list[str] = []
        only_limits = True
        for i, (label, p) in enumerate(usable):
            p.label = label
            p.patient = i == len(usable) - 1   # wait out a rate limit only when no other account is left
            try:
                res = p.generate(system, prompt, schema, max_output_tokens=max_output_tokens, thinking=thinking)
            except AITruncated as e:
                # Already retried with twice the room. Another account would be cut short the same way, so stop here
                # instead of burning three tries on each of them.
                from .events import emit
                emit("retry", f"Account {label} ran out of output tokens even with extra room; not trying the other accounts")
                raise AITruncated(f"{label}: {e}", e.cap) from e
            except AIRateLimited as e:
                with _LOCK:
                    st = _STATE.setdefault(label, {})
                    st["fails"] = st.get("fails", 0) + 1
                    wait = min(_cooldown_base() * 2 ** (st["fails"] - 1), 6 * 3600)
                    st["until"] = time.monotonic() + wait
                log.warning("AI account %s is rate limited or out of quota; cooling down %d min", label, wait // 60)
                from .events import emit
                emit("quota", f"Account {label} is rate limited or out of quota; cooling down {wait // 60} min")
                problems.append(f"{label}: rate limited ({str(e)[:120]})")
            except AIAuthError as e:
                with _LOCK:
                    _STATE.setdefault(label, {})["dead"] = True
                log.error("AI account %s disabled until restart: %s", label, e)
                from .events import emit
                emit("auth", f"Account {label} key was rejected; disabled until restart")
                problems.append(f"{label}: {e}")
                only_limits = False
            except AIError as e:
                log.warning("AI account %s failed (%s); trying the next", label, str(e)[:160])
                from .events import emit
                emit("retry", f"Account {label} failed ({str(e)[:100]}); trying the next account")
                problems.append(f"{label}: {str(e)[:160]}")
                only_limits = False
            else:
                with _LOCK:
                    _STATE.setdefault(label, {})["fails"] = 0
                if i > 0 or usable[0][0] != self.members[0][0]:
                    log.info("AI call served by %s", label)
                    from .events import emit
                    emit("switch", f"Served by account {label}")
                return res
        msg = "all AI accounts failed: " + "; ".join(problems)
        raise (AIRateLimited if only_limits else AIError)(msg)


def get_provider(purpose: str = "meeting") -> Provider | None:
    """Return the configured provider, or None when it isn't configured (no key) — then only
    Claude Desktop summaries are used. With AI_PROFILES set: the accounts in order, as a FailoverProvider
    (a single complete account is returned as itself)."""
    names = _profile_names(purpose)
    if not names:
        return _single_provider(purpose)
    members: list[tuple[str, Provider]] = []
    for n in names:
        p = _single_provider(purpose) if n == "default" else _profile_provider(n, purpose)
        if p is not None:
            members.append((n, p))
    if not members:
        return None
    return members[0][1] if len(members) == 1 else FailoverProvider(members)
