from datetime import datetime, timedelta, timezone
from pathlib import Path
import pymupdf
from fastapi.testclient import TestClient
from app.adaptive_learning.mastery import (
    TopicEvidence,
    build_explainable_recommendations,
    estimate_topic_mastery,
)
from app.adaptive_learning.sm2 import compute_sm2_update
from app.api.documents import get_embedding_provider, get_vector_store
from app.core.config import get_settings
from app.llm.base import LLMResponse
from app.main import create_app


def test_sm2_scheduling_progression_and_lapses():
    s1 = compute_sm2_update(rating=4, repetitions=0, interval_days=0, ease_factor=2.5)
    assert s1.repetitions == 1
    assert s1.interval_days == 1
    assert s1.status == "uncertain"

    s2 = compute_sm2_update(
        rating=5,
        repetitions=s1.repetitions,
        interval_days=s1.interval_days,
        ease_factor=s1.ease_factor,
    )
    assert s2.repetitions == 2
    assert s2.interval_days == 6
    assert s2.status == "known"

    s3 = compute_sm2_update(
        rating=4,
        repetitions=s2.repetitions,
        interval_days=s2.interval_days,
        ease_factor=s2.ease_factor,
    )
    assert s3.repetitions == 3
    assert s3.interval_days > 6

    lapse = compute_sm2_update(
        rating=1,
        repetitions=s3.repetitions,
        interval_days=s3.interval_days,
        ease_factor=s3.ease_factor,
        lapses=0,
    )
    assert lapse.repetitions == 0
    assert lapse.interval_days == 1
    assert lapse.lapses == 1
    assert lapse.status == "needs_revision"
    assert lapse.ease_factor >= 1.3


def test_adaptive_mastery_recency_decay_and_explainable_recommendations():
    now = datetime(2026, 12, 8, 12, 0, tzinfo=timezone.utc)
    weak_ev = TopicEvidence(
        topic_name="Thermodynamics",
        quiz_attempts=[
            {"is_correct": False, "difficulty": "medium"},
            {"is_correct": False, "difficulty": "hard"},
            {"is_correct": True, "difficulty": "easy"},
        ],
        flashcard_reviews=[{"rating": 2}, {"rating": 1}],
        due_flashcards_count=4,
        last_practiced_at=now - timedelta(days=10),
    )
    strong_ev = TopicEvidence(
        topic_name="Kinematics",
        quiz_attempts=[
            {"is_correct": True, "difficulty": "medium"} for _ in range(8)
        ],
        flashcard_reviews=[{"rating": 5}, {"rating": 5}],
        due_flashcards_count=0,
        last_practiced_at=now - timedelta(days=1),
    )

    weak_est = estimate_topic_mastery(weak_ev, now=now)
    strong_est = estimate_topic_mastery(strong_ev, now=now)

    assert weak_est.confidence == "medium"
    assert strong_est.confidence == "high"
    assert weak_est.mastery_score < 0.4
    assert strong_est.mastery_score > 0.9
    assert weak_est.repeated_mistakes == 1

    recs = build_explainable_recommendations(
        [weak_ev, strong_ev], [weak_est, strong_est], now=now
    )
    assert len(recs) == 1
    assert recs[0]["topic_name"] == "Thermodynamics"
    assert recs[0]["algorithm_source"] == "heuristic_explainable_v1"
    assert any("overdue" in r.lower() for r in recs[0]["reasons"])
    assert any("10 days" in r for r in recs[0]["reasons"])


