import json
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from app.adaptive_learning.mastery import (
    TopicEvidence,
    build_explainable_recommendations,
    estimate_topic_mastery,
)
from app.adaptive_learning.sm2 import compute_sm2_update
from app.api.documents import get_vector_store
from app.core.security import verify_internal_token
from app.llm.base import ChatMessage, LLMNotConfiguredError, LLMProviderError
from app.llm.factory import get_llm_provider

router = APIRouter(
    prefix="/internal",
    tags=["learning-modules"],
    dependencies=[Depends(verify_internal_token)],
)


def _extract_json(raw_text: str) -> Any:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.startswith("json"):
            cleaned = cleaned[4:].strip()
    return json.loads(cleaned)


async def _call_json_llm(
    system_prompt: str,
    user_prompt: str,
    preferred_provider: str | None,
    allow_hosted_ai: bool,
    max_tokens: int = 3072,
    temperature: float = 0.25,
) -> tuple[Any, str, str]:
    try:
        provider = get_llm_provider(
            provider_override=preferred_provider,
            allow_hosted=allow_hosted_ai,
        )
        res = await provider.generate(
            messages=[
                ChatMessage(role="system", content=system_prompt),
                ChatMessage(role="user", content=user_prompt),
            ],
            temperature=temperature,
            max_tokens=max_tokens,
            response_format="json",
        )
    except LLMNotConfiguredError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "LLM_NOT_CONFIGURED",
                "message": str(exc),
                "setup_hint": exc.setup_hint,
                "provider": exc.provider,
            },
        ) from exc
    except LLMProviderError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={
                "code": "LLM_PROVIDER_ERROR",
                "message": str(exc),
                "provider": exc.provider,
            },
        ) from exc

    try:
        return _extract_json(res.content), res.provider, res.model
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Model returned invalid structured JSON: {exc}",
        ) from exc


def _gather_context_chunks(
    user_id: str,
    document_ids: list[str],
    query: str,
    top_k: int = 12,
):
    vs = get_vector_store()
    return vs.query_chunks(
        user_id=user_id,
        query=query,
        document_ids=document_ids if document_ids else None,
        top_k=top_k,
    )


def _format_sources(chunks) -> str:
    if not chunks:
        return "NO DOCUMENT CHUNKS FOUND."
    return "\n\n---\n\n".join(
        f"[Doc: {c.document_title} | Page {c.page_number}]\n{c.text}"
        for c in chunks
    )


# ---- Notes ----

class GenerateNotesRequest(BaseModel):
    user_id: str
    document_ids: list[str]
    note_type: str = "comprehensive"
    depth: str = "standard"
    topic_focus: str | None = None
    preferred_provider: str | None = None
    allow_hosted_ai: bool = True


class RegenerateNoteSectionRequest(BaseModel):
    user_id: str
    document_ids: list[str]
    heading: str
    existing_content: str
    note_type: str = "comprehensive"
    instruction: str | None = None
    preferred_provider: str | None = None
    allow_hosted_ai: bool = True


@router.post("/modules/notes")
async def generate_notes(payload: GenerateNotesRequest) -> dict:
    query = (
        payload.topic_focus
        or f"core concepts definitions formulas takeaways {payload.note_type}"
    )
    chunks = _gather_context_chunks(payload.user_id, payload.document_ids, query, top_k=14)
    if not chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No indexed chunks found for the selected document(s).",
        )

    system_prompt = (
        "You are StudyForge Notes Generator. Generate accurate, structured, equation-preserving educational notes grounded strictly in the provided document excerpts. "
        "Never fabricate page numbers; cite only page numbers present in the excerpts. "
        "Return a valid JSON object: "
        '{"title": "...", "tags": ["..."], "sections": [{"heading": "...", "content_markdown": "...", "source_pages": [1, 2]}]}.'
    )
    user_prompt = (
        f"Note type: {payload.note_type}\nDepth: {payload.depth}\n"
        f"Topic focus: {payload.topic_focus or 'Full document highlights'}\n\n"
        f"Sources:\n{_format_sources(chunks)}"
    )
    data, provider, model = await _call_json_llm(
        system_prompt, user_prompt, payload.preferred_provider, payload.allow_hosted_ai
    )
    return {"note": data, "provider_used": provider, "model_used": model}


