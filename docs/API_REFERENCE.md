# StudyForge — REST API Reference

Base URL (Backend): `http://localhost:4000/api/v1`  
AI Service Base URL (Internal): `http://localhost:8000`

All routes except `/health`, `/auth/register`, and `/auth/login` require `Authorization: Bearer <jwt_token>`.

---

## 1. Health & Settings

### `GET /api/v1/health`
Returns backend status, MongoDB connectivity mode (`mongodb` or `in_memory_dev`), and AI service readiness summary.

### `POST /api/v1/auth/register`
Body: `{ "name": string, "email": string, "password": string }` -> `201 { token, user, preferences }`

### `POST /api/v1/auth/login`
Body: `{ "email": string, "password": string }` -> `200 { token, user, preferences }`

### `GET /api/v1/auth/me`
Returns authenticated `user` and `preferences`.

### `GET /api/v1/settings` & `PUT /api/v1/settings`
Read or update `defaultTeachingMode`, `defaultExplanationStyle`, `preferredLlmProvider`, `allowHostedAiProcessing`, `voiceEnabled`, `ttsRate`, `dailyReviewGoal`.

### `GET /api/v1/settings/ai-status`
Returns AI service device (`cpu`/`cuda`), active OCR engine (`rapidocr`/`tesseract`), LLM readiness, and DistilBERT QA status without exposing API keys.

### `POST /api/v1/settings/demo-seed` & `DELETE /api/v1/settings/demo-seed`
Loads or clears explicitly labeled `[DEMO]` sample workspace items (`isDemoData: true`).

---

## 2. Documents & RAG Search

### `POST /api/v1/documents/upload` (`multipart/form-data`)
Fields: `file` (PDF only, `%PDF-` magic header verified, max `MAX_UPLOAD_MB`), optional `title`.  
Returns `201 { document, job }`.

### `GET /api/v1/documents`
Lists user-owned documents sorted by `updatedAt: -1`.

### `GET /api/v1/documents/:id/status`
Returns `{ status, progressPercent, currentStep, errorMessage, document }`.

### `GET /api/v1/documents/:id/file`
Streams raw PDF bytes (`application/pdf`) for authenticated owner.

### `GET /api/v1/documents/:id/chunks?page=N&q=...`
Lists or keyword-searches indexed `DocumentChunk` metadata for the document.

### `POST /api/v1/documents/search`
Body: `{ "query": string, "documentIds"?: string[], "topK"?: number }` -> Semantic ChromaDB retrieval with `page_number` and similarity `score`.

### `DELETE /api/v1/documents/:id?cascade=true|false`
Deletes PDF on disk, ChromaDB vectors, chunks, and jobs; cascades or detaches derived learning records per `cascade`.

---

## 3. AI Tutor

### `POST /api/v1/conversations` | `GET /api/v1/conversations` | `PATCH /api/v1/conversations/:id` | `DELETE /api/v1/conversations/:id`
Create, list, rename/switch modes/change document context, and delete conversations.

### `GET /api/v1/conversations/:id/messages`
Returns `{ conversation, messages }`.

### `POST /api/v1/conversations/:id/messages`
Body: `{ "content": string, "teachingMode"?: "direct"|"socratic", "explanationStyle"?: string, "documentIds"?: string[], "selectedTextContext"?: string, "selectedPage"?: number }`  
Returns `201 { conversation, userMessage, assistantMessage }` or `503 { error: { code: "LLM_NOT_CONFIGURED", details: { setupHint } } }`.

### `POST /api/v1/documents/:id/explain-selection`
Body: `{ "selectedText": string, "pageNumber": number, "actionType": "explain"|"summarize"|"examples"|"quiz" }`

---

## 4. Notes, Summaries, Quizzes, Flashcards, Knowledge Map, Progress

- `POST /api/v1/notes/generate`, `GET /api/v1/notes`, `PATCH /api/v1/notes/:id`, `POST /api/v1/notes/:id/sections/:sectionId/regenerate`, `DELETE /api/v1/notes/:id`
- `POST /api/v1/summaries/generate`, `GET /api/v1/summaries`, `DELETE /api/v1/summaries/:id`
- `POST /api/v1/quizzes/generate`, `GET /api/v1/quizzes`, `GET /api/v1/quizzes/:id`, `POST /api/v1/quizzes/:id/attempts`, `GET /api/v1/quizzes/:id/attempts`, `DELETE /api/v1/quizzes/:id`
- `POST /api/v1/flashcards/generate`, `GET /api/v1/flashcards/collections`, `POST /api/v1/flashcards/collections`, `GET /api/v1/flashcards`, `GET /api/v1/flashcards/due`, `POST /api/v1/flashcards`, `PATCH /api/v1/flashcards/:id`, `DELETE /api/v1/flashcards/:id`, `POST /api/v1/flashcards/:id/review`
- `POST /api/v1/topics/extract`, `GET /api/v1/topics/graph`, `GET /api/v1/topics/:id/details`
- `GET /api/v1/progress/overview`, `GET /api/v1/progress/recommendations`, `POST /api/v1/progress/sessions`

---

## 5. Specialized ML & Export Center

- `GET /api/v1/ml/qa-status` — Readiness and measured evaluation metrics of DistilBERT SQuAD model.
- `POST /api/v1/ml/extractive-qa` — Body `{ "question": string, "documentIds"?: string[], "context"?: string }`.
- `POST /api/v1/exports` — Body `{ "targetType": "note"|"summary"|"quiz"|"flashcards"|"progress", "targetId"?: string, "format": "pdf"|"docx"|"csv"|"json" }` -> File attachment download.
