# StudyForge — AI-Powered Learning Ecosystem

StudyForge transforms uploaded educational PDFs into a connected interactive learning workspace featuring document-grounded **Direct & Socratic AI Tutoring**, structured **Notes**, **Hierarchical Summaries**, multi-format **Quizzes**, **SM-2 Flashcards**, **Knowledge Concept Maps**, **Explainable Mastery Analytics**, **Voice Learning (STT/TTS)**, **Specialized DistilBERT Extractive QA**, and multi-format **Exports (PDF, DOCX, CSV, JSON)**.

---

## System Architecture

```mermaid
flowchart LR
    FE["Frontend (React + Vite + Tailwind :5173)"] -->|"REST API (JWT)"| BE["Backend API (Node + Express + TS :4000)"]
    BE -->|"Mongoose ODM"| MDB[("MongoDB / In-Memory Dev DB")]
    BE -->|"x-internal-token"| AI["AI/ML Service (Python + FastAPI :8000)"]
    AI -->|"Per-user Vector Filter"| VDB[("ChromaDB Persistent Store")]
    AI -->|"PyMuPDF + RapidOCR / Tesseract"| PDF["PDF & OCR Pipeline"]
    AI -->|"DistilBERT SQuAD / Optional T5"| ML["Local PyTorch Inference"]
    AI -->|"Provider Interface"| LLM["Gemini (Primary) / OpenAI-Compatible / Ollama (Local)"]
```

