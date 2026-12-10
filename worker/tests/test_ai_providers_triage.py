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
