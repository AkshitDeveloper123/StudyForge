from dataclasses import dataclass
from pathlib import Path
from typing import Any
import chromadb
from app.document_processing.chunker import TextChunk
from app.embeddings.provider import EmbeddingProvider


@dataclass
class RetrievedChunk:
    chroma_id: str
    document_id: str
    document_title: str
    page_number: int
    chunk_index: int
    extraction_method: str
    text: str
    score: float


class ChromaVectorStore:
    """User-isolated ChromaDB vector repository with cosine similarity."""

    def __init__(
        self,
        persist_dir: str | Path,
        embedding_provider: EmbeddingProvider,
        collection_name: str = "studyforge_chunks",
    ) -> None:
        self.persist_dir = Path(persist_dir)
        self.persist_dir.mkdir(parents=True, exist_ok=True)
        self.embedding_provider = embedding_provider
        self.client = chromadb.PersistentClient(path=str(self.persist_dir))
        self.collection = self.client.get_or_create_collection(
            name=collection_name,
            metadata={"hnsw:space": "cosine"},
        )

    def upsert_chunks(
        self,
        user_id: str,
        document_id: str,
        document_title: str,
        chunks: list[TextChunk],
    ) -> list[str]:
        if not chunks:
            return []

        ids = [
            f"{user_id}:{document_id}:{c.page_number}:{c.chunk_index}"
            for c in chunks
        ]
        documents = [c.text for c in chunks]
        embeddings = self.embedding_provider.embed_texts(documents)
        metadatas: list[dict[str, Any]] = [
            {
                "user_id": user_id,
                "document_id": document_id,
                "document_title": document_title,
                "page_number": int(c.page_number),
                "chunk_index": int(c.chunk_index),
                "extraction_method": c.extraction_method,
            }
            for c in chunks
        ]

        self.collection.upsert(
            ids=ids,
            embeddings=embeddings,
            documents=documents,
            metadatas=metadatas,
        )
        return ids

    def query_chunks(
        self,
        user_id: str,
        query: str,
        document_ids: list[str] | None = None,
        top_k: int = 6,
        min_score: float = 0.0,
    ) -> list[RetrievedChunk]:
        clean_query = query.strip()
        if not clean_query:
            return []

        if document_ids and len(document_ids) == 1:
            where_filter: dict[str, Any] = {
                "$and": [
                    {"user_id": user_id},
                    {"document_id": document_ids[0]},
                ]
            }
        elif document_ids and len(document_ids) > 1:
            where_filter = {
                "$and": [
                    {"user_id": user_id},
                    {"document_id": {"$in": document_ids}},
                ]
            }
        else:
            where_filter = {"user_id": user_id}

        query_embedding = self.embedding_provider.embed_query(clean_query)
        raw = self.collection.query(
            query_embeddings=[query_embedding],
            n_results=max(1, top_k),
            where=where_filter,
            include=["documents", "metadatas", "distances"],
        )

        ids_list = (raw.get("ids") or [[]])[0]
        docs_list = (raw.get("documents") or [[]])[0]
        metas_list = (raw.get("metadatas") or [[]])[0]
        dists_list = (raw.get("distances") or [[]])[0]

        results: list[RetrievedChunk] = []
        for chroma_id, text, meta, dist in zip(ids_list, docs_list, metas_list, dists_list):
            if meta is None:
                continue
            # Cosine distance in Chroma is (1 - cosine_similarity)
            score = round(max(0.0, min(1.0, 1.0 - float(dist))), 4)
            if score < min_score:
                continue
            results.append(
                RetrievedChunk(
                    chroma_id=str(chroma_id),
                    document_id=str(meta.get("document_id", "")),
                    document_title=str(meta.get("document_title", "Document")),
                    page_number=int(meta.get("page_number", 1)),
                    chunk_index=int(meta.get("chunk_index", 0)),
                    extraction_method=str(meta.get("extraction_method", "pymupdf")),
                    text=str(text or ""),
                    score=score,
                )
            )

        results.sort(key=lambda r: r.score, reverse=True)
        return results

    def delete_document_vectors(self, user_id: str, document_id: str) -> None:
        self.collection.delete(
            where={
                "$and": [
                    {"user_id": user_id},
                    {"document_id": document_id},
                ]
            }
        )
