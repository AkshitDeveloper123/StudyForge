from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from app.api.documents import get_vector_store
from app.core.security import verify_internal_token
from app.llm.base import LLMNotConfiguredError, LLMProviderError
from app.llm.factory import get_llm_provider
from app.llm.prompts import (
    build_selection_messages,
    build_tutor_messages,
    parse_structured_tutor_json,
)

router = APIRouter(
    prefix="/internal/tutor",
    tags=["tutor"],
    dependencies=[Depends(verify_internal_token)],
)


class HistoryItem(BaseModel):
    role: str
    content: str


class TutorChatRequest(BaseModel):
    user_id: str = Field(min_length=1)
    question: str = Field(min_length=1)
    document_ids: list[str] | None = None
    history: list[HistoryItem] = Field(default_factory=list)
    teaching_mode: str = Field(default="direct")
    explanation_style: str = Field(default="detailed")
    selected_text: str | None = None
    selected_page: int | None = None
    preferred_provider: str | None = None
    allow_hosted_ai: bool = True
    top_k: int = Field(default=6, ge=1, le=12)


class ExplainSelectionRequest(BaseModel):
    user_id: str = Field(min_length=1)
    document_id: str = Field(min_length=1)
    document_title: str = Field(min_length=1)
    selected_text: str = Field(min_length=3)
    page_number: int = Field(ge=1)
    action_type: str = Field(default="explain")
    teaching_mode: str = Field(default="direct")
    explanation_style: str = Field(default="detailed")
    preferred_provider: str | None = None
    allow_hosted_ai: bool = True


def _serialize_citations(chunks) -> list[dict]:
    return [
        {
            "source_tag": f"S{idx}",
            "document_id": c.document_id,
            "document_title": c.document_title,
            "page_number": c.page_number,
            "chunk_index": c.chunk_index,
            "score": c.score,
            "snippet": c.text[:280],
        }
        for idx, c in enumerate(chunks, start=1)
    ]


@router.post("/chat")
async def tutor_chat(payload: TutorChatRequest) -> dict:
    vector_store = get_vector_store()
    retrieval_query = payload.question.strip()
    if payload.selected_text and payload.selected_text.strip():
        retrieval_query = f"{retrieval_query}\n{payload.selected_text.strip()[:300]}"

    chunks = []
    if payload.document_ids is None or len(payload.document_ids) > 0:
        chunks = vector_store.query_chunks(
            user_id=payload.user_id,
            query=retrieval_query,
            document_ids=payload.document_ids,
            top_k=payload.top_k,
        )

    try:
        provider = get_llm_provider(
            provider_override=payload.preferred_provider,
            allow_hosted=payload.allow_hosted_ai,
        )
        messages = build_tutor_messages(
            question=payload.question,
            chunks=chunks,
            history=[h.model_dump() for h in payload.history],
            teaching_mode=payload.teaching_mode,
            explanation_style=payload.explanation_style,
            selected_text=payload.selected_text,
            selected_page=payload.selected_page,
        )
        llm_res = await provider.generate(
            messages=messages,
            temperature=0.35 if payload.teaching_mode == "direct" else 0.45,
            max_tokens=2048,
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

    answer_markdown, grounding = parse_structured_tutor_json(llm_res.content)
    return {
        "answer_markdown": answer_markdown,
        "grounding": grounding,
        "citations": _serialize_citations(chunks),
        "provider_used": llm_res.provider,
        "model_used": llm_res.model,
        "is_local": llm_res.is_local,
        "retrieved_count": len(chunks),
    }


@router.post("/explain-selection")
async def explain_selection(payload: ExplainSelectionRequest) -> dict:
    vector_store = get_vector_store()
    chunks = vector_store.query_chunks(
        user_id=payload.user_id,
        query=payload.selected_text[:400],
        document_ids=[payload.document_id],
        top_k=4,
    )

    try:
        provider = get_llm_provider(
            provider_override=payload.preferred_provider,
            allow_hosted=payload.allow_hosted_ai,
        )
        messages = build_selection_messages(
            document_title=payload.document_title,
            selected_text=payload.selected_text,
            page_number=payload.page_number,
            action_type=payload.action_type,
            surrounding_chunks=chunks,
            teaching_mode=payload.teaching_mode,
            explanation_style=payload.explanation_style,
        )
        llm_res = await provider.generate(
            messages=messages,
            temperature=0.3,
            max_tokens=1536,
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

    answer_markdown, grounding = parse_structured_tutor_json(llm_res.content)
    citations = _serialize_citations(chunks)
    # Ensure the exact selected page is always included as a grounded source reference
    if not any(c["page_number"] == payload.page_number for c in citations):
        citations.insert(
            0,
            {
                "source_tag": "SEL",
                "document_id": payload.document_id,
                "document_title": payload.document_title,
                "page_number": payload.page_number,
                "chunk_index": 0,
                "score": 1.0,
                "snippet": payload.selected_text[:280],
            },
        )

    return {
        "answer_markdown": answer_markdown,
        "grounding": grounding,
        "citations": citations,
        "provider_used": llm_res.provider,
        "model_used": llm_res.model,
        "is_local": llm_res.is_local,
    }
