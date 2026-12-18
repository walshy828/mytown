from towndigest.ai import providers


def _no_profiles(monkeypatch):
    """The developer's .env may set AI_PROFILES; these tests build their own setup."""
    for k in list(__import__("os").environ):
        if k.startswith("AI_PROFILES"):
            monkeypatch.delenv(k)


def test_triage_uses_lite_model(monkeypatch):
    _no_profiles(monkeypatch)
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setenv("AI_MODEL", "gemini-pro-latest")
    monkeypatch.delenv("AI_TRIAGE_MODEL", raising=False)
    assert providers.get_provider("triage").model == "gemini-flash-lite-latest"
    assert providers.get_provider("meeting").model == "gemini-pro-latest"
    monkeypatch.setenv("AI_TRIAGE_MODEL", "gemini-3.5-flash-lite")
    assert providers.get_provider("triage").model == "gemini-3.5-flash-lite"


def _compat_env(monkeypatch):
    _no_profiles(monkeypatch)
    monkeypatch.setenv("AI_PROVIDER", "openai_compat")
    monkeypatch.setenv("OPENAI_COMPAT_BASE_URL", "https://api.sandbase.ai/v1/")
    monkeypatch.setenv("OPENAI_COMPAT_API_KEY", "x")
    monkeypatch.setenv("AI_MODEL", "deepseek/deepseek-v4.1-flash:free")
    monkeypatch.delenv("AI_TRIAGE_MODEL", raising=False)


def test_openai_compat_needs_url_key_and_model(monkeypatch):
    _compat_env(monkeypatch)
    p = providers.get_provider("meeting")
    assert p.name == "openai_compat" and p.model == "deepseek/deepseek-v4.1-flash:free"
    assert str(p.client.base_url).rstrip("/") == "https://api.sandbase.ai/v1"
    assert providers.get_provider("triage").model == "deepseek/deepseek-v4.1-flash:free"
    monkeypatch.delenv("AI_MODEL")
    assert providers.get_provider("meeting") is None
    monkeypatch.setenv("AI_MODEL", "m")
    monkeypatch.delenv("OPENAI_COMPAT_BASE_URL")
    assert providers.get_provider("meeting") is None


def test_openai_compat_falls_back_json_object(monkeypatch):
    import openai
    from pydantic import BaseModel

    class S(BaseModel):
        a: int

    _compat_env(monkeypatch)
    p = providers.get_provider("meeting")
    seen = []

    class Msg:  # minimal response shape
        content = '```json\n{"a": 1}\n```'

    class Ch:
        message, finish_reason = Msg(), "stop"

    class R:
        choices, usage = [Ch()], None

    def fake(**kw):
        seen.append(kw["response_format"]["type"])
        if kw["response_format"]["type"] == "json_schema":
            import httpx
            resp = httpx.Response(400, request=httpx.Request("POST", "http://x"))
            raise openai.BadRequestError("no", response=resp, body=None)
        return R()

    p.client.chat.completions.create = fake
    assert p.generate("sys", "hi", S).data.a == 1
    assert seen == ["json_schema", "json_object"]
    p.generate("sys", "hi", S)
    assert seen[-1] == "json_object" and len(seen) == 3


# ---- failover across several accounts -------------------------------------------------------

class _Fake:
    def __init__(self, name, outcomes):
        self.name, self.model, self.outcomes, self.calls, self.patient = name, name + "-m", list(outcomes), 0, True

    def generate(self, system, prompt, schema, *, max_output_tokens=16000, thinking="default"):
        self.calls += 1
        self.thinking = thinking
        o = self.outcomes.pop(0) if len(self.outcomes) > 1 else self.outcomes[0]
        if isinstance(o, Exception):
            raise o
        return providers.Result(o, self.name, self.model)


def _chain(*members):
    providers._STATE.clear()
    return providers.FailoverProvider([(p.name, p) for p in members])


def test_failover_moves_on_when_rate_limited_then_cools_down(monkeypatch):
    monkeypatch.setenv("AI_COOLDOWN_MINUTES", "15")
    a = _Fake("a", [providers.AIRateLimited("quota")])
    b = _Fake("b", ["ok"])
    f = _chain(a, b)
    assert f.generate("s", "p", None).data == "ok"
    assert a.patient is False and b.patient is True   # only the last account left waits out a rate limit
    assert f.generate("s", "p", None).data == "ok"
    assert a.calls == 1 and b.calls == 2       # a is cooling down, not asked again


