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
