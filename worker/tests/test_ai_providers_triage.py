from towndigest.ai import providers


def test_triage_uses_lite_model(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "x")
    monkeypatch.setenv("AI_MODEL", "gemini-pro-latest")
    monkeypatch.delenv("AI_TRIAGE_MODEL", raising=False)
    assert providers.get_provider("triage").model == "gemini-flash-lite-latest"
    assert providers.get_provider("meeting").model == "gemini-pro-latest"
    monkeypatch.setenv("AI_TRIAGE_MODEL", "gemini-3.5-flash-lite")
    assert providers.get_provider("triage").model == "gemini-3.5-flash-lite"


def _compat_env(monkeypatch):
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

    def generate(self, system, prompt, schema, *, max_output_tokens=16000):
        self.calls += 1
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
        assert providers._retry(lambda: 7, who="acct (x: m)", size=5000) == 7
    finally:
        events.set_sink(None)
    assert seen == [("call", "acct (x: m)"), ("call_end", "acct (x: m)")]