def test_failover_all_limited_raises_rate_limited_and_auth_disables():
    a = _Fake("a", [providers.AIAuthError("bad key")])
    b = _Fake("b", [providers.AIRateLimited("quota")])
    f = _chain(a, b)
    try:
        f.generate("s", "p", None)
        raise AssertionError("should raise")
    except providers.AIError as e:
        assert not isinstance(e, providers.AIRateLimited)   # an auth failure is not just a rate limit
    try:
        f.generate("s", "p", None)
        raise AssertionError("should raise")
    except providers.AIRateLimited:
        pass
    assert a.calls == 1                         # the rejected key is not retried


def test_failover_other_errors_try_next_without_cooldown():
    a = _Fake("a", [providers.AIError("bad json"), "fine"])
    b = _Fake("b", ["from-b"])
    f = _chain(a, b)
    assert f.generate("s", "p", None).data == "from-b"
    assert f.generate("s", "p", None).data == "fine"    # a was never put on cooldown


def test_profiles_build_ordered_chain(monkeypatch):
    for k in list(__import__("os").environ):
        if k.startswith("AI_PROFILE"):
            monkeypatch.delenv(k)
    monkeypatch.setenv("AI_PROFILES", "gemini_a, deepseek, gemini_b, nokey")
    monkeypatch.setenv("AI_PROFILE_GEMINI_A_PROVIDER", "gemini")
    monkeypatch.setenv("AI_PROFILE_GEMINI_A_API_KEY", "k1")
    monkeypatch.setenv("AI_PROFILE_DEEPSEEK_PROVIDER", "openai_compat")
    monkeypatch.setenv("AI_PROFILE_DEEPSEEK_API_KEY", "k2")
    monkeypatch.setenv("AI_PROFILE_DEEPSEEK_BASE_URL", "https://api.sandbase.ai/v1")
    monkeypatch.setenv("AI_PROFILE_DEEPSEEK_MODEL", "deepseek/deepseek-v4.1-flash:free")
    monkeypatch.setenv("AI_PROFILE_GEMINI_B_PROVIDER", "gemini")
    monkeypatch.setenv("AI_PROFILE_GEMINI_B_API_KEY", "k3")
    monkeypatch.setenv("AI_PROFILE_GEMINI_B_MODEL", "gemini-pro-latest")
    monkeypatch.setenv("AI_PROFILE_NOKEY_PROVIDER", "claude")          # no key: skipped
    f = providers.get_provider("meeting")
    assert [l for l, _ in f.members] == ["gemini_a", "deepseek", "gemini_b"]
    assert [p.model for _, p in f.members] == ["gemini-flash-latest", "deepseek/deepseek-v4.1-flash:free", "gemini-pro-latest"]
    assert providers.get_provider("triage").members[0][1].model == "gemini-flash-lite-latest"
    monkeypatch.setenv("AI_PROFILES", "deepseek")
    assert providers.get_provider("meeting").name == "openai_compat"    # one account: no wrapper
    monkeypatch.setenv("AI_PROFILES", "nokey")
    assert providers.get_provider("meeting") is None


def test_retry_announces_each_call_and_ends_it():
    from towndigest.ai import events, providers

    seen = []
    events.set_sink(lambda kind, msg, **info: seen.append((kind, info.get("who"))))
    try:
        assert providers._retry(lambda scale=1: 7, who="acct (x: m)", size=5000) == 7
    finally:
        events.set_sink(None)
    assert seen == [("call", "acct (x: m)"), ("call_end", "acct (x: m)")]


# ---- truncated answers, thinking off, per-job account order -----------------------------------

def test_truncation_retries_once_with_double_room_then_gives_up():
    seen = []

    def fn(scale=1):
        seen.append(scale)
        raise providers.AITruncated("cut off", 300 * scale)

    try:
        providers._retry(fn, who="a")
        raise AssertionError("should raise")
    except providers.AITruncated:
        pass
    assert seen == [1, 2]            # not three identical tries


def test_truncation_succeeds_on_the_bigger_retry():
    def fn(scale=1):
        if scale == 1:
            raise providers.AITruncated("cut off", 300)
        return scale

    assert providers._retry(fn, who="a") == 2


def test_failover_does_not_pass_a_truncated_call_to_the_next_account():
    a = _Fake("a", [providers.AITruncated("cut off", 300)])
    b = _Fake("b", ["from-b"])
    f = _chain(a, b)
    try:
        f.generate("s", "p", None, thinking="off")
        raise AssertionError("should raise")
    except providers.AITruncated:
        pass
    assert b.calls == 0
    try:
        f.generate("s", "p", None, thinking="off")   # a truncated answer is not a cooldown either: a is asked again
        raise AssertionError("should raise")
    except providers.AITruncated:
        pass
    assert a.calls == 2 and b.calls == 0