- **Frontend (`frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, `pdfjs-dist` interactive PDF text-layer reader, Recharts analytics, Web Speech STT/TTS voice controls.
- **Backend (`backend/`)**: Node.js, Express, TypeScript, Mongoose, Zod request validation, JWT auth, `bcryptjs` hashing, `helmet`, rate limiting, `%PDF-` magic-header & upload path sanitization, user-scoped ownership enforcement.
- **AI / ML Service (`ai-service/`)**: Python 3.14, FastAPI, PyMuPDF (`fitz`), pluggable OCR (`RapidOCR` ONNX + optional `Tesseract`), `sentence-transformers/all-MiniLM-L6-v2` embeddings (with Hugging Face Transformers mean-pooling fallback), ChromaDB vector isolation, hosted/local LLM router, `heuristic_explainable_v1` adaptive mastery engine, SM-2 scheduler, DistilBERT SQuAD trainer/evaluator/inference, and `ReportLab` / `python-docx` / CSV / JSON exporters.

---

## Product Modules & Routes

| Module / Route | Key Capabilities |
| --- | --- |
| **Dashboard** (`/dashboard`) | Live mastery KPIs, weak-topic priorities, due SM-2 review counter, explainable recommendations |
| **Document Library** (`/documents`) | Validated PDF upload, real-time indexing progress, optional `DEMO` badge workspace samples, cascade/non-cascade deletion |
| **PDF Reader Workspace** (`/documents/:id`) | Page navigation, zoom, PDF keyword search, selectable text layer, **passage actions** (`explain`, `summarize`, `examples`, `quiz`), embedded **AI Tutor**, and **DistilBERT QA** span extraction |
| **AI Tutor** (`/tutor`) | **Direct Teaching Mode** vs **Socratic Teaching Mode**, style toggles (`simple`, `detailed`, `exam`, `step-by-step`), multi-document RAG citations with source page links, strict separation of document facts vs general knowledge |
| **Notes & Summaries** (`/notes`) | Structured concept notes with section-level regeneration, editable Markdown blocks, multi-depth hierarchical summaries (`brief`, `detailed`, `exam`), TTS read-aloud & exports |
| **Quiz Generator & Runner** (`/quizzes`) | 7 question types (`mcq`, `true_false`, `short_answer`, `fill_blank`, `concept_explanation`, `problem_solving`, `case_study`), pre-submission hidden answers, difficulty & topic breakdowns |
| **Flashcards (SM-2)** (`/flashcards`) | Collection manager, interactive flip/typing/matching practice, spaced-repetition quality ratings (`0–5`), due card queue |
| **Knowledge Map** (`/knowledge-map`) | Interactive SVG concept graph distinguishing **Document-Verified (`explicit`)** links from **AI-Suggested (`inferred`)** relationships, side-panel definitions & prerequisites |
| **Progress & Adaptive Engine** (`/progress`) | Recharts topic mastery radar & study time trends, explainable mastery/confidence scores with `reasons[]` evidence chains |
| **Settings & Privacy** (`/settings`) | Default teaching mode, LLM provider selector (`Gemini`, `OpenAI`, `Ollama`), `allowHostedAiProcessing` consent toggle, voice TTS rate, live AI diagnostics, explicit `[DEMO]` seed/clear toggle |

---

## Hybrid AI & Specialized ML

StudyForge never fabricates AI answers when credentials are unavailable: missing hosted keys return structured `503 LLM_NOT_CONFIGURED` responses with clear setup instructions.

### 1. Configurable LLM Providers (`ai-service/app/llm/`)
- **Gemini (`LLM_PROVIDER=gemini`)** — Primary hosted provider (`GEMINI_API_KEY`, configurable `GEMINI_MODEL`, timeout & bounded retry).
- **OpenAI-Compatible (`LLM_PROVIDER=openai`)** — Any OpenAI-compatible chat completions endpoint (`OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`).
- **Ollama Local (`LLM_PROVIDER=ollama`)** — Offline/private inference via `OLLAMA_BASE_URL` (e.g. `llama3.2:3b`).

### 2. DistilBERT Extractive QA (`distilbert-base-uncased` on SQuAD v1.1)
Trained, evaluated, checkpointed, and served via `POST /api/v1/ml/extractive-qa` and `GET /api/v1/ml/qa-status`.

**Measured local CPU baseline run** (`ai-service/models/distilbert-squad/eval_metrics.json`, `training_config.json`):
- **Dataset**: SQuAD v1.1 (`rajpurkar/squad`, CC BY-SA 4.0) — `120` training samples (`165` sliding-window features) / `30` validation samples
- **Hyperparameters**: `max_seq_length=192`, `doc_stride=64`, `batch_size=4`, `epochs=2`, `learning_rate=3e-5`, `seed=42`, `device=cpu`
- **Epoch Losses**: `4.6296` (Epoch 1) → `3.3727` (Epoch 2)
- **Measured Evaluation**: **Exact Match (`exact_match`) = `3.33%`**, **Token F1 (`f1`) = `6.47%`**
- **Full GPU Training**: Use `ai-service/notebooks/train_distilbert_squad.ipynb` on Google Colab (T4/A100 GPU) for full SQuAD fine-tuning, and copy the resulting weights into `ai-service/models/distilbert-squad/`.

> Also includes an optional `t5-small` CNN/DailyMail summarization training/ROUGE pipeline (`datasets/acquire_summarization.py`, `ai-service/scripts/train_summarizer.py`, `ai-service/notebooks/train_summarizer.ipynb`) that is not required for core StudyForge functionality.

### 3. Adaptive Learning (`heuristic_explainable_v1`)
Computes transparent per-topic mastery and confidence from difficulty-weighted quiz accuracy, attempt count, repeated-mistake penalties, exponential recency decay, and flashcard recall, attaching human-readable `reasons[]`. **No synthetic student histories are generated or used for ML training.**

---

## Quick Start (Windows 11 PowerShell & Docker)

### Option A: Windows 11 PowerShell Local Development

1. **Copy environment configuration**:
   ```powershell
   copy .env.example .env
   ```
   Optional: add `GEMINI_API_KEY` in `.env` (or switch `LLM_PROVIDER=ollama` for local models).

2. **Install dependencies**:
   ```powershell
   # AI Service Python virtual environment (Windows Store py.exe alias may require full python.exe path)
   & "$env:LOCALAPPDATA\Python\pythoncore-3.14-64\python.exe" -m venv ai-service\.venv
   .\ai-service\.venv\Scripts\python.exe -m pip install -r ai-service\requirements.txt

   # Backend & Frontend
   npm --prefix backend install
   npm --prefix frontend install
   ```

3. **Start all services**:
   ```powershell
   # Pass -UseInMemoryMongo if local MongoDB / Docker is not running
   powershell -ExecutionPolicy Bypass -File .\infrastructure\start-dev.ps1 -UseInMemoryMongo
   ```
   Open **http://localhost:5173** (Frontend), with Backend on **:4000** and AI Service on **:8000**.

4. **Stop all dev services**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\infrastructure\stop-dev.ps1
   ```

### Option B: Docker Compose

When Docker Desktop / Docker Engine is available:
```powershell
copy .env.example .env
# Edit .env with strong JWT_SECRET, INTERNAL_SERVICE_TOKEN, and optional GEMINI_API_KEY
docker compose up --build -d
```

---

## Demo Workspace Mode

Inside **Settings** (`/settings`), click **Load Sample Demo Workspace** (`POST /api/v1/settings/demo-seed`) to insert explicitly badged `[DEMO]` sample study documents, notes, summaries, quizzes, flashcards, topics, and mastery progress. Click **Clear Demo Data** (`DELETE /api/v1/settings/demo-seed`) at any time to remove only `isDemoData: true` records without touching real uploads.

---

## Automated Testing

```powershell
# 1. AI Service unit & integration tests
.\ai-service\.venv\Scripts\python.exe -m pytest -c ai-service\pytest.ini ai-service\tests -v

# 2. Backend TypeScript check, build & Vitest suite (uses in-memory MongoDB x64 binary in tests)
npm --prefix backend run typecheck
npm --prefix backend run build
npm --prefix backend test

# 3. Frontend TypeScript check, Vitest suite & Vite production build
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build

# 4. Full-stack Playwright E2E test (launches live AI Service + Backend + Frontend Preview)
powershell -ExecutionPolicy Bypass -File .\e2e\run-e2e.ps1
```

---

## Documentation Index

- [Project Plan](docs/PROJECT_PLAN.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [AI, RAG & ML Architecture](docs/AI_ARCHITECTURE.md)
- [Security & Privacy](docs/SECURITY_AND_PRIVACY.md)
- [REST API Reference](docs/API_REFERENCE.md)
- [Model Training & Evaluation Guide](docs/MODEL_TRAINING.md)
- [Deployment & Troubleshooting Guide](docs/DEPLOYMENT_AND_TROUBLESHOOTING.md)
- [Implementation Status Matrix](docs/IMPLEMENTATION_STATUS.md)
- [Contributing & Extension Guide](CONTRIBUTING.md)

---

## Current Environment Notes & Limitations

- **CPU-only Baseline Model**: On this host's CPU-only environment, the shipped DistilBERT checkpoint reflects a reproducible 120-sample / 2-epoch run (`EM=3.33%`, `F1=6.47%`); full-accuracy weights require running the included Colab GPU notebook.
- **Credentials & Local Host Environment**: `GEMINI_API_KEY` is intentionally unset in `.env.example`, and this development host lacked a local Docker daemon, standalone `mongod`, and `tesseract.exe`, which were resolved cleanly via `USE_IN_MEMORY_MONGO=true`, `RapidOCR`, and Rollup WASM overrides in `package.json`. Docker Compose files are complete and ready to build on any host with Docker Engine installed.
- **Voice Input/Output**: Uses browser-native Web Speech APIs (`SpeechRecognition` / `speechSynthesis`); speech-to-text microphone support depends on Chromium/Edge browser availability and microphone permissions.
