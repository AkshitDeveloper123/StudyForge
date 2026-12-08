"""Optional CLI entrypoint for fine-tuning a seq2seq summarizer."""

import argparse
from pathlib import Path
import sys

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.training.summarizer import SummarizerTrainingConfig, train_summarizer


def main() -> None:
    parser = argparse.ArgumentParser(description="Optional summarization fine-tuning pipeline")
    parser.add_argument("--model-name", default="t5-small")
    parser.add_argument("--train-file", default="datasets/summarization_subset/train.jsonl")
    parser.add_argument("--eval-file", default="datasets/summarization_subset/validation.jsonl")
    parser.add_argument("--output-dir", default="ai-service/models/summarizer")
    parser.add_argument("--epochs", type=int, default=1)
    parser.add_argument("--batch-size", type=int, default=2)
    parser.add_argument("--max-train-samples", type=int, default=100)
    parser.add_argument("--max-eval-samples", type=int, default=30)
    args = parser.parse_args()

    cfg = SummarizerTrainingConfig(
        model_name=args.model_name,
        train_file=args.train_file,
        eval_file=args.eval_file,
        output_dir=args.output_dir,
        epochs=args.epochs,
        batch_size=args.batch_size,
        max_train_samples=args.max_train_samples,
        max_eval_samples=args.max_eval_samples,
    )
    print(train_summarizer(cfg))


if __name__ == "__main__":
    main()
