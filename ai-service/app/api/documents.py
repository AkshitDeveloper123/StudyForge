from functools import lru_cache
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from app.core.config import get_settings
from app.core.security import verify_internal_token
from app.document_processing.chunker import chunk_pages
from app.document_processing.pdf_extractor import extract_pdf_pages
from app.embeddings.provider import (
    DeterministicHashEmbeddingProvider,
    EmbeddingProvider,
    SentenceTransformerEmbeddingProvider,
)
from app.ocr.factory import get_ocr_provider
from app.rag.vector_store import ChromaVectorStore

router = APIRouter(
    prefix="/internal",
    tags=["documents"],
    dependencies=[Depends(verify_internal_token)],
)


@lru_cache
def get_embedding_provider() -> EmbeddingProvider:
    settings = get_settings()
    if settings.embedding_backend.lower() == "hashing_test":
        return DeterministicHashEmbeddingProvider()
    return SentenceTransformerEmbeddingProvider(model_name=settings.embedding_model)


@lru_cache
def get_vector_store() -> ChromaVectorStore:
    settings = get_settings()
    collection = (
        "studyforge_test_chunks"
        if settings.embedding_backend.lower() == "hashing_test"
        else "studyforge_chunks"
    )
    return ChromaVectorStore(
        persist_dir=settings.chroma_persist_dir,
        embedding_provider=get_embedding_provider(),
        collection_name=collection,
    )


class IngestDocumentRequest(BaseModel):
    user_id: str = Field(min_length=1)
    document_id: str = Field(min_length=1)
    document_title: str = Field(min_length=1)
    file_path: str = Field(min_length=1)
    chunk_size: int = Field(default=900, ge=200, le=3000)
    chunk_overlap: int = Field(default=150, ge=0, le=1000)


class RetrieveRequest(BaseModel):
    user_id: str = Field(min_length=1)
    query: str = Field(min_length=1)
    document_ids: list[str] | None = None
    top_k: int = Field(default=6, ge=1, le=20)
    min_score: float = Field(default=0.0, ge=0.0, le=1.0)


class DeleteVectorsRequest(BaseModel):
    user_id: str = Field(min_length=1)
    document_id: str = Field(min_length=1)


@router.post("/documents/ingest")
def ingest_document(payload: IngestDocumentRequest) -> dict:
    pdf_path = Path(payload.file_path)
    if not pdf_path.exists() or pdf_path.suffix.lower() != ".pdf":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Valid PDF file path does not exist.",
        )

    settings = get_settings()
    try:
        ocr_provider = get_ocr_provider(settings.ocr_engine)
    except RuntimeError:
        ocr_provider = None

    extracted = extract_pdf_pages(
        file_path=pdf_path,
        ocr_provider=ocr_provider,
        min_chars_threshold=settings.ocr_min_chars_threshold,
    )

    chunks = chunk_pages(
        pages=extracted.pages,
        chunk_size=payload.chunk_size,
        chunk_overlap=payload.chunk_overlap,
    )
    if not chunks:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No readable text or OCR text could be extracted from this PDF.",
        )

    effective_title = payload.document_title.strip() or extracted.title
    vector_store = get_vector_store()
    # Replace stale chunks if re-ingesting same document ID
    vector_store.delete_document_vectors(payload.user_id, payload.document_id)
    chroma_ids = vector_store.upsert_chunks(
        user_id=payload.user_id,
        document_id=payload.document_id,
        document_title=effective_title,
        chunks=chunks,
    )

    chunk_records = [
        {
            "chroma_id": cid,
            "page_number": c.page_number,
            "chunk_index": c.chunk_index,
            "char_start": c.char_start,
            "char_end": c.char_end,
            "token_estimate": c.token_estimate,
            "extraction_method": c.extraction_method,
            "preview_text": c.text[:400],
            "full_text": c.text,
        }
        for cid, c in zip(chroma_ids, chunks)
    ]

    return {
        "document_id": payload.document_id,
        "title": effective_title,
        "author": extracted.author,
        "page_count": extracted.page_count,
        "ocr_pages_count": extracted.ocr_pages_count,
        "chunk_count": len(chunks),
        "embedding_backend": get_embedding_provider().backend_name,
        "chunks": chunk_records,
    }


@router.post("/rag/retrieve")
def retrieve_chunks(payload: RetrieveRequest) -> dict:
    vector_store = get_vector_store()
    matches = vector_store.query_chunks(
        user_id=payload.user_id,
        query=payload.query,
        document_ids=payload.document_ids,
        top_k=payload.top_k,
        min_score=payload.min_score,
    )
    return {
        "query": payload.query,
        "results": [
            {
                "chroma_id": m.chroma_id,
                "document_id": m.document_id,
                "document_title": m.document_title,
                "page_number": m.page_number,
                "chunk_index": m.chunk_index,
                "extraction_method": m.extraction_method,
                "text": m.text,
                "score": m.score,
            }
            for m in matches
        ],
    }


@router.post("/documents/delete-vectors")
def delete_vectors(payload: DeleteVectorsRequest) -> dict:
    vector_store = get_vector_store()
    vector_store.delete_document_vectors(payload.user_id, payload.document_id)
    return {"deleted": True, "document_id": payload.document_id}
