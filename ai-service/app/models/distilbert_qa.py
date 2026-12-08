from dataclasses import dataclass
import json
from pathlib import Path
from threading import Lock
import numpy as np
import torch
from transformers import AutoModelForQuestionAnswering, AutoTokenizer


class ModelNotTrainedError(Exception):
    def __init__(self, model_dir: str) -> None:
        super().__init__(
            f"DistilBERT QA checkpoint not found at '{model_dir}'. "
            "Run datasets/acquire_squad.py and ai-service/scripts/train_distilbert_qa.py first."
        )
        self.model_dir = model_dir


@dataclass
class QAPrediction:
    answer: str
    score: float
    start: int
    end: int
    model_dir: str


class DistilBertQAEngine:
    """Inference interface for the fine-tuned DistilBERT extractive QA model."""

    def __init__(self, model_dir: str | Path) -> None:
        self.model_dir = Path(model_dir)
        self._tokenizer = None
        self._model = None
        self._device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self._lock = Lock()

    def is_ready(self) -> bool:
        return (self.model_dir / "config.json").exists()

    def get_eval_metrics(self) -> dict | None:
        metrics_file = self.model_dir / "eval_metrics.json"
        if metrics_file.exists():
            try:
                return json.loads(metrics_file.read_text(encoding="utf-8"))
            except Exception:
                return None
        return None

    def _ensure_loaded(self) -> None:
        if self._model is not None and self._tokenizer is not None:
            return
        with self._lock:
            if self._model is not None and self._tokenizer is not None:
                return
            if not self.is_ready():
                raise ModelNotTrainedError(str(self.model_dir))
            self._tokenizer = AutoTokenizer.from_pretrained(
                str(self.model_dir), use_fast=True
            )
            self._model = AutoModelForQuestionAnswering.from_pretrained(
                str(self.model_dir), use_kernels=False
            )
            self._model.to(self._device)
            self._model.eval()

    @torch.no_grad()
    def predict(
        self,
        question: str,
        context: str,
        max_seq_length: int = 384,
        doc_stride: int = 64,
        max_answer_len: int = 35,
    ) -> QAPrediction:
        self._ensure_loaded()
        clean_q = question.strip()
        if not clean_q or not context.strip():
            return QAPrediction(
                answer="", score=0.0, start=0, end=0, model_dir=str(self.model_dir)
            )

        tokenized = self._tokenizer(
            clean_q,
            context,
            truncation="only_second",
            max_length=max_seq_length,
            stride=doc_stride,
            return_overflowing_tokens=True,
            return_offsets_mapping=True,
            padding="max_length",
            return_tensors="pt",
        )

        best_logit_sum = -1e9
        best_prob = 0.0
        best_span = (0, 0)
        best_text = ""

        for win_idx in range(tokenized["input_ids"].size(0)):
            input_ids = tokenized["input_ids"][win_idx : win_idx + 1].to(self._device)
            attention_mask = tokenized["attention_mask"][win_idx : win_idx + 1].to(
                self._device
            )
            outputs = self._model(input_ids=input_ids, attention_mask=attention_mask)
            start_logits = outputs.start_logits[0].cpu().numpy()
            end_logits = outputs.end_logits[0].cpu().numpy()

            # Compute normalized span probabilities for interpretable confidence score
            start_probs = np.exp(start_logits - np.max(start_logits))
            start_probs /= start_probs.sum()
            end_probs = np.exp(end_logits - np.max(end_logits))
            end_probs /= end_probs.sum()

            offsets = tokenized["offset_mapping"][win_idx].tolist()
            sequence_ids = tokenized.sequence_ids(win_idx)

            top_starts = np.argsort(start_logits)[-15:][::-1]
            top_ends = np.argsort(end_logits)[-15:][::-1]

            for s_idx in top_starts:
                if s_idx >= len(sequence_ids) or sequence_ids[s_idx] != 1:
                    continue
                for e_idx in top_ends:
                    if e_idx >= len(sequence_ids) or sequence_ids[e_idx] != 1:
                        continue
                    if e_idx < s_idx or (e_idx - s_idx + 1) > max_answer_len:
                        continue
                    char_start, char_end = offsets[s_idx][0], offsets[e_idx][1]
                    if char_end <= char_start:
                        continue
                    logit_sum = float(start_logits[s_idx] + end_logits[e_idx])
                    if logit_sum > best_logit_sum:
                        best_logit_sum = logit_sum
                        best_prob = float(start_probs[s_idx] * end_probs[e_idx])
                        best_span = (int(char_start), int(char_end))
                        best_text = context[char_start:char_end].strip()

        return QAPrediction(
            answer=best_text,
            score=round(best_prob, 4),
            start=best_span[0],
            end=best_span[1],
            model_dir=str(self.model_dir),
        )
