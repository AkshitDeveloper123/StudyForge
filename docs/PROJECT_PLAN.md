# StudyForge — Project Plan & Engineering Roadmap

## 1. Product Vision

**StudyForge** is an AI-powered learning workspace that turns user-uploaded educational PDFs into an integrated, document-grounded learning ecosystem. Rather than wrapping a single chat box around a prompt, StudyForge unifies:

- **Document Intelligence & Interactive Reader**: PDF ingestion with page preservation, selective OCR for scanned pages, semantic chunk indexing in ChromaDB, and a split-screen reader with inline citations and paragraph-level AI actions.
- **Dual-Mode AI Tutor**: Conversational RAG tutor supporting both **Direct Teaching Mode** (fundamentals, derivations, analogies, examples) and **Socratic Teaching Mode** (guided questioning, misconception diagnosis, adaptive hints), plus **Extractive QA** backed by our own fine-tuned DistilBERT model.
- **Connected Learning Modules**: Notes Generator, Hierarchical Summarizer, Interactive Quiz Generator, SM-2 Smart Flashcards, Topic Explorer & Knowledge Map, Explainable Progress & Revision Intelligence, Voice Learning (STT/TTS), and Export Center (PDF, DOCX, CSV, JSON).

---

## 2. Phase 0 Environment Audit (Measured)

All hardware and toolchain checks below were directly observed in the target Windows development environment on `2026-12-08`.

