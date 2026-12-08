from dataclasses import asdict, dataclass
import json
from pathlib import Path
import random
import numpy as np
import torch
from torch.utils.data import DataLoader, Dataset
from transformers import AutoModelForQuestionAnswering, AutoTokenizer
from app.evaluation.squad_metrics import evaluate_squad_predictions


@dataclass
class QATrainingConfig:
    model_name: str = "distilbert-base-uncased"
    train_file: str = "datasets/squad_subset/train.jsonl"
    eval_file: str = "datasets/squad_subset/validation.jsonl"
    output_dir: str = "ai-service/models/distilbert-squad"
    checkpoint_dir: str = "ai-service/checkpoints/distilbert-squad"
    max_seq_length: int = 256
    doc_stride: int = 64
    batch_size: int = 4
    epochs: int = 2
    learning_rate: float = 3e-5
    max_train_samples: int = 400
    max_eval_samples: int = 100
    seed: int = 42
    resume_from_checkpoint: str | None = None


def set_reproducible_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def load_squad_jsonl(path: Path, max_samples: int = 0) -> list[dict]:
    records: list[dict] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            records.append(json.loads(line))
            if max_samples > 0 and len(records) >= max_samples:
                break
    return records


class SquadTrainDataset(Dataset):
    def __init__(self, features: list[dict]) -> None:
        self.features = features

    def __len__(self) -> int:
        return len(self.features)

    def __getitem__(self, idx: int) -> dict[str, torch.Tensor]:
        item = self.features[idx]
        return {
            "input_ids": torch.tensor(item["input_ids"], dtype=torch.long),
            "attention_mask": torch.tensor(item["attention_mask"], dtype=torch.long),
            "start_positions": torch.tensor(item["start_positions"], dtype=torch.long),
            "end_positions": torch.tensor(item["end_positions"], dtype=torch.long),
        }


def prepare_train_features(
    records: list[dict],
    tokenizer,
    max_seq_length: int,
    doc_stride: int,
) -> list[dict]:
    features: list[dict] = []
    for rec in records:
        question = rec["question"].strip()
        context = rec["context"]
        answers = rec["answers"]
        if not answers["text"]:
            continue
        start_char = int(answers["answer_start"][0])
        end_char = start_char + len(answers["text"][0])

        tokenized = tokenizer(
            question,
            context,
            truncation="only_second",
            max_length=max_seq_length,
            stride=doc_stride,
            return_overflowing_tokens=True,
            return_offsets_mapping=True,
            padding="max_length",
        )

        for i, offsets in enumerate(tokenized["offset_mapping"]):
            input_ids = tokenized["input_ids"][i]
            attention_mask = tokenized["attention_mask"][i]
            cls_index = input_ids.index(tokenizer.cls_token_id)
            sequence_ids = tokenized.sequence_ids(i)

            token_start = 0
            while token_start < len(sequence_ids) and sequence_ids[token_start] != 1:
                token_start += 1
            token_end = len(input_ids) - 1
            while token_end >= 0 and sequence_ids[token_end] != 1:
                token_end -= 1

            if token_start >= len(sequence_ids) or token_end < 0:
                start_pos, end_pos = cls_index, cls_index
            elif not (
                offsets[token_start][0] <= start_char
                and offsets[token_end][1] >= end_char
            ):
                start_pos, end_pos = cls_index, cls_index
            else:
                s = token_start
                while s <= token_end and offsets[s][0] <= start_char:
                    s += 1
                start_pos = s - 1

                e = token_end
                while e >= token_start and offsets[e][1] >= end_char:
                    e -= 1
                end_pos = e + 1

            features.append(
                {
                    "input_ids": input_ids,
                    "attention_mask": attention_mask,
                    "start_positions": start_pos,
                    "end_positions": end_pos,
                }
            )
    return features