@router.post("/modules/notes/regenerate-section")
async def regenerate_note_section(payload: RegenerateNoteSectionRequest) -> dict:
    chunks = _gather_context_chunks(
        payload.user_id, payload.document_ids, payload.heading, top_k=8
    )
    system_prompt = (
        "Regenerate this single study note section grounded in the provided document excerpts, preserving equations and terminology. "
        'Return JSON: {"heading": "...", "content_markdown": "...", "source_pages": [1]}.'
    )
    user_prompt = (
        f"Section heading: {payload.heading}\n"
        f"Note type: {payload.note_type}\n"
        f"Additional instruction: {payload.instruction or 'Improve clarity and rigor.'}\n"
        f"Previous content:\n{payload.existing_content}\n\n"
        f"Sources:\n{_format_sources(chunks)}"
    )
    data, provider, model = await _call_json_llm(
        system_prompt, user_prompt, payload.preferred_provider, payload.allow_hosted_ai, max_tokens=1536
    )
    return {"section": data, "provider_used": provider, "model_used": model}


# ---- Hierarchical Summarizer ----

class ChunkInput(BaseModel):
    page_number: int
    text: str


class SummarizeRequest(BaseModel):
    user_id: str
    document_id: str
    document_title: str
    summary_type: str = "detailed"
    chunks: list[ChunkInput] = Field(default_factory=list)
    preferred_provider: str | None = None
    allow_hosted_ai: bool = True


@router.post("/modules/summarize")
async def summarize_document(payload: SummarizeRequest) -> dict:
    source_chunks = payload.chunks
    if not source_chunks:
        retrieved = _gather_context_chunks(
            payload.user_id,
            [payload.document_id],
            "overview key concepts definitions formulas conclusions",
            top_k=16,
        )
        source_chunks = [
            ChunkInput(page_number=c.page_number, text=c.text) for c in retrieved
        ]

    if not source_chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No chunks available to summarize for this document.",
        )

    # Hierarchical step 1: batch into sections of up to 4 chunks each (max 5 batches to bound latency)
    batch_size = 4
    batches = [
        source_chunks[i : i + batch_size]
        for i in range(0, len(source_chunks), batch_size)
    ][:5]

    section_summaries: list[dict] = []
    covered_pages: set[int] = set()

    if len(batches) > 1:
        for idx, batch in enumerate(batches, start=1):
            pages = sorted({c.page_number for c in batch})
            covered_pages.update(pages)
            joined = "\n\n".join(f"[Page {c.page_number}] {c.text}" for c in batch)
            sec_data, _, _ = await _call_json_llm(
                'Summarize this document section faithfully. Return JSON: {"section_title": "...", "summary_markdown": "...", "source_pages": [1]}.',
                f"Document: {payload.document_title} | Section {idx} (Pages {pages})\n\n{joined}",
                payload.preferred_provider,
                payload.allow_hosted_ai,
                max_tokens=1024,
            )
            section_summaries.append(sec_data)
    else:
        for c in batches[0]:
            covered_pages.add(c.page_number)

    # Hierarchical step 2: synthesize combined document summary
    synthesis_input = (
        "\n\n".join(
            f"Section ({s.get('section_title', 'Part')} | Pages {s.get('source_pages', [])}):\n{s.get('summary_markdown', '')}"
            for s in section_summaries
        )
        if section_summaries
        else "\n\n".join(f"[Page {c.page_number}] {c.text}" for c in batches[0])
    )

    final_prompt = (
        "You are StudyForge Hierarchical Summarizer. Combine the provided section evidence into a coherent document summary tailored to the requested summary_type. "
        "Do NOT pretend a short summary covers unexamined pages. "
        'Return JSON: {"content_markdown": "...", "source_pages": [1, 2], "coverage_notice": "..."}.'
    )
    final_data, provider, model = await _call_json_llm(
        final_prompt,
        f"Document: {payload.document_title}\nSummary type: {payload.summary_type}\nCovered pages: {sorted(covered_pages)}\n\n{synthesis_input}",
        payload.preferred_provider,
        payload.allow_hosted_ai,
        max_tokens=2048,
    )
    return {
        "summary": {
            "content_markdown": final_data.get("content_markdown", ""),
            "source_pages": final_data.get("source_pages") or sorted(covered_pages),
            "coverage_notice": final_data.get(
                "coverage_notice",
                f"Synthesized hierarchically across pages {sorted(covered_pages)}.",
            ),
            "section_summaries": section_summaries,
        },
        "provider_used": provider,
        "model_used": model,
    }