def test_hierarchical_summarizer_and_module_generation(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("CHROMA_PERSIST_DIR", str(tmp_path / "chroma_mod"))
    monkeypatch.setenv("EMBEDDING_BACKEND", "hashing_test")
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "tok")

    get_settings.cache_clear()
    get_embedding_provider.cache_clear()
    get_vector_store.cache_clear()

    pdf = tmp_path / "mod.pdf"
    doc = pymupdf.open()
    for i in range(1, 3):
        p = doc.new_page()
        p.insert_text(
            (72, 72),
            f"Page {i}: Momentum p = m * v is conserved in isolated collisions. Impulse equals change in momentum.",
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
            "document_id": "doc_mod",
            "document_title": "Mechanics",
            "file_path": str(pdf),
        },
    )

    calls = []

    class _MockModLLM:
        provider_name = "gemini"
        model_name = "gemini-2.0-flash"
        is_local = False

        async def generate(self, messages, temperature=0.25, max_tokens=2048, response_format="json"):
            sys_prompt = messages[0].content
            calls.append(sys_prompt)
            if "Notes Generator" in sys_prompt:
                content = '{"title": "Momentum Notes", "tags": ["mechanics"], "sections": [{"heading": "Conservation", "content_markdown": "p = mv", "source_pages": [1]}]}'
            elif "Summarize this document section" in sys_prompt:
                content = '{"section_title": "Part", "summary_markdown": "Momentum is conserved.", "source_pages": [1]}'
            elif "Hierarchical Summarizer" in sys_prompt:
                content = '{"content_markdown": "Combined momentum summary.", "source_pages": [1, 2], "coverage_notice": "Covered pages [1, 2]."}'
            elif "Quiz Generator" in sys_prompt:
                content = '{"title": "Momentum Quiz", "questions": [{"topic_name": "Momentum", "question_type": "mcq_single", "difficulty": "medium", "prompt": "What is p?", "options": ["m*v", "m/v", "m+v", "v/m"], "correct_answer": "m*v", "explanation": "Definition p=mv", "source_pages": [1]}]}'
            elif "Flashcard Generator" in sys_prompt:
                content = '{"collection_name": "Mechanics Deck", "cards": [{"topic_name": "Momentum", "front": "Define impulse", "back": "Change in momentum", "source_pages": [1]}]}'
            else:
                content = '{"topics": [{"name": "Momentum", "slug": "momentum", "parent_slug": null, "description": "p=mv", "source_pages": [1], "is_inferred": false}], "relationships": []}'
            return LLMResponse(content=content, provider="gemini", model="gemini-2.0-flash", is_local=False)

    monkeypatch.setattr("app.api.modules.get_llm_provider", lambda **kwargs: _MockModLLM())

    # 6 chunks triggers 2 hierarchical section summaries + 1 final synthesis (3 LLM calls)
    sum_res = client.post(
        "/internal/modules/summarize",
        headers=headers,
        json={
            "user_id": "u1",
            "document_id": "doc_mod",
            "document_title": "Mechanics",
            "summary_type": "detailed",
            "chunks": [{"page_number": i, "text": f"Chunk {i} momentum"} for i in range(1, 7)],
        },
    )
    assert sum_res.status_code == 200
    assert len(sum_res.json()["summary"]["section_summaries"]) == 2
    assert "Combined momentum summary" in sum_res.json()["summary"]["content_markdown"]

    notes_res = client.post(
        "/internal/modules/notes",
        headers=headers,
        json={"user_id": "u1", "document_ids": ["doc_mod"], "note_type": "formula_sheet"},
    )
    assert notes_res.status_code == 200
    assert notes_res.json()["note"]["sections"][0]["heading"] == "Conservation"

    quiz_res = client.post(
        "/internal/modules/quiz",
        headers=headers,
        json={"user_id": "u1", "document_ids": ["doc_mod"], "num_questions": 1},
    )
    assert quiz_res.status_code == 200
    assert quiz_res.json()["quiz"]["questions"][0]["correct_answer"] == "m*v"

    fc_res = client.post(
        "/internal/modules/flashcards",
        headers=headers,
        json={"user_id": "u1", "document_ids": ["doc_mod"], "num_cards": 1},
    )
    assert fc_res.status_code == 200
    assert fc_res.json()["deck"]["cards"][0]["front"] == "Define impulse"

    topic_res = client.post(
        "/internal/modules/topics",
        headers=headers,
        json={"user_id": "u1", "document_id": "doc_mod", "document_title": "Mechanics"},
    )
    assert topic_res.status_code == 200
    assert topic_res.json()["graph"]["topics"][0]["slug"] == "momentum"

    get_settings.cache_clear()
    get_embedding_provider.cache_clear()
    get_vector_store.cache_clear()
