from functools import lru_cache
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from app.api.documents import get_vector_store
from app.core.config import get_settings
from app.core.security import verify_internal_token
from app.models.distilbert_qa import DistilBertQAEngine, ModelNotTrainedError
from app.training.summarizer import LocalSummarizerEngine

router = APIRouter(prefix="/ml", tags=["ml"])


@lru_cache
def get_qa_engine() -> DistilBertQAEngine:
    settings = get_settings()
    return DistilBertQAEngine(settings.distilbert_qa_model_dir)


@lru_cache
def get_summarizer_engine() -> LocalSummarizerEngine:
    settings = get_settings()
    return LocalSummarizerEngine(settings.summarizer_model_dir)


class ExtractiveQARequest(BaseModel):
    question: str = Field(min_length=2)
    context: str | None = None
    user_id: str | None = None
    document_ids: list[str] | None = None
    top_k: int = Field(default=3, ge=1, le=8)


class LocalSummarizeRequest(BaseModel):
    text: str = Field(min_length=20)
    max_new_tokens: int = Field(default=96, ge=16, le=256)


@router.get("/qa/status")
def qa_model_status() -> dict:
    engine = get_qa_engine()
    return {
        "ready": engine.is_ready(),
        "model_dir": str(engine.model_dir),
        "metrics": engine.get_eval_metrics(),
        "model_type": "distilbert_extractive_qa",
    }


@router.post("/qa/predict")
def predict_extractive_qa(payload: ExtractiveQARequest) -> dict:
    engine = get_qa_engine()
    if not engine.is_ready():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "MODEL_NOT_TRAINED",
                "message": "DistilBERT QA checkpoint is not trained yet.",
                "setup_hint": "Run datasets/acquire_squad.py followed by ai-service/scripts/train_distilbert_qa.py.",
            },
        )

    if payload.context and payload.context.strip():
        try:
            pred = engine.predict(payload.question, payload.context)
        except ModelNotTrainedError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {
            "answer": pred.answer,
            "score": pred.score,
            "start": pred.start,
            "end": pred.end,
            "page_number": None,
            "document_title": None,
            "model_type": "distilbert_extractive_qa",
        }

    if not payload.user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide either 'context' or ('user_id' + 'document_ids').",
        )

    vs = get_vector_store()
    chunks = vs.query_chunks(
        user_id=payload.user_id,
        query=payload.question,
        document_ids=payload.document_ids,
        top_k=payload.top_k,
    )
    if not chunks:
        return {
            "answer": "",
            "score": 0.0,
            "start": 0,
            "end": 0,
            "page_number": None,
            "document_title": None,
            "model_type": "distilbert_extractive_qa",
        }

    best_result = None
    for chunk in chunks:
        pred = engine.predict(payload.question, chunk.text)
        if pred.answer and (best_result is None or pred.score > best_result["score"]):
            best_result = {
                "answer": pred.answer,
                "score": pred.score,
                "start": pred.start,
                "end": pred.end,
                "page_number": chunk.page_number,
                "document_id": chunk.document_id,
                "document_title": chunk.document_title,
                "context_snippet": chunk.text[:300],
                "model_type": "distilbert_extractive_qa",
            }

    return best_result or {
        "answer": "",
        "score": 0.0,
        "start": 0,
        "end": 0,
        "page_number": chunks[0].page_number,
        "document_title": chunks[0].document_title,
        "model_type": "distilbert_extractive_qa",
    }


@router.post("/summarize", dependencies=[Depends(verify_internal_token)])
def predict_local_summary(payload: LocalSummarizeRequest) -> dict:
    engine = get_summarizer_engine()
    if not engine.is_ready():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "SUMMARIZER_NOT_TRAINED",
                "message": "Optional summarization model is not trained yet.",
            },
        )
    return {
        "summary": engine.summarize(payload.text, max_new_tokens=payload.max_new_tokens),
        "model_type": "optional_seq2seq_summarizer",
    }