# ---- Quizzes ----

class GenerateQuizRequest(BaseModel):
    user_id: str
    document_ids: list[str]
    topic_focus: str | None = None
    difficulty: str = "mixed"
    num_questions: int = Field(default=5, ge=1, le=20)
    question_types: list[str] = Field(
        default_factory=lambda: ["mcq_single", "true_false", "short_answer"]
    )
    preferred_provider: str | None = None
    allow_hosted_ai: bool = True


@router.post("/modules/quiz")
async def generate_quiz(payload: GenerateQuizRequest) -> dict:
    query = payload.topic_focus or "key concepts mechanisms formulas applications"
    chunks = _gather_context_chunks(payload.user_id, payload.document_ids, query, top_k=14)
    if not chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No indexed chunks found for the selected document(s).",
        )

    system_prompt = (
        "You are StudyForge Quiz Generator. Create internally consistent educational questions grounded strictly in the provided sources. "
        "For mcq_single, provide 4 options and set correct_answer to the exact matching option string. "
        "For mcq_multi, provide 4 options and set correct_answer to an array of exact matching option strings. "
        "For true_false, options=['True','False'] and correct_answer is 'True' or 'False'. "
        "For fill_blank, short_answer, conceptual, and application, options=[] and correct_answer is a concise reference answer string. "
        "Return JSON: "
        '{"title": "...", "questions": [{"topic_name": "...", "question_type": "...", "difficulty": "easy|medium|hard", "prompt": "...", "options": [], "correct_answer": "...", "explanation": "...", "source_pages": [1]}]}.'
    )
    user_prompt = (
        f"Requested question count: {payload.num_questions}\n"
        f"Difficulty: {payload.difficulty}\n"
        f"Allowed types: {', '.join(payload.question_types)}\n"
        f"Topic focus: {payload.topic_focus or 'General document coverage'}\n\n"
        f"Sources:\n{_format_sources(chunks)}"
    )
    data, provider, model = await _call_json_llm(
        system_prompt, user_prompt, payload.preferred_provider, payload.allow_hosted_ai, max_tokens=3072
    )
    return {"quiz": data, "provider_used": provider, "model_used": model}


# ---- Flashcards ----

class GenerateFlashcardsRequest(BaseModel):
    user_id: str
    document_ids: list[str]
    topic_focus: str | None = None
    num_cards: int = Field(default=8, ge=1, le=30)
    preferred_provider: str | None = None
    allow_hosted_ai: bool = True


@router.post("/modules/flashcards")
async def generate_flashcards(payload: GenerateFlashcardsRequest) -> dict:
    query = payload.topic_focus or "important definitions formulas principles"
    chunks = _gather_context_chunks(payload.user_id, payload.document_ids, query, top_k=12)
    if not chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No indexed chunks found for the selected document(s).",
        )

    system_prompt = (
        "You are StudyForge Flashcard Generator. Generate concise active-recall question-answer flashcards grounded in the sources. "
        'Return JSON: {"collection_name": "...", "cards": [{"topic_name": "...", "front": "...", "back": "...", "source_pages": [1]}]}.'
    )
    user_prompt = (
        f"Count: {payload.num_cards}\nTopic focus: {payload.topic_focus or 'Core concepts'}\n\n"
        f"Sources:\n{_format_sources(chunks)}"
    )
    data, provider, model = await _call_json_llm(
        system_prompt, user_prompt, payload.preferred_provider, payload.allow_hosted_ai
    )
    return {"deck": data, "provider_used": provider, "model_used": model}


