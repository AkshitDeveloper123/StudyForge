"""CLI entrypoint for training and evaluating DistilBERT on SQuAD."""

import argparse
from pathlib import Path
import sys

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.training.distilbert_qa import QATrainingConfig, train_distilbert_qa


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Fine-tune DistilBERT for extractive QA on SQuAD."
    )
    parser.add_argument("--model-name", default="distilbert-base-uncased")
    parser.add_argument("--train-file", default="datasets/squad_subset/train.jsonl")
    parser.add_argument("--eval-file", default="datasets/squad_subset/validation.jsonl")
    parser.add_argument("--output-dir", default="ai-service/models/distilbert-squad")
    parser.add_argument(
        "--checkpoint-dir", default="ai-service/checkpoints/distilbert-squad"
    )
    parser.add_argument("--max-seq-length", type=int, default=256)
    parser.add_argument("--doc-stride", type=int, default=64)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--learning-rate", type=float, default=3e-5)
    parser.add_argument("--max-train-samples", type=int, default=400)
    parser.add_argument("--max-eval-samples", type=int, default=100)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--resume-from-checkpoint", default=None)

    args = parser.parse_args()
    cfg = QATrainingConfig(
        model_name=args.model_name,
        train_file=args.train_file,
        eval_file=args.eval_file,
        output_dir=args.output_dir,
        checkpoint_dir=args.checkpoint_dir,
        max_seq_length=args.max_seq_length,
        doc_stride=args.doc_stride,
        batch_size=args.batch_size,
        epochs=args.epochs,
        learning_rate=args.learning_rate,
        max_train_samples=args.max_train_samples,
        max_eval_samples=args.max_eval_samples,
        seed=args.seed,
        resume_from_checkpoint=args.resume_from_checkpoint,
    )
    train_distilbert_qa(cfg)


if __name__ == "__main__":
    main()