| Component | Measured Result | Engineering Impact & Mitigation |
| --- | --- | --- |
| **Operating System** | Windows 11 (`Microsoft Windows NT 10.0.26200.0`), ARM64 host | Windows-first PowerShell scripts and instructions; avoid Bash-only assumptions. |
| **CPU** | `Snapdragon(R) X - X126100 - Qualcomm(R) Oryon(TM) CPU` (8 logical cores) | Native ARM64 Node; x64 Python runs via Windows Prism emulation. |
| **GPU / CUDA** | No NVIDIA CUDA GPU (`nvidia-smi` unavailable; integrated Qualcomm GPU only) | Local ML training/inference runs on CPU; Google Colab notebooks/scripts provided for GPU acceleration. |
| **RAM** | 15.6 GB total (~2.15 GB free at audit snapshot) | Use memory-conservative ML defaults (`batch_size=4`, `max_length=256`, lazy model loading) and avoid redundant resident daemons. |
| **Disk Space** | 952.72 GB total on `C:\`, 786.54 GB free | Ample space for virtualenvs, ChromaDB, Playwright, and compact ML checkpoints. |
| **Node.js & npm** | Node `v24.19.0` (`arm64 win32`), npm `11.17.0` | Modern LTS/Current Node available natively for backend TypeScript and Vite frontend. |
| **Python** | Python `3.14.7` (`AMD64` via `AppData\Local\Python\pythoncore-3.14-64\python.exe`); `uv` also present | Store `py.exe` alias may fail inside sandboxed shells; invoke direct binary or `.venv\Scripts\python.exe`. Verify ML wheel availability for Python 3.14 (with Python 3.12 via `uv` as fallback if any C-extension lacks 3.14 wheels). |
| **Git** | `2.55.0.windows.5` (workspace not yet initialized as git repo) | Initialize cleanly when appropriate; keep `.gitignore` strict against `.env`, uploads, Chroma, datasets, checkpoints. |
| **Docker** | Not installed (`docker` command absent) | Maintain `docker-compose.yml` + Dockerfiles for containerized setups while keeping native PowerShell startup primary. |
| **MongoDB** | No local `mongod` / `mongosh` installed | Support standard `MONGODB_URI` (Docker / local MongoDB Community Server) plus an explicit dev/test `mongodb-memory-server` option for zero-dependency verification. |
| **OCR Engine** | No system `tesseract` binary installed; `rapidocr-onnxruntime 1.2.3` + `pymupdf 2.2` verified in Python env | Implement pluggable `OCRProvider` supporting both `TesseractOCRProvider` (when binary present / Docker) and `RapidOCRProvider` (pure Python + ONNX Runtime out of the box on Windows). |
| **Playwright** | Cached Chromium (`chromium-1255`) found in `%LOCALAPPDATA%\ms-playwright` | Ready for Phase 7 end-to-end tests. |
| **LLM Credentials** | `GEMINI_API_KEY` not set | App starts cleanly without paid keys; missing key triggers clear `LLM_NOT_CONFIGURED` guidance instead of fabricated output. |

---

## 3. Existing Repository Assessment

Before Phase 0 documentation, the workspace contained four starter files:
- `.env.example` — Root configuration template (Backend port 4000, AI Service port 8000, Frontend Vite 5173, Gemini defaults).
- `.gitignore` — Excludes `node_modules/`, `.venv/`, `.env`, `uploads/`, `data/`, `datasets/*`, `checkpoints/`, `chroma/`, `*.pt`, `*.bin`, `*.safetensors`.
- `docker-compose.yml` — Baseline `mongo:7` service definition.
- `README.md` — Initial quick-start outline referencing Phase 0/1 structure.

These files are preserved and will be extended incrementally as phases progress.

---

## 4. Phased Implementation Roadmap

### Phase 0 — Inspection and Planning (Current)
- Inspect environment, hardware constraints, installed tools, and existing workspace files.
- Produce `PROJECT_PLAN.md`, `ARCHITECTURE.md`, `AI_ARCHITECTURE.md`, `SECURITY_AND_PRIVACY.md`, and `IMPLEMENTATION_STATUS.md`.
- **Gate**: Architecture, schemas, risks, and Phase 1 setup plan reviewed and consistent.

### Phase 1 — Application Foundation
- Scaffold `frontend/` (React + TypeScript + Vite + Tailwind CSS + React Router + TanStack Query + Design System shell), `backend/` (Express + TypeScript + Mongoose + Auth + Zod validation), and `ai-service/` (FastAPI + Pydantic + health/config).
- Establish MongoDB connection (supporting standard `MONGODB_URI` and optional dev/test memory-server harness), JWT authentication, user isolation middleware, base navigation across all 9 modules, Dockerfiles/Compose updates, and Windows PowerShell helper scripts.
- **Gate**: Backend, AI service, and Frontend start, connect, authenticate a user, and pass Phase 1 unit/integration smoke tests.

### Phase 2 — Document Intelligence & RAG Pipeline
- Implement PDF upload validation (`%PDF-` magic bytes, size limit, user storage isolation), `ProcessingJob` lifecycle, PyMuPDF text extraction, scanned-page detection, pluggable OCR (`RapidOCR` / `Tesseract`), page-preserving chunking, `SentenceTransformer` embeddings, ChromaDB storage (`user_id` + `document_id` filtering), and semantic/multi-doc retrieval with citation metadata.
- Build interactive PDF Document Reader workspace (page nav, zoom, search, text selection).
- **Gate**: Upload digital + scanned sample PDFs, verify OCR, verify ChromaDB retrieval returns accurate page numbers, verify user isolation.

### Phase 3 — AI Tutor (Direct & Socratic Modes)
- Implement provider-independent LLM layer (`GeminiProvider` with retry/timeout + `OllamaProvider` + `OpenAICompatibleProvider` + transparent missing-key errors).
- Implement RAG chat with conversation persistence (create, rename, delete, history), teaching mode switching (**Direct** vs **Socratic**), style modifiers (Simple, Detailed, Exam-oriented, Step-by-step derivation, Examples/Analogies), selected-text explanation actions, and clickable page citations in the PDF reader.
- **Gate**: Both teaching modes tested with grounded citations and missing-key graceful error tests.

### Phase 4 — Core Learning Modules & Adaptive Engine
- Build Notes Generator (comprehensive, quick revision, chapter-wise, formula sheets, definitions, comparison tables, editable sections, selective regeneration).
- Build Hierarchical Summarizer (chunk/section -> combined -> document summary).
- Build Quiz Generator & Interactive Runner (single/multi MCQ, true/false, fill-blank, short-answer, difficulty modes, explanations, attempt tracking, weak-topic targeting).
- Build Smart Flashcards & SM-2 Spaced Repetition (collections, cards CRUD, shuffle, rating 0–5, due/overdue queue).
- Build Topic Explorer & Knowledge Map (document-derived topics/subtopics, explicit vs inferred relationships, interactive graph linking notes/quizzes/cards).
- Build Learning Progress Dashboard & Explainable Adaptive Mastery Engine (mastery score + confidence + transparent recommendation reasons).
- **Gate**: Cross-module integration verified on real MongoDB documents; deterministic adaptive/SM-2 unit tests passing.

### Phase 5 — Specialized Machine Learning Training & Inference
- Build reproducible SQuAD dataset acquisition/validation scripts in `datasets/` and `ai-service/scripts/`.
- Implement DistilBERT extractive QA preprocessing, training, checkpointing/resume, Exact Match & F1 evaluation, FastAPI inference (`/ml/qa/predict`), and UI integration as an Extractive QA inspection tool.
- Implement optional CNN/DailyMail summarization training/ROUGE evaluation pipeline.
- Provide Google Colab-ready notebooks/scripts and run a real local CPU subset experiment if machine RAM/wheel constraints permit; record exact measured EM/F1 metrics without fabrication.
- **Gate**: Training/eval scripts verified end-to-end with pytest + real subset run (or documented exact hardware/network blocker if constrained).

### Phase 6 — Voice Learning & Export Center
- Implement `SpeechToTextAdapter` and `TextToSpeechAdapter` (Web Speech API with editable transcription before submit, chunked TTS play/pause/resume/stop, explicit mic indicator, browser fallback, external audio disclosure).
- Implement Export Center in `ai-service` + `backend` + `frontend` generating real **PDF**, **DOCX**, **CSV**, and **JSON** downloads for notes, summaries, formula sheets, flashcards, quizzes/answer keys, and progress reports.
- **Gate**: Generated PDF/DOCX/CSV/JSON files parsed and verified non-empty with real content; voice UI state tests pass.

### Phase 7 — Polish, Responsive UX & Comprehensive Testing
- Refine responsive layouts (desktop split-screen + mobile drawers/tabs), loading skeletons, empty states, accessibility (ARIA, contrast, keyboard navigation), and clear Demo Data labeling if demo seed is invoked.
- Run full test suites: Vitest (frontend components & forms), Jest/Vitest+Supertest (backend auth, isolation, CRUD, uploads), Pytest (PDF, OCR, chunking, RAG, LLM error handling, DistilBERT inference, exports, adaptive engine), and Playwright E2E across all 13 user journeys.
- Fix every discovered defect and perform security audit.

### Phase 8 — Documentation & Deployment Readiness
- Finalize `README.md` with architecture diagrams, PowerShell setup guide, env reference, API documentation, AI provider config, ML training & Colab guides, measured evaluation tables, Docker & local deployment instructions, troubleshooting, demo walkthrough, and honest limitations.
