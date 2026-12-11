# StudyForge — Hybrid AI & Machine Learning Architecture

## 1. Hybrid AI Philosophy

StudyForge avoids claiming to train a frontier LLM from scratch while also refusing to be a superficial prompt wrapper. Instead, it combines **three distinct, complementary AI layers**:

1. **Hosted & Local Generative LLM Layer (`ai-service/app/llm/`)** — Configurable provider interface (Gemini API primary, OpenAI-compatible & Ollama optional) for conversational tutoring, notes, quizzes, flashcards, summarization, topic discovery, and natural-language recommendation phrasing.
2. **Document Intelligence & Retrieval Pipeline (`ai-service/app/document_processing/`, `ocr/`, `embeddings/`, `rag/`)** — PyMuPDF extraction, selective OCR fallback (`RapidOCR` / `Tesseract`), page-preserving chunking, SentenceTransformer embeddings, and ChromaDB retrieval with mandatory user/document isolation and verbatim citation grounding.
3. **Specialized ML & Explainable Adaptive Engines (`ai-service/app/training/`, `models/`, `adaptive_learning/`)** — Fine-tuned DistilBERT extractive QA on SQuAD (plus optional summarization fine-tuning), paired with an explainable SM-2 + heuristic mastery estimator grounded solely in real recorded student activity.

---

## 2. Hosted & Optional Local LLM Provider Layer

### Interface Contract

```python
class LLMProvider(Protocol):
    provider_name: str
    model_name: str
    is_local: bool

    async def generate(self, messages: list[ChatMessage], temperature: float = 0.3, max_tokens: int = 2048, response_format: str = "text") -> LLMResponse: ...
    def health_check(self) -> ProviderStatus: ...
```

### Supported Providers

| Provider | Env Variables | Notes |
| --- | --- | --- |
| **Gemini (Primary Hosted)** | `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-flash-lite-latest`), `LLM_TIMEOUT_SECONDS` | Reads API key strictly from environment. Implements request timeout and bounded exponential-backoff retry for transient `429`/`503` errors. |
| **OpenAI-Compatible (Optional Hosted)** | `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL` | Plugs in any standard `/v1/chat/completions` provider without modifying downstream modules. |
| **Ollama (Optional Local)** | `OLLAMA_BASE_URL` (default `http://localhost:11434`), `OLLAMA_MODEL` | Runs locally without sending uploaded documents off-device. Documented hardware constraints: 16 GB RAM CPU-only machines work best with quantized 3B–7B models (e.g. `llama3.2:3b` or `qwen2.5:3b`) at modest latency. |

### Missing Credentials & Honest Degradation
- If the active provider lacks credentials (e.g., `GEMINI_API_KEY` empty) or an Ollama endpoint is unreachable, the service raises `LLMNotConfiguredError` / `ProviderUnavailableError` mapped to HTTP `503` with machine-readable code `LLM_NOT_CONFIGURED` and setup guidance.
- StudyForge **never** returns fabricated AI answers disguised as LLM output when keys are missing.
- Non-generative subsystems (PDF upload, OCR, ChromaDB semantic retrieval, DistilBERT extractive QA once trained, SM-2 flashcard scheduling, mastery scoring, and file exports) remain operational without paid API keys.

---

## 3. Document Intelligence & RAG Pipeline

### Ingestion Steps
1. **Validation**: Node backend verifies PDF extension, MIME type, file size (`<= MAX_UPLOAD_MB`), and `%PDF-` magic header before saving under a UUID key.
2. **Metadata & Page Extraction**: PyMuPDF (`fitz`) opens the PDF page-by-page (`page_number` 1-indexed).
3. **Scanned-Page Detection & OCR**:
   - Pages with extracted text length `< OCR_MIN_CHARS_THRESHOLD` (e.g. `< 40` meaningful characters) and embedded images/graphics are routed to `OCRProvider`.
   - `OCRProvider` selects `TesseractOCRProvider` when configured/installed or `RapidOCRProvider` (`rapidocr-onnxruntime`) out of the box on Windows.
   - Each page records `extraction_method` (`pymupdf` or `ocr`).
4. **Page-Preserving Chunking**:
   - Text is split per page (never silently merging unrelated page boundaries without tracking exact page spans) using recursive character/paragraph boundaries (`chunk_size=900`, `chunk_overlap=150` configurable).
   - Metadata stored in both ChromaDB and MongoDB `DocumentChunk`: `user_id`, `document_id`, `document_title`, `page_number`, `chunk_index`, `extraction_method`.
5. **Embeddings & Vector Store**:
   - Embeddings generated via `sentence-transformers/all-MiniLM-L6-v2` (384-dim, fast CPU execution) with explicit fallback note if model download fails offline.
   - Vectors upserted into ChromaDB persistent collection (`CHROMA_PERSIST_DIR`).

### Retrieval & Grounding Rules
- Queries embed with the same model and filter strictly by `user_id` and selected `document_id`(s).
- Top-K results carry cosine similarity scores and exact `page_number` + `snippet`.
- Prompt templates instruct the LLM to separate:
  1. **From your documents (`[Document Title, p. X]`)** — strictly cited claims grounded in retrieved chunks.
  2. **General background** — clearly labeled external explanation/intuition when helpful.
  3. **Source gaps** — explicit admission when retrieved pages do not contain an answer; page numbers may never be invented.

