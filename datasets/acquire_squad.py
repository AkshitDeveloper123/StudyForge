"""Reproducible SQuAD v1.1 dataset acquisition script for StudyForge.

Dataset: rajpurkar/squad (SQuAD v1.1)
License: CC BY-SA 4.0 (https://huggingface.co/datasets/rajpurkar/squad)
Access: Publicly accessible without gated access. Raw downloads stay local and are gitignored.
"""

import argparse
import json
from pathlib import Path
import random
from huggingface_hub import hf_hub_download
import pyarrow.parquet as pq


def acquire_squad(
    output_dir: Path,
    max_train_samples: int = 400,
    max_eval_samples: int = 100,
    seed: int = 42,
) -> dict:
    output_dir.mkdir(parents=True, exist_ok=True)
    rng = random.Random(seed)

    print("Downloading SQuAD v1.1 parquet splits from Hugging Face Hub (CC BY-SA 4.0)...")
    train_parquet = hf_hub_download(
        repo_id="rajpurkar/squad",
        filename="plain_text/train-00000-of-00001.parquet",
        repo_type="dataset",
    )
    val_parquet = hf_hub_download(
        repo_id="rajpurkar/squad",
        filename="plain_text/validation-00000-of-00001.parquet",
        repo_type="dataset",
    )

    def _export_split(parquet_path: str, limit: int, out_name: str) -> int:
        table = pq.read_table(parquet_path)
        rows = table.to_pylist()
        if limit > 0 and limit < len(rows):
            indices = rng.sample(range(len(rows)), limit)
            rows = [rows[i] for i in indices]

        out_path = output_dir / out_name
        written = 0
        with out_path.open("w", encoding="utf-8") as f:
            for r in rows:
                answers = r.get("answers") or {}
                texts = list(answers.get("text") or [])
                starts = [int(x) for x in (answers.get("answer_start") or [])]
                if not r.get("context") or not r.get("question") or not texts:
                    continue
                record = {
                    "id": str(r["id"]),
                    "title": str(r.get("title", "")),
                    "context": str(r["context"]),
                    "question": str(r["question"]),
                    "answers": {
                        "text": texts,
                        "answer_start": starts,
                    },
                }
                f.write(json.dumps(record, ensure_ascii=False) + "\n")
                written += 1
        return written

    train_count = _export_split(train_parquet, max_train_samples, "train.jsonl")
    val_count = _export_split(val_parquet, max_eval_samples, "validation.jsonl")

    manifest = {
        "dataset": "rajpurkar/squad",
        "license": "CC BY-SA 4.0",
        "seed": seed,
        "train_samples": train_count,
        "validation_samples": val_count,
    }
    (output_dir / "manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )
    print(f"Saved SQuAD subset to {output_dir}: {manifest}")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Acquire SQuAD v1.1 subset for DistilBERT QA")
    parser.add_argument("--output-dir", type=Path, default=Path("datasets/squad_subset"))
    parser.add_argument("--max-train-samples", type=int, default=400)
    parser.add_argument("--max-eval-samples", type=int, default=100)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    acquire_squad(args.output_dir, args.max_train_samples, args.max_eval_samples, args.seed)
