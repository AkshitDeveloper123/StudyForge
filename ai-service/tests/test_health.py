from fastapi.testclient import TestClient
from app.core.config import get_settings
from app.main import create_app


def test_health_endpoint_reports_non_secret_diagnostics(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "test-secret")
    get_settings.cache_clear()

    client = TestClient(create_app())
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "studyforge-ai-service"
    assert data["llm"]["providers"]["gemini"]["configured"] is False
    assert "GEMINI_API_KEY" in (data["llm"]["providers"]["gemini"]["setup_hint"] or "")


def test_internal_status_requires_valid_token(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "expected-token")
    get_settings.cache_clear()

    client = TestClient(create_app())
    unauthorized = client.get("/internal/status")
    assert unauthorized.status_code == 401

    wrong = client.get("/internal/status", headers={"X-Internal-Token": "wrong"})
    assert wrong.status_code == 401

    ok = client.get("/internal/status", headers={"X-Internal-Token": "expected-token"})
    assert ok.status_code == 200
    assert ok.json()["status"] == "ok"