def test_failover_passes_thinking_through():
    a = _Fake("a", ["ok"])
    _chain(a).generate("s", "p", None, thinking="off")
    assert a.thinking == "off"


def test_output_cap_env_overrides_the_pass_cap(monkeypatch):
    monkeypatch.delenv("AI_MAX_OUTPUT_TOKENS", raising=False)
    assert providers._output_cap(300) == 300 and providers._output_cap(300, 2) == 600
    monkeypatch.setenv("AI_MAX_OUTPUT_TOKENS", "4000")
    assert providers._output_cap(300) == 4000       # raises as well as lowers
    assert providers._output_cap(16000) == 4000
    monkeypatch.setenv("AI_MAX_OUTPUT_TOKENS", "junk")
    assert providers._output_cap(300) == 300


def test_compat_length_finish_is_truncation_and_reasoning_effort_is_sent_then_dropped(monkeypatch):
    import httpx
    import openai
    from pydantic import BaseModel

    class S(BaseModel):
        a: int

    _compat_env(monkeypatch)
    p = providers.get_provider("meeting")
    calls = []

    class Msg:
        content = '{"a": 1}'

    class Ch:
        message, finish_reason = Msg(), "stop"

    class R:
        choices, usage = [Ch()], None

    def fake(**kw):
        calls.append((kw["max_tokens"], "reasoning_effort" in kw))
        if "reasoning_effort" in kw:
            resp = httpx.Response(400, request=httpx.Request("POST", "http://x"))
            raise openai.BadRequestError("unknown parameter", response=resp, body=None)
        return R()

    p.client.chat.completions.create = fake
    assert p.generate("s", "p", S, max_output_tokens=300, thinking="off").data.a == 1
    assert calls == [(300, True), (300, False)]
    p.generate("s", "p", S, max_output_tokens=300, thinking="off")
    assert calls[-1] == (300, False) and len(calls) == 3      # not sent again

    Ch.finish_reason = "length"
    try:
        p.generate("s", "p", S, max_output_tokens=300)
        raise AssertionError("should raise")
    except providers.AITruncated:
        pass
    assert [c[0] for c in calls[-2:]] == [300, 600]           # the retry has twice the room


def test_per_job_account_order(monkeypatch):
    for k in list(__import__("os").environ):
        if k.startswith("AI_PROFILE"):
            monkeypatch.delenv(k)
    for n in ("A", "B", "C"):
        monkeypatch.setenv(f"AI_PROFILE_GEMINI_{n}_PROVIDER", "gemini")
        monkeypatch.setenv(f"AI_PROFILE_GEMINI_{n}_API_KEY", "k" + n)
    monkeypatch.setenv("AI_PROFILES", "gemini_a,gemini_b,gemini_c")
    monkeypatch.setenv("AI_PROFILES_TRIAGE", "gemini_c,gemini_a")
    assert [l for l, _ in providers.get_provider("meeting").members] == ["gemini_a", "gemini_b", "gemini_c"]
    assert [l for l, _ in providers.get_provider("triage").members] == ["gemini_c", "gemini_a"]
    assert [l for l, _ in providers.get_provider("digest").members] == ["gemini_a", "gemini_b", "gemini_c"]
    assert providers.get_provider("triage").members[0][1].model == "gemini-flash-lite-latest"   # lite tier


def test_gemini_thinking_off_steps_down_on_400(monkeypatch):
    from google.genai import errors
    from pydantic import BaseModel

    class S(BaseModel):
        a: int

    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.delenv("AI_PROFILES", raising=False)
    p = providers.get_provider("triage")
    sent = []

    class R:
        text, usage_metadata, candidates = '{"a": 1}', None, []

    def fake(**kw):
        tc = kw["config"].thinking_config
        sent.append(None if tc is None else ("level" if tc.thinking_level else "budget"))
        if tc is not None and tc.thinking_level:
            raise errors.ClientError(400, {"error": {"message": "thinking_level not supported"}}, None)
        return R()

    p.client.models.generate_content = fake
    assert p.generate("s", "p", S, thinking="off").data.a == 1
    assert sent == ["level", "budget"]
    p.generate("s", "p", S, thinking="off")
    assert sent[-1] == "budget" and len(sent) == 3
