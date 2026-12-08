"""Optional summarization acquisition script (abisee/cnn_dailymail 3.0.0)."""

import argparse
import json
from pathlib import Path
import random
from huggingface_hub import hf_hub_download
import pyarrow.parquet as pq


def acquire_cnn_dailymail(
    output_dir: Path,
    max_train_samples: int = 200,
    max_eval_samples: int = 50,
    seed: int = 42,
) -> dict:
    output_dir.mkdir(parents=True, exist_ok=True)
    rng = random.Random(seed)

    train_pq = hf_hub_download(
        repo_id="abisee/cnn_dailymail",
        filename="3.0.0/train-00000-of-00003.parquet",
        repo_type="dataset",
    )
    val_pq = hf_hub_download(
        repo_id="abisee/cnn_dailymail",
        filename="3.0.0/validation-00000-of-00001.parquet",
        repo_type="dataset",
    )

    def _export(pq_path: str, limit: int, out_name: str) -> int:
        rows = pq.read_table(pq_path).to_pylist()
        if limit > 0 and limit < len(rows):
            rows = [rows[i] for i in rng.sample(range(len(rows)), limit)]
        written = 0
        with (output_dir / out_name).open("w", encoding="utf-8") as f:
            for r in rows:
                if r.get("article") and r.get("highlights"):
                    f.write(
                        json.dumps(
                            {
                                "id": str(r.get("id", written)),
                                "article": str(r["article"]),
                                "highlights": str(r["highlights"]),
                            },
                            ensure_ascii=False,
                        )
                        + "\n"
                    )
                    written += 1
        return written

    t_cnt = _export(train_pq, max_train_samples, "train.jsonl")
    v_cnt = _export(val_pq, max_eval_samples, "validation.jsonl")
    manifest = {
        "dataset": "abisee/cnn_dailymail",
        "version": "3.0.0",
        "train_samples": t_cnt,
        "validation_samples": v_cnt,
    }
    (output_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", type=Path, default=Path("datasets/summarization_subset"))
    parser.add_argument("--max-train-samples", type=int, default=200)
    parser.add_argument("--max-eval-samples", type=int, default=50)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    print(acquire_cnn_dailymail(args.output_dir, args.max_train_samples, args.max_eval_samples, args.seed))
