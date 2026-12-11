import json
from pathlib import Path
import pymupdf
from fastapi.testclient import TestClient
from app.api.documents import get_embedding_provider, get_vector_store
from app.core.config import get_settings
from app.llm.base import LLMResponse
from app.llm.prompts import parse_structured_tutor_json
from app.main import create_app


class _FakeProvider:
    provider_name = "gemini"
    model_name = "gemini-2.0-flash"
    is_local = False

    def __init__(self, capture: list) -> None:
        self.capture = capture

    async def generate(self, messages, temperature=0.3, max_tokens=2048, response_format="text"):
        self.capture.append({"messages": messages, "temperature": temperature})
        system_text = messages[0].content
        is_socratic = "SOCRATIC TEACHING MODE" in system_text
        answer = (
            "Good start! Look at [S1] — what molecule accepts electrons at the end of the chain?"
            if is_socratic
            else "ATP synthase uses the proton gradient described in [S1] to phosphorylate ADP."
        )
        return LLMResponse(
            content=f'{{"answer_markdown": "{answer}", "grounding": {{"in_document": "Cited [S1]", "general_background": "None", "limitations": "None"}}}}',
            provider=self.provider_name,
            model=self.model_name,
            is_local=False,
        )


def test_parse_structured_tutor_json_normalizes_literal_newlines():
    raw = json.dumps(
        {
            "answer_markdown": (
                r"First paragraph.\n\nSecond paragraph with \nabla f and \nu."
            ),
            "grounding": {"in_document": "Cited [S1]"},
        }
    )
    answer, grounding = parse_structured_tutor_json(raw)
    assert r"First paragraph.\n\nSecond" not in answer
    assert "First paragraph.\n\nSecond paragraph" in answer
    # LaTeX commands that begin with \n must survive untouched.
    assert r"\nabla f" in answer
    assert r"\nu" in answer
    assert grounding["in_document"] == "Cited [S1]"

    fallback, _ = parse_structured_tutor_json(r"Plain text\n\nwith a break.")
    assert fallback == "Plain text\n\nwith a break."


def test_tutor_missing_api_key_and_privacy_consent_guard(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(tmp_path / "chroma"))
    monkeypatch.setenv("EMBEDDING_BACKEND", "hashing_test")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "tok")

    get_settings.cache_clear()
    get_embedding_provider.cache_clear()
    get_vector_store.cache_clear()

    client = TestClient(create_app())
    headers = {"X-Internal-Token": "tok"}

    res = client.post(
        "/internal/tutor/chat",
        headers=headers,
        json={
            "user_id": "u1",
            "question": "Explain ATP synthase",
            "document_ids": [],
            "preferred_provider": "gemini",
            "allow_hosted_ai": True,
        },
    )
    assert res.status_code == 503
    assert res.json()["detail"]["code"] == "LLM_NOT_CONFIGURED"
    assert "GEMINI_API_KEY" in res.json()["detail"]["setup_hint"]

    privacy_res = client.post(
        "/internal/tutor/chat",
        headers=headers,
        json={
            "user_id": "u1",
            "question": "Explain ATP synthase",
            "document_ids": [],
            "preferred_provider": "gemini",
            "allow_hosted_ai": False,
        },
    )
    assert privacy_res.status_code == 503
    assert "privacy settings" in privacy_res.json()["detail"]["message"].lower()

    get_settings.cache_clear()
    get_embedding_provider.cache_clear()
    get_vector_store.cache_clear()


def test_tutor_direct_socratic_citations_and_explain_selection(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(tmp_path / "chroma2"))
    monkeypatch.setenv("EMBEDDING_BACKEND", "hashing_test")
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "tok")

    get_settings.cache_clear()
    get_embedding_provider.cache_clear()
    get_vector_store.cache_clear()

    pdf = tmp_path / "bio.pdf"
    doc = pymupdf.open()
    p1 = doc.new_page()
    p1.insert_text((72, 72), "Page 1: Glycolysis splits glucose into two pyruvate molecules.")
    p2 = doc.new_page()
    p2.insert_text(
        (72, 72),
        "Page 2: Oxidative phosphorylation uses ATP synthase driven by the proton gradient.",
    )
    doc.save(str(pdf))
    doc.close()

    client = TestClient(create_app())
    headers = {"X-Internal-Token": "tok"}
    client.post(
        "/internal/documents/ingest",
        headers=headers,
        json={
            "user_id": "u1",
            "document_id": "d1",
            "document_title": "Cell Bio",
            "file_path": str(pdf),
        },
    )

    captured = []
    monkeypatch.setattr(
        "app.api.tutor.get_llm_provider",
        lambda **kwargs: _FakeProvider(captured),
    )

    direct_res = client.post(
        "/internal/tutor/chat",
        headers=headers,
        json={
            "user_id": "u1",
            "question": "How does ATP synthase work?",
            "document_ids": ["d1"],
            "teaching_mode": "direct",
            "explanation_style": "step_by_step_derivation",
        },
    )
    assert direct_res.status_code == 200
    body = direct_res.json()
    assert "ATP synthase" in body["answer_markdown"]
    assert body["citations"][0]["page_number"] == 2
    assert "DIRECT TEACHING MODE" in captured[0]["messages"][0].content

    socratic_res = client.post(
        "/internal/tutor/chat",
        headers=headers,
        json={
            "user_id": "u1",
            "question": "I think protons directly turn into ATP",
            "document_ids": ["d1"],
            "history": [{"role": "user", "content": "How does oxidative phosphorylation work?"}],
            "teaching_mode": "socratic",
        },
    )
    assert socratic_res.status_code == 200
    assert "SOCRATIC TEACHING MODE" in captured[1]["messages"][0].content
    assert "?" in socratic_res.json()["answer_markdown"]

    sel_res = client.post(
        "/internal/tutor/explain-selection",
        headers=headers,
        json={
            "user_id": "u1",
            "document_id": "d1",
            "document_title": "Cell Bio",
            "selected_text": "Glycolysis splits glucose into two pyruvate molecules.",
            "page_number": 1,
            "action_type": "explain",
        },
    )
    assert sel_res.status_code == 200
    assert any(c["page_number"] == 1 for c in sel_res.json()["citations"])

    get_settings.cache_clear()
    get_embedding_provider.cache_clear()
    get_vector_store.cache_clear()
