"""Optional summarization fine-tuning and inference helpers."""

from dataclasses import asdict, dataclass
import json
from pathlib import Path
from threading import Lock
from rouge_score import rouge_scorer
import torch
from torch.utils.data import DataLoader, Dataset
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer


@dataclass
class SummarizerTrainingConfig:
    model_name: str = "t5-small"
    train_file: str = "datasets/summarization_subset/train.jsonl"
    eval_file: str = "datasets/summarization_subset/validation.jsonl"
    output_dir: str = "ai-service/models/summarizer"
    checkpoint_dir: str = "ai-service/checkpoints/summarizer"
    max_input_length: int = 384
    max_target_length: int = 96
    batch_size: int = 2
    epochs: int = 1
    learning_rate: float = 5e-5
    max_train_samples: int = 100
    max_eval_samples: int = 30
    seed: int = 42


class SummarizationDataset(Dataset):
    def __init__(self, records: list[dict], tokenizer, max_in: int, max_out: int) -> None:
        self.items: list[dict] = []
        for rec in records:
            text = "summarize: " + rec["article"]
            enc = tokenizer(
                text,
                max_length=max_in,
                truncation=True,
                padding="max_length",
            )
            tgt = tokenizer(
                text_target=rec["highlights"],
                max_length=max_out,
                truncation=True,
                padding="max_length",
            )
            labels = [
                tok if tok != tokenizer.pad_token_id else -100
                for tok in tgt["input_ids"]
            ]
            self.items.append(
                {
                    "input_ids": enc["input_ids"],
                    "attention_mask": enc["attention_mask"],
                    "labels": labels,
                }
            )

    def __len__(self) -> int:
        return len(self.items)

    def __getitem__(self, idx: int) -> dict[str, torch.Tensor]:
        item = self.items[idx]
        return {
            "input_ids": torch.tensor(item["input_ids"], dtype=torch.long),
            "attention_mask": torch.tensor(item["attention_mask"], dtype=torch.long),
            "labels": torch.tensor(item["labels"], dtype=torch.long),
        }


def compute_rouge_scores(predictions: list[str], references: list[str]) -> dict:
    if not predictions or not references:
        return {"rouge1": 0.0, "rouge2": 0.0, "rougeL": 0.0, "num_examples": 0}
    scorer = rouge_scorer.RougeScorer(["rouge1", "rouge2", "rougeL"], use_stemmer=True)
    r1, r2, rl = 0.0, 0.0, 0.0
    for pred, ref in zip(predictions, references):
        scores = scorer.score(ref, pred)
        r1 += scores["rouge1"].fmeasure
        r2 += scores["rouge2"].fmeasure
        rl += scores["rougeL"].fmeasure
    n = len(predictions)
    return {
        "rouge1": round((r1 / n) * 100, 2),
        "rouge2": round((r2 / n) * 100, 2),
        "rougeL": round((rl / n) * 100, 2),
        "num_examples": n,
    }


def train_summarizer(cfg: SummarizerTrainingConfig) -> dict:
    torch.manual_seed(cfg.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    def _load(p: Path, limit: int):
        out = []
        with p.open("r", encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    out.append(json.loads(line))
                    if limit > 0 and len(out) >= limit:
                        break
        return out

    train_records = _load(Path(cfg.train_file), cfg.max_train_samples)
    eval_records = _load(Path(cfg.eval_file), cfg.max_eval_samples)
    if not train_records:
        raise ValueError(f"No records found in {cfg.train_file}")

    tokenizer = AutoTokenizer.from_pretrained(cfg.model_name)
    model = AutoModelForSeq2SeqLM.from_pretrained(cfg.model_name, use_kernels=False)
    model.to(device)

    ds = SummarizationDataset(
        train_records, tokenizer, cfg.max_input_length, cfg.max_target_length
    )
    loader = DataLoader(ds, batch_size=cfg.batch_size, shuffle=True)
    optimizer = torch.optim.AdamW(model.parameters(), lr=cfg.learning_rate)

    for epoch in range(cfg.epochs):
        model.train()
        for batch in loader:
            optimizer.zero_grad()
            out = model(
                input_ids=batch["input_ids"].to(device),
                attention_mask=batch["attention_mask"].to(device),
                labels=batch["labels"].to(device),
            )
            out.loss.backward()
            optimizer.step()

    model.eval()
    preds, refs = [], []
    with torch.no_grad():
        for rec in eval_records:
            enc = tokenizer(
                "summarize: " + rec["article"],
                max_length=cfg.max_input_length,
                truncation=True,
                return_tensors="pt",
            ).to(device)
            gen_ids = model.generate(**enc, max_new_tokens=cfg.max_target_length)
            preds.append(tokenizer.decode(gen_ids[0], skip_special_tokens=True))
            refs.append(rec["highlights"])

    metrics = compute_rouge_scores(preds, refs)
    out_root = Path(cfg.output_dir)
    out_root.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(out_root)
    tokenizer.save_pretrained(out_root)
    (out_root / "training_config.json").write_text(
        json.dumps(asdict(cfg), indent=2), encoding="utf-8"
    )
    (out_root / "eval_metrics.json").write_text(
        json.dumps(metrics, indent=2), encoding="utf-8"
    )
    return metrics


class LocalSummarizerEngine:
    """Optional inference wrapper for a fine-tuned seq2seq summarizer checkpoint."""

    def __init__(self, model_dir: str | Path) -> None:
        self.model_dir = Path(model_dir)
        self._tokenizer = None
        self._model = None
        self._lock = Lock()

    def is_ready(self) -> bool:
        return (self.model_dir / "config.json").exists()

    def summarize(self, text: str, max_new_tokens: int = 96) -> str:
        if not self.is_ready():
            raise FileNotFoundError(
                f"Optional summarizer model not found at '{self.model_dir}'."
            )
        with self._lock:
            if self._model is None:
                self._tokenizer = AutoTokenizer.from_pretrained(str(self.model_dir))
                self._model = AutoModelForSeq2SeqLM.from_pretrained(
                    str(self.model_dir), use_kernels=False
                )
                self._model.eval()
        enc = self._tokenizer(
            "summarize: " + text,
            max_length=512,
            truncation=True,
            return_tensors="pt",
        )
        with torch.no_grad():
            ids = self._model.generate(**enc, max_new_tokens=max_new_tokens)
        return self._tokenizer.decode(ids[0], skip_special_tokens=True).strip()
