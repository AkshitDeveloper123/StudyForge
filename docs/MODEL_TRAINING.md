# StudyForge — Model Training, Datasets & Evaluation Guide

StudyForge includes reproducible ML training and evaluation pipelines alongside its configurable LLM layer.

---

## 1. Required Model: DistilBERT Extractive QA (`distilbert-base-uncased` on SQuAD v1.1)

### Dataset & Licensing
- **Source**: `rajpurkar/squad` (SQuAD v1.1) via Hugging Face Hub Parquet splits (`plain_text/train-00000-of-00001.parquet` and `plain_text/validation-00000-of-00001.parquet`).
- **License**: CC BY-SA 4.0.
- **Storage rule**: Raw downloads and generated JSONL subsets stay local in `datasets/squad_subset/` (excluded in `.gitignore`).

### Step 1: Acquire Subset
```powershell
.\ai-service\.venv\Scripts\python.exe datasets\acquire_squad.py `
  --max-train-samples 400 `
  --max-eval-samples 100 `
  --output-dir datasets\squad_subset
```

### Step 2: Train & Evaluate
```powershell
.\ai-service\.venv\Scripts\python.exe ai-service\scripts\train_distilbert_qa.py `
  --train-file datasets\squad_subset\train.jsonl `
  --eval-file datasets\squad_subset\validation.jsonl `
  --output-dir ai-service\models\distilbert-squad `
  --checkpoint-dir ai-service\checkpoints\distilbert-squad `
  --epochs 2 --batch-size 4 --max-seq-length 256 --doc-stride 64
```

To resume training from an epoch checkpoint:
```powershell
.\ai-service\.venv\Scripts\python.exe ai-service\scripts\train_distilbert_qa.py `
  --epochs 3 `
  --resume-from-checkpoint ai-service\checkpoints\distilbert-squad\checkpoint-epoch-2
```

### Measured Local CPU Experiment Results
Measured on this host (`Snapdragon X Oryon CPU`, CPU-only PyTorch `2.15.0+cpu`, `seed=42`):
- **Training subset**: 120 SQuAD training QA pairs (165 tokenized sliding-window features)
- **Evaluation subset**: 30 SQuAD validation QA pairs
- **Hyperparameters**: `batch_size=4`, `epochs=2`, `max_seq_length=192`, `doc_stride=64`, `lr=3e-5`
- **Epoch train loss**: `4.6296` (Epoch 1) -> `3.3727` (Epoch 2)
- **Measured Exact Match (EM)**: `3.33%`
- **Measured Token F1**: `6.47%`

> Because the newly attached `qa_outputs` span head starts from random weights and CPU training was bounded to 120 examples / 2 epochs, accuracy is strictly baseline-level. Use the GPU Colab notebook below for full SQuAD fine-tuning.

### Google Colab GPU Workflow
Open `ai-service/notebooks/train_distilbert_squad.ipynb` in Google Colab (T4/A100 GPU) to acquire and fine-tune larger SQuAD splits (`12,000+` or full `87k` training samples, `batch_size=16`, `max_seq_length=384`, `epochs=3`), then copy the exported `ai-service/models/distilbert-squad/` directory locally.

---

## 2. Optional Pipeline: Summarization Fine-Tuning (`t5-small` on CNN/DailyMail)

This pipeline is strictly optional and not required for StudyForge's core RAG/LLM summarization.

```powershell
# Acquire optional subset (abisee/cnn_dailymail v3.0.0)
.\ai-service\.venv\Scripts\python.exe datasets\acquire_summarization.py `
  --max-train-samples 200 --max-eval-samples 50

# Train & evaluate ROUGE-1 / ROUGE-2 / ROUGE-L
.\ai-service\.venv\Scripts\python.exe ai-service\scripts\train_summarizer.py `
  --epochs 1 --batch-size 2 --max-train-samples 100 --max-eval-samples 30
```
Colab workflow: `ai-service/notebooks/train_summarizer.ipynb`.

---

## 3. Adaptive Learning Model Policy

StudyForge uses `heuristic_explainable_v1` (difficulty-weighted quiz accuracy, repeated-mistake penalties, exponential recency decay, flashcard recall, and explicit evidence `reasons[]`) paired with SM-2 flashcard scheduling. **No synthetic student histories are fabricated or used for ML training.**
