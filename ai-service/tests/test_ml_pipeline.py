import json
from pathlib import Path
from fastapi.testclient import TestClient
from app.api.ml import get_qa_engine
from app.core.config import get_settings
from app.evaluation.squad_metrics import (
    compute_exact_match,
    compute_f1,
    evaluate_squad_predictions,
)
from app.main import create_app
from app.training.distilbert_qa import QATrainingConfig, train_distilbert_qa
from app.training.summarizer import compute_rouge_scores


def test_squad_em_and_f1_metrics():
    assert compute_exact_match("The Mitochondria!", ["mitochondria"]) == 1.0
    assert compute_f1("blue green algae", ["green algae"]) > 0.7

    res = evaluate_squad_predictions(
        predictions={"1": "ATP synthase", "2": "wrong"},
        references={"1": ["ATP synthase"], "2": ["Calvin cycle"]},
    )
    assert res["exact_match"] == 50.0
    assert res["f1"] == 50.0
    assert res["num_examples"] == 2


def test_rouge_metrics_helper():
    scores = compute_rouge_scores(
        ["Photosynthesis converts light energy into glucose."],
        ["Photosynthesis converts sunlight energy into glucose."],
    )
    assert scores["rouge1"] > 60.0
    assert scores["num_examples"] == 1


def test_ml_endpoint_reports_untrained_honestly(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("DISTILBERT_QA_MODEL_DIR", str(tmp_path / "missing_model"))
    get_settings.cache_clear()
    get_qa_engine.cache_clear()

    client = TestClient(create_app())
    status_res = client.get("/ml/qa/status")
    assert status_res.status_code == 200
    assert status_res.json()["ready"] is False

    pred_res = client.post(
        "/ml/qa/predict",
        json={"question": "What is ATP?", "context": "ATP stores cellular energy."},
    )
    assert pred_res.status_code == 503
    assert pred_res.json()["detail"]["code"] == "MODEL_NOT_TRAINED"

    get_settings.cache_clear()
    get_qa_engine.cache_clear()


def test_tiny_distilbert_training_resume_and_inference(tmp_path: Path, monkeypatch):
    # Tiny 2-sample smoke test verifying tokenization, checkpointing, resume, EM/F1 & inference
    train_file = tmp_path / "train.jsonl"
    eval_file = tmp_path / "eval.jsonl"
    sample_records = [
        {
            "id": "q1",
            "title": "Biology",
            "context": "Mitochondria generate most of the cell's supply of adenosine triphosphate (ATP).",
            "question": "What do mitochondria generate?",
            "answers": {"text": ["adenosine triphosphate"], "answer_start": [51]},
        },
        {
            "id": "q2",
            "title": "Physics",
            "context": "Isaac Newton formulated the three laws of motion in 1687.",
            "question": "When did Isaac Newton formulate the laws of motion?",
            "answers": {"text": ["1687"], "answer_start": [52]},
        },
    ]
    with train_file.open("w", encoding="utf-8") as f:
        for r in sample_records:
            f.write(json.dumps(r) + "\n")
    with eval_file.open("w", encoding="utf-8") as f:
        for r in sample_records:
            f.write(json.dumps(r) + "\n")

    out_dir = tmp_path / "model_out"
    ckpt_dir = tmp_path / "ckpts"

    cfg = QATrainingConfig(
        model_name="distilbert-base-uncased",
        train_file=str(train_file),
        eval_file=str(eval_file),
        output_dir=str(out_dir),
        checkpoint_dir=str(ckpt_dir),
        max_seq_length=96,
        doc_stride=32,
        batch_size=2,
        epochs=1,
        max_train_samples=2,
        max_eval_samples=2,
    )
    metrics = train_distilbert_qa(cfg)
    assert (ckpt_dir / "checkpoint-epoch-1" / "trainer_state.pt").exists()
    assert (out_dir / "eval_metrics.json").exists()
    assert "exact_match" in metrics and "f1" in metrics

    # Resume from epoch-1 checkpoint for epoch 2
    resumed_cfg = QATrainingConfig(
        model_name="distilbert-base-uncased",
        train_file=str(train_file),
        eval_file=str(eval_file),
        output_dir=str(out_dir),
        checkpoint_dir=str(ckpt_dir),
        max_seq_length=96,
        doc_stride=32,
        batch_size=2,
        epochs=2,
        resume_from_checkpoint=str(ckpt_dir / "checkpoint-epoch-1"),
    )
    train_distilbert_qa(resumed_cfg)
    assert (ckpt_dir / "checkpoint-epoch-2" / "trainer_state.pt").exists()

    monkeypatch.setenv("DISTILBERT_QA_MODEL_DIR", str(out_dir))
    get_settings.cache_clear()
    get_qa_engine.cache_clear()
    client = TestClient(create_app())
    pred_res = client.post(
        "/ml/qa/predict",
        json={
            "question": "When did Newton formulate the laws?",
            "context": "Isaac Newton formulated the three laws of motion in 1687.",
        },
    )
    assert pred_res.status_code == 200
    assert "answer" in pred_res.json()

    get_settings.cache_clear()
    get_qa_engine.cache_clear()