---

## 4. Dual Teaching Modes & Module Prompts

### Direct Teaching Mode
- Explains from first principles, defines symbols/equations, provides concrete examples/analogies, and supports style modifiers (`simple`, `detailed`, `exam_oriented`, `step_by_step_derivation`, `examples_analogies`).

### Socratic Teaching Mode
- Never immediately dumps the final answer unless the learner explicitly asks to reveal after trying.
- Inspects conversational context to diagnose the student's current reasoning/misconceptions, offers calibrated hints, asks one focused guiding question at a time, and adapts difficulty based on the learner's response.

### Hierarchical Summarization & Structured Generation
- Long documents exceeding context limits are summarized hierarchically: chunk/section summaries -> intermediate synthesis -> cohesive document summary with an explicit `coverageNotice` indicating pages/sections covered.
- Notes, Quizzes, Flashcards, and Topic Graphs request structured JSON output validated with Pydantic schemas before persisting in MongoDB.

---

## 5. Specialized ML Training & Evaluation

### A. Required Model: DistilBERT Extractive Question Answering (SQuAD)
- **Dataset**: `rajpurkar/squad` (SQuAD v1.1, CC BY-SA 4.0) acquired programmatically via Hugging Face `datasets` (`ai-service/scripts/acquire_datasets.py`), respecting license terms and never committing raw dataset blobs to Git.
- **Model**: `distilbert-base-uncased` fine-tuned with `AutoModelForQuestionAnswering`.
- **Hardware-Aware Configuration**:
  - Auto-detects CUDA vs CPU (`torch.cuda.is_available()`).
  - Default lightweight Windows CPU profile: `max_train_samples=1000`, `max_eval_samples=200`, `batch_size=4`, `epochs=2`, `max_seq_length=256`, `doc_stride=64`, `seed=42`.
  - Configurable full/larger profile + Google Colab notebook (`ai-service/notebooks/train_distilbert_squad.ipynb`) for full 87k-sample GPU training.
- **Checkpointing & Evaluation**:
  - Supports periodic checkpoints and `--resume-from-checkpoint`.
  - Computes official SQuAD **Exact Match (EM)** and **token-level F1** (lowercase, punctuation/article normalization) and writes `metrics.json` + `training_config.json`.
- **Inference Integration**:
  - Exposed via `POST /ml/qa/predict` (`question`, `context` or retrieved document chunks) returning `{ answer, score, start, end, model_id, checkpoint_source }`.
  - Clearly labeled in the StudyForge UI as **Extractive QA (DistilBERT)** — a fast span-extraction tool complementing (never replacing) the generative AI Tutor.

### B. Optional Model: Summarization Fine-Tuning
- Separate optional pipeline (`ai-service/app/training/train_summarizer.py`) targeting `t5-small` or `sshleifer/distilbart-cnn-6-6` on `abisee/cnn_dailymail` (or compatible public subset), evaluating **ROUGE-1 / ROUGE-2 / ROUGE-L** with Colab support. Completely optional so core StudyForge runs without it.

---

## 6. Adaptive Learning & Spaced Repetition

### Smart Flashcards (SM-2 Variant)
- Recall ratings (`0` = blackout, `1` = wrong, `2` = hard recall, `3` = good, `4` = easy, `5` = instant) update `repetitions`, `intervalDays`, `easeFactor` (`>= 1.3`), `status` (`needs_revision` / `uncertain` / `known`), and `dueAt`.

### Explainable Topic Mastery (`heuristic_explainable_v1`)
- No synthetic student data is ever generated or passed off as trained ML.
- Mastery score $M \in [0, 1]$ per `(userId, topicName)` combines real observed evidence:
  - Difficulty-weighted quiz accuracy (`easy=0.8`, `medium=1.0`, `hard=1.25`).
  - Flashcard recall ratio across reviews.
  - Recency decay factor ($\exp(-\Delta t / \tau)$) reducing effective confidence/retention as days pass without review.
  - Repeated-mistake penalty when consecutive wrong answers occur on the same topic.
- Confidence (`low` if `< 3` interactions, `medium` if `3–7`, `high` if `>= 8`) prevents overstated mastery claims.
- Every recommendation returns structured, inspectable `reasons[]` (e.g., `"Quiz accuracy is 42% across 5 attempts"`, `"Last practiced 9 days ago"`, `"4 overdue flashcards due for review"`).
- Future ML extension path is documented cleanly for use only after real consented learner histories accumulate.

---

## 7. Voice Learning Architecture

- **Frontend Adapter Interfaces**: `SpeechToTextAdapter` and `TextToSpeechAdapter` decouple UI controls from speech engine implementation (`WebSpeechSTTAdapter`, `WebSpeechTTSAdapter`, plus future local/Whisper or external adapters).
- **Safety & UX**:
  - Push-to-talk / explicit start-stop button only; zero background recording.
  - Live visible recording indicator (`Listening...` + waveform/badge).
  - Transcript placed into editable composer so the learner can inspect and fix words before sending to the standard RAG Tutor API.
  - Chunked TTS sentence queue supporting play, pause, resume, stop, and speed adjustments.
  - Clear UI disclosure whenever browser speech services send audio to vendor cloud servers (e.g., Chrome/Edge Web Speech recognition), plus immediate text fallback on unsupported browsers.
