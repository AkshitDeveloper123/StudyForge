# StudyForge — Security & Privacy Architecture

## 1. Security & Privacy Principles

Educational PDFs often contain proprietary lecture notes, research drafts, exam prep material, or personal study records. StudyForge enforces strict privacy, tenant isolation, and credential hygiene by design.

---

## 2. Authentication & Session Security

- **Password Storage**: Passwords hashed with `bcryptjs` (cost factor 12) or Argon2; plaintext passwords are never logged or stored.
- **Tokens**: Signed JWTs (`HS256`) using `JWT_SECRET` read from environment variables.
  - In `NODE_ENV=production`, server startup fails fast if `JWT_SECRET` is missing or left as a default placeholder (`change-me-in-dev`).
- **Validation**: Registration requires valid email normalization and minimum password strength (enforced via Zod schemas on API boundary and client forms).

---

## 3. Strict User Data Isolation

Every user-owned asset is strictly scoped to `req.user.id`:
- **MongoDB Queries**: Every `Document`, `DocumentChunk`, `Conversation`, `Message`, `Note`, `Summary`, `Quiz`, `QuizAttempt`, `Flashcard`, `Topic`, `TopicMastery`, and `StudySession` query includes `{ _id, userId: req.user.id }`. Unauthorized reads/writes return `404` or `403` without leaking existence across users.
- **File Storage**: Uploaded PDFs are stored under `uploads/<userId>/<uuid>.pdf` using sanitized UUID keys (`path.basename` / resolved root containment checks) to eliminate path-traversal vulnerabilities.
- **ChromaDB Isolation**: Every vector record includes `user_id` and `document_id` metadata; every retrieval and deletion call enforces an explicit `$and` filter with `user_id == req.user.id`.
- **Internal AI Service Auth**: Requests from Backend -> FastAPI AI Service include an internal shared header (`X-Internal-Token` when configured) and explicit `user_id` context rather than exposing ChromaDB directly to the browser.

---

## 4. Upload, Input & Network Hardening

- **File Upload Validation**:
  - Accept only `.pdf` extension and `application/pdf` MIME type.
  - Verify magic header bytes (`%PDF-`) after upload buffer/stream inspection before accepting into processing.
  - Enforce configurable max file size (`MAX_UPLOAD_MB`, default `25` MB locally / `50` MB max).
- **Input Validation**: All Express JSON payloads validated via Zod schemas; Mongo `ObjectId` format checked prior to querying.
- **HTTP Hardening**:
  - `helmet` security headers.
  - Explicit `CORS_ORIGIN` allowlist (default `http://localhost:5173`).
  - `express-rate-limit` on `/auth/*`, `/documents/upload`, and AI generation endpoints.
- **Safe Error Handling**: Production responses omit stack traces and internal paths; missing LLM API keys return structured user-facing setup instructions (`LLM_NOT_CONFIGURED`).

---

## 5. Secrets, External AI Consent & Voice Privacy

- **Zero Client Secret Exposure**: `GEMINI_API_KEY`, `OPENAI_API_KEY`, `JWT_SECRET`, and internal service tokens live only in backend/ai-service `.env` files and are never prefixed with `VITE_`.
- **Hosted AI Transparency & Consent**:
  - Settings (`UserLearningPreferences.allowHostedAiProcessing`) record whether the user consents to sending retrieved document excerpts to hosted LLM APIs (e.g., Google Gemini).
  - When `allowHostedAiProcessing` is `false` or the user selects `local_only` / `ollama`, StudyForge refuses to dispatch document chunks to external cloud LLM APIs and explains how to configure local inference or re-enable hosted AI.
- **Voice Privacy**:
  - Microphone capture only begins on explicit user button press and stops immediately on user click/end.
  - Audio is never persisted on the server or database by default.
  - The UI explicitly informs the user when browser speech recognition relies on browser/OS external speech services.
- **Logging Hygiene**: Request loggers redact `Authorization`, cookies, passwords, API keys, and raw document contents.

---

## 6. Repository & Deletion Hygiene

- `.gitignore` strictly excludes `.env`, `uploads/`, `chroma/`, `data/`, raw `datasets/*`, and trained checkpoints (`*.pt`, `*.bin`, `*.safetensors`).
- Document deletion removes the original PDF file, ChromaDB embeddings, chunk metadata, and optionally (per user choice) derived summaries/notes/flashcards/topics.
