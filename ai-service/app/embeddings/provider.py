import hashlib
import math
import re
from threading import Lock
from typing import Protocol


class EmbeddingProvider(Protocol):
    backend_name: str
    model_name: str
    dimension: int

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        ...

    def embed_query(self, query: str) -> list[float]:
        ...


class SentenceTransformerEmbeddingProvider:
    """Semantic embeddings using SentenceTransformers with Transformers mean-pooling fallback."""

    backend_name = "sentence_transformers"

    def __init__(self, model_name: str = "sentence-transformers/all-MiniLM-L6-v2") -> None:
        self.model_name = model_name
        self.dimension = 384
        self._st_model = None
        self._hf_tokenizer = None
        self._hf_model = None
        self._lock = Lock()

    def _ensure_loaded(self) -> None:
        if self._st_model is not None or self._hf_model is not None:
            return
        with self._lock:
            if self._st_model is not None or self._hf_model is not None:
                return
            try:
                from sentence_transformers import SentenceTransformer

                model = SentenceTransformer(
                    self.model_name,
                    device="cpu",
                    model_kwargs={"use_kernels": False},
                )
                self.dimension = int(model.get_sentence_embedding_dimension() or 384)
                self._st_model = model
                return
            except Exception:
                # Fallback to direct Hugging Face Transformers mean-pooling when
                # optional transitive deps of sentence_transformers are unavailable
                # (e.g. pandas native extensions or the optional `kernels` package).
                from transformers import AutoModel, AutoTokenizer

                self._hf_tokenizer = AutoTokenizer.from_pretrained(self.model_name)
                self._hf_model = AutoModel.from_pretrained(
                    self.model_name, use_kernels=False
                )
                self._hf_model.eval()
                self.dimension = int(
                    getattr(self._hf_model.config, "hidden_size", 384)
                )

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        self._ensure_loaded()

        if self._st_model is not None:
            vectors = self._st_model.encode(
                texts,
                batch_size=16,
                show_progress_bar=False,
                normalize_embeddings=True,
            )
            return [vec.tolist() for vec in vectors]

        import torch
        import torch.nn.functional as F

        all_vectors: list[list[float]] = []
        batch_size = 16
        with torch.no_grad():
            for i in range(0, len(texts), batch_size):
                batch = texts[i : i + batch_size]
                encoded = self._hf_tokenizer(
                    batch,
                    padding=True,
                    truncation=True,
                    max_length=512,
                    return_tensors="pt",
                )
                outputs = self._hf_model(**encoded)
                token_embeddings = outputs.last_hidden_state
                mask = (
                    encoded["attention_mask"]
                    .unsqueeze(-1)
                    .expand(token_embeddings.size())
                    .float()
                )
                summed = torch.sum(token_embeddings * mask, dim=1)
                counts = torch.clamp(mask.sum(dim=1), min=1e-9)
                pooled = F.normalize(summed / counts, p=2, dim=1)
                all_vectors.extend(pooled.cpu().tolist())
        return all_vectors

    def embed_query(self, query: str) -> list[float]:
        return self.embed_texts([query])[0]


class DeterministicHashEmbeddingProvider:
    """Fast deterministic n-gram hashing embedder for offline unit tests only."""

    backend_name = "hashing_test"

    def __init__(self, dimension: int = 384) -> None:
        self.model_name = "deterministic-hash-384"
        self.dimension = dimension

    def _embed_one(self, text: str) -> list[float]:
        vec = [0.0] * self.dimension
        tokens = re.findall(r"[a-z0-9]+", text.lower())
        if not tokens:
            vec[0] = 1.0
            return vec
        for tok in tokens:
            digest = hashlib.sha256(tok.encode("utf-8")).digest()
            idx = int.from_bytes(digest[:4], "little") % self.dimension
            sign = 1.0 if (digest[4] % 2 == 0) else -1.0
            vec[idx] += sign
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [self._embed_one(t) for t in texts]

    def embed_query(self, query: str) -> list[float]:
        return self._embed_one(query)