# ---- Topics & Knowledge Map ----

class ExtractTopicsRequest(BaseModel):
    user_id: str
    document_id: str
    document_title: str
    preferred_provider: str | None = None
    allow_hosted_ai: bool = True


@router.post("/modules/topics")
async def extract_topics(payload: ExtractTopicsRequest) -> dict:
    chunks = _gather_context_chunks(
        payload.user_id,
        [payload.document_id],
        "topics chapters concepts hierarchy prerequisites relationships",
        top_k=16,
    )
    if not chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No indexed chunks found for this document.",
        )

    system_prompt = (
        "You are StudyForge Topic & Knowledge Graph Extractor. Extract key topics, subtopics, and relationships from the provided sources. "
        "CRITICAL: Set is_inferred=false ONLY when the topic or relationship is explicitly stated in the text; set is_inferred=true whenever you infer a pedagogical connection or prerequisite. "
        "Return JSON: "
        '{"topics": [{"name": "...", "slug": "kebab-slug", "parent_slug": null, "description": "...", "source_pages": [1], "is_inferred": false}], '
        '"relationships": [{"source_slug": "...", "target_slug": "...", "relation_type": "prerequisite|subtopic|related|contrasts", "is_inferred": false, "evidence_snippet": "...", "source_pages": [1]}]}.'
    )
    user_prompt = f"Document: {payload.document_title}\n\nSources:\n{_format_sources(chunks)}"
    data, provider, model = await _call_json_llm(
        system_prompt, user_prompt, payload.preferred_provider, payload.allow_hosted_ai
    )
    return {"graph": data, "provider_used": provider, "model_used": model}


# ---- Adaptive & SM-2 Direct Endpoints ----

class SM2Input(BaseModel):
    rating: int = Field(ge=0, le=5)
    repetitions: int = 0
    interval_days: int = 0
    ease_factor: float = 2.5
    lapses: int = 0


@router.post("/adaptive/sm2")
def evaluate_sm2(payload: SM2Input) -> dict:
    res = compute_sm2_update(
        rating=payload.rating,
        repetitions=payload.repetitions,
        interval_days=payload.interval_days,
        ease_factor=payload.ease_factor,
        lapses=payload.lapses,
    )
    return {
        "repetitions": res.repetitions,
        "interval_days": res.interval_days,
        "ease_factor": res.ease_factor,
        "lapses": res.lapses,
        "status": res.status,
        "due_at": res.due_at.isoformat(),
    }


class TopicEvidenceInput(BaseModel):
    topic_name: str
    quiz_attempts: list[dict] = Field(default_factory=list)
    flashcard_reviews: list[dict] = Field(default_factory=list)
    due_flashcards_count: int = 0


@router.post("/adaptive/evaluate")
def evaluate_adaptive_mastery(items: list[TopicEvidenceInput]) -> dict:
    evidences = [
        TopicEvidence(
            topic_name=item.topic_name,
            quiz_attempts=item.quiz_attempts,
            flashcard_reviews=item.flashcard_reviews,
            due_flashcards_count=item.due_flashcards_count,
        )
        for item in items
    ]
    estimates = [estimate_topic_mastery(ev) for ev in evidences]
    recs = build_explainable_recommendations(evidences, estimates)
    return {
        "masteries": [
            {
                "topic_name": e.topic_name,
                "mastery_score": e.mastery_score,
                "confidence": e.confidence,
                "attempts_count": e.attempts_count,
                "correct_count": e.correct_count,
                "repeated_mistakes": e.repeated_mistakes,
                "flashcard_recall_rate": e.flashcard_recall_rate,
                "algorithm_source": e.algorithm_source,
            }
            for e in estimates
        ],
        "recommendations": recs,
    }