@torch.no_grad()
def evaluate_qa_model(
    model,
    tokenizer,
    eval_records: list[dict],
    device: torch.device,
    max_seq_length: int = 256,
    doc_stride: int = 64,
    n_best: int = 15,
    max_answer_len: int = 30,
) -> dict:
    model.eval()
    predictions: dict[str, str] = {}
    references: dict[str, list[str]] = {}

    for rec in eval_records:
        qid = str(rec["id"])
        references[qid] = list(rec["answers"]["text"])
        question = rec["question"].strip()
        context = rec["context"]

        tokenized = tokenizer(
            question,
            context,
            truncation="only_second",
            max_length=max_seq_length,
            stride=doc_stride,
            return_overflowing_tokens=True,
            return_offsets_mapping=True,
            padding="max_length",
            return_tensors="pt",
        )

        best_score = -1e9
        best_text = ""

        num_windows = tokenized["input_ids"].size(0)
        for win_idx in range(num_windows):
            input_ids = tokenized["input_ids"][win_idx : win_idx + 1].to(device)
            attention_mask = tokenized["attention_mask"][win_idx : win_idx + 1].to(device)
            outputs = model(input_ids=input_ids, attention_mask=attention_mask)
            start_logits = outputs.start_logits[0].cpu().numpy()
            end_logits = outputs.end_logits[0].cpu().numpy()
            offsets = tokenized["offset_mapping"][win_idx].tolist()
            sequence_ids = tokenized.sequence_ids(win_idx)

            start_indexes = np.argsort(start_logits)[-1 : -n_best - 1 : -1].tolist()
            end_indexes = np.argsort(end_logits)[-1 : -n_best - 1 : -1].tolist()

            for s_idx in start_indexes:
                if s_idx >= len(sequence_ids) or sequence_ids[s_idx] != 1:
                    continue
                for e_idx in end_indexes:
                    if e_idx >= len(sequence_ids) or sequence_ids[e_idx] != 1:
                        continue
                    if e_idx < s_idx or (e_idx - s_idx + 1) > max_answer_len:
                        continue
                    char_start = offsets[s_idx][0]
                    char_end = offsets[e_idx][1]
                    if char_end <= char_start:
                        continue
                    score = float(start_logits[s_idx] + end_logits[e_idx])
                    if score > best_score:
                        best_score = score
                        best_text = context[char_start:char_end]

        predictions[qid] = best_text

    return evaluate_squad_predictions(predictions, references)


def train_distilbert_qa(cfg: QATrainingConfig) -> dict:
    set_reproducible_seed(cfg.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    train_records = load_squad_jsonl(Path(cfg.train_file), cfg.max_train_samples)
    eval_records = load_squad_jsonl(Path(cfg.eval_file), cfg.max_eval_samples)
    if not train_records:
        raise ValueError(f"No training records found in {cfg.train_file}")

    source_model = cfg.resume_from_checkpoint or cfg.model_name
    tokenizer = AutoTokenizer.from_pretrained(source_model, use_fast=True)
    model = AutoModelForQuestionAnswering.from_pretrained(
        source_model, use_kernels=False
    )
    model.to(device)

    train_features = prepare_train_features(
        train_records, tokenizer, cfg.max_seq_length, cfg.doc_stride
    )
    train_loader = DataLoader(
        SquadTrainDataset(train_features),
        batch_size=cfg.batch_size,
        shuffle=True,
    )

    optimizer = torch.optim.AdamW(model.parameters(), lr=cfg.learning_rate, weight_decay=0.01)
    start_epoch = 0
    if cfg.resume_from_checkpoint:
        state_file = Path(cfg.resume_from_checkpoint) / "trainer_state.pt"
        if state_file.exists():
            state = torch.load(state_file, map_location=device)
            optimizer.load_state_dict(state["optimizer"])
            start_epoch = int(state.get("epoch", 0))

    ckpt_root = Path(cfg.checkpoint_dir)
    ckpt_root.mkdir(parents=True, exist_ok=True)
    out_root = Path(cfg.output_dir)
    out_root.mkdir(parents=True, exist_ok=True)

    epoch_losses: list[float] = []
    for epoch in range(start_epoch, cfg.epochs):
        model.train()
        total_loss = 0.0
        for batch in train_loader:
            optimizer.zero_grad()
            outputs = model(
                input_ids=batch["input_ids"].to(device),
                attention_mask=batch["attention_mask"].to(device),
                start_positions=batch["start_positions"].to(device),
                end_positions=batch["end_positions"].to(device),
            )
            loss = outputs.loss
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            total_loss += float(loss.item())

        avg_loss = round(total_loss / max(1, len(train_loader)), 4)
        epoch_losses.append(avg_loss)

        ckpt_path = ckpt_root / f"checkpoint-epoch-{epoch + 1}"
        ckpt_path.mkdir(parents=True, exist_ok=True)
        model.save_pretrained(ckpt_path)
        tokenizer.save_pretrained(ckpt_path)
        torch.save(
            {"epoch": epoch + 1, "optimizer": optimizer.state_dict()},
            ckpt_path / "trainer_state.pt",
        )
        print(f"Epoch {epoch + 1}/{cfg.epochs} | train_loss={avg_loss} | saved checkpoint: {ckpt_path}")

    metrics = evaluate_qa_model(
        model,
        tokenizer,
        eval_records,
        device=device,
        max_seq_length=cfg.max_seq_length,
        doc_stride=cfg.doc_stride,
    )

    model.save_pretrained(out_root)
    tokenizer.save_pretrained(out_root)

    config_out = {**asdict(cfg), "device": str(device), "train_features": len(train_features)}
    metrics_out = {
        **metrics,
        "epoch_losses": epoch_losses,
        "device": str(device),
        "model_base": cfg.model_name,
    }
    (out_root / "training_config.json").write_text(
        json.dumps(config_out, indent=2), encoding="utf-8"
    )
    (out_root / "eval_metrics.json").write_text(
        json.dumps(metrics_out, indent=2), encoding="utf-8"
    )
    print(f"Saved trained DistilBERT QA model to {out_root}. Metrics: {metrics_out}")
    return metrics_out
