# StudyForge — System & Database Architecture

## 1. Architectural Overview

StudyForge uses a clean three-tier service architecture optimized for clarity, local Windows PowerShell execution, and Docker portability without unnecessary message brokers or microservices.

```mermaid
flowchart LR
  User["Student Browser\n(React + TS + Vite + Tailwind)"] -->|REST JSON / Multipart PDF\nJWT Bearer| API["Backend API Gateway\n(Node.js + Express + TS :4000)"]
  User -.->|Web Speech API\nLocal Browser STT/TTS| User
  API -->|Mongoose ODM| Mongo[("MongoDB\n(studyforge)")]
  API -->|UUID File Storage| Disk[("Local Storage\nuploads/")]
  API -->|Internal HTTP + Service Token| AI["Python AI & ML Service\n(FastAPI :8000)"]
  AI -->|Vector Search / Upsert| Chroma[("ChromaDB\n./chroma")]
  AI -->|PyMuPDF + RapidOCR / Tesseract| Disk
  AI -->|Configurable Provider| LLM["LLM Providers\n(Gemini / Ollama / OpenAI-compat)"]
  AI -->|Local Inference| ML["Specialized ML\n(DistilBERT QA / SentenceTransformers)"]
```

### Service Responsibilities

| Service | Stack | Port | Owned Responsibilities |
| --- | --- | --- | --- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, Recharts, `pdfjs-dist` | `5173` | UI/UX across 9 workspace routes, interactive PDF reader, text selection actions, clickable citations, voice UI adapters, form validation, client state. |
| **Backend** | Node.js, Express, TypeScript, Mongoose, Zod, Multer, JWT, bcryptjs | `4000` | Authentication & user isolation, RBAC/ownership guards, rate limiting, PDF file validation & storage, MongoDB CRUD for all 19 entities, `ProcessingJob` state, proxying/orchestrating AI & export requests. |
| **AI Service** | Python, FastAPI, PyMuPDF, RapidOCR/Tesseract, SentenceTransformers, ChromaDB, PyTorch, Transformers, ReportLab, python-docx | `8000` | Document extraction & OCR, page-aware chunking, embeddings & ChromaDB retrieval, RAG context & citation assembly, LLM provider routing, DistilBERT QA inference/training, SM-2 & adaptive calculations, file export generation. |

---

## 2. Repository Structure

```text
studyforge/
├── frontend/                  # React + Vite + TS + Tailwind application
│   ├── src/
│   │   ├── api/               # Typed API client & TanStack Query hooks
│   │   ├── components/        # Reusable design system + PDF reader + voice controls
│   │   ├── features/          # Feature modules (tutor, notes, quizzes, flashcards, map, progress)
│   │   ├── pages/             # Top-level route views
│   │   └── types/             # Shared frontend contracts
│   └── tests/                 # Vitest component & integration tests
├── backend/                   # Express + TS + Mongoose main application API
│   ├── src/
│   │   ├── config/            # Env validation, DB connector, storage paths
│   │   ├── middleware/        # Auth, ownership, validation, rate-limit, error handler
│   │   ├── models/            # Mongoose schemas & indexes
│   │   ├── routes/            # REST v1 route handlers
│   │   ├── services/          # Business logic & AI-service HTTP client
│   │   └── utils/             # Logger (PII/secret safe), crypto, PDF validation
│   └── tests/                 # Vitest + Supertest API & isolation tests
├── ai-service/                # Python FastAPI intelligence & ML service
│   ├── app/
│   │   ├── api/               # FastAPI routers (rag, tutor, modules, ml, export, health)
│   │   ├── core/              # Settings, logging, internal auth, error types
│   │   ├── document_processing/ # PyMuPDF parser & page-preserving chunker
│   │   ├── ocr/               # Pluggable OCR (RapidOCR & Tesseract)
│   │   ├── embeddings/        # SentenceTransformer wrapper
│   │   ├── rag/               # ChromaDB store, retrieval, grounded citation builder
│   │   ├── llm/               # Provider interface (Gemini, Ollama, OpenAI-compat)
│   │   ├── models/            # DistilBERT QA & optional summarizer inference loaders
│   │   ├── training/          # SQuAD & summarization training + evaluation modules
│   │   ├── adaptive_learning/ # Explainable mastery heuristic & SM-2 engine
│   │   ├── voice/             # Voice capability metadata & optional server hooks
│   │   ├── export/            # PDF, DOCX, CSV, JSON generators
│   │   └── evaluation/        # EM/F1, ROUGE, retrieval evaluation helpers
│   ├── scripts/               # Reproducible CLI scripts for datasets, train, eval
│   ├── notebooks/             # Google Colab-compatible workflows
│   └── tests/                 # Pytest unit & integration suite
├── e2e/                       # Playwright end-to-end tests
├── datasets/                  # Dataset acquisition scripts & licensing docs (no raw data)
├── infrastructure/            # Dockerfiles, Nginx/reverse proxy config, scripts
├── docs/                      # Architecture, security, status, API & training docs
├── .env.example
├── docker-compose.yml
├── CONTRIBUTING.md
└── README.md
```

---

## 3. MongoDB Data Model (19 Collections)

All user-owned documents include `userId` (`ObjectId` indexed) and Mongoose `timestamps: true`. Vectors and raw binary PDFs are **never** stored in MongoDB.

| Collection / Model | Key Fields & Relationships | Indexes |
| --- | --- | --- |
| `User` | `name`, `email` (unique lowercase), `passwordHash`, `role` (`student`), `lastLoginAt` | `email` (unique) |
| `UserLearningPreferences` | `userId` (unique), `defaultTeachingMode` (`direct`/`socratic`), `defaultExplanationStyle`, `preferredLlmProvider` (`gemini`/`ollama`/`local_only`), `allowHostedAiProcessing` (boolean), `voiceEnabled`, `ttsRate`, `dailyReviewGoal` | `userId` (unique) |
| `Document` | `userId`, `title`, `originalFilename`, `storageKey`, `mimeType`, `fileSizeBytes`, `pageCount`, `status` (`queued`/`processing`/`ready`/`failed`), `ocrPagesCount`, `chunkCount`, `errorMessage`, `isDemoData` | `{ userId, createdAt: -1 }`, `{ userId, status }` |
| `DocumentChunk` | `userId`, `documentId`, `chromaId`, `pageNumber`, `chunkIndex`, `charStart`, `charEnd`, `tokenEstimate`, `extractionMethod` (`pymupdf`/`ocr`), `previewText` | `{ documentId, pageNumber, chunkIndex }`, `{ userId, documentId }` |
| `ProcessingJob` | `userId`, `documentId`, `jobType` (`ingest`/`reprocess`), `status`, `progressPercent`, `currentStep`, `startedAt`, `completedAt`, `errorMessage` | `{ userId, status }`, `{ documentId, createdAt: -1 }` |
| `Conversation` | `userId`, `title`, `documentIds[]`, `teachingMode` (`direct`/`socratic`), `explanationStyle`, `lastMessageAt` | `{ userId, lastMessageAt: -1 }` |
| `Message` | `userId`, `conversationId`, `role` (`user`/`assistant`/`system`), `content`, `teachingMode`, `selectedTextContext`, `citations[]` (`documentId`, `documentTitle`, `pageNumber`, `chunkId`, `score`, `snippet`), `groundingSummary` (`inDocument`, `generalBackground`, `limitations`), `providerUsed` | `{ conversationId, createdAt: 1 }`, `{ userId, createdAt: -1 }` |
| `Note` | `userId`, `documentIds[]`, `title`, `noteType` (`comprehensive`/`quick_revision`/`chapter`/`formula_sheet`/`definitions`/`comparison`/`exam`), `depth`, `sections[]` (`id`, `heading`, `contentMarkdown`, `sourcePages[]`), `tags[]`, `isEdited` | `{ userId, updatedAt: -1 }`, `{ userId, documentIds }` |
| `Summary` | `userId`, `documentId`, `summaryType` (`quick`/`detailed`/`chapter`/`exam`/`bullets`/`concepts`/`definitions`/`formulas`), `contentMarkdown`, `sectionSummaries[]`, `sourcePages[]`, `coverageNotice` | `{ userId, documentId, createdAt: -1 }` |
| `Quiz` | `userId`, `documentIds[]`, `topicId` (optional), `title`, `difficulty` (`easy`/`medium`/`hard`/`mixed`), `questionIds[]`, `practiceRevealAllowed` | `{ userId, createdAt: -1 }` |
| `Question` | `userId`, `quizId`, `documentId`, `topicName`, `questionType` (`mcq_single`/`mcq_multi`/`true_false`/`fill_blank`/`short_answer`/`conceptual`/`application`), `difficulty`, `prompt`, `options[]`, `correctAnswer` (hidden pre-submit unless practice), `explanation`, `sourcePages[]` | `{ quizId, _id }`, `{ userId, topicName }` |
| `QuizAttempt` | `userId`, `quizId`, `answers[]` (`questionId`, `userResponse`, `isCorrect`, `scoreAwarded`), `totalScore`, `maxScore`, `accuracyPercent`, `durationSeconds`, `completedAt` | `{ userId, quizId, completedAt: -1 }` |
| `FlashcardCollection` | `userId`, `documentId` (optional), `name`, `description`, `cardCount` | `{ userId, updatedAt: -1 }` |
| `Flashcard` | `userId`, `collectionId`, `documentId` (optional), `topicName`, `front`, `back`, `sourcePages[]`, `status` (`needs_revision`/`uncertain`/`known`), `easeFactor`, `intervalDays`, `repetitions`, `lapses`, `dueAt`, `lastReviewedAt` | `{ userId, collectionId }`, `{ userId, dueAt }` |
| `FlashcardReview` | `userId`, `flashcardId`, `collectionId`, `rating` (`0..5`), `previousIntervalDays`, `newIntervalDays`, `reviewedAt` | `{ userId, flashcardId, reviewedAt: -1 }` |
| `Topic` | `userId`, `documentId`, `name`, `slug`, `parentTopicId`, `description`, `sourcePages[]`, `isInferred` | `{ userId, documentId }`, `{ userId, slug }` |
| `TopicRelationship` | `userId`, `documentId`, `sourceTopicId`, `targetTopicId`, `relationType` (`prerequisite`/`subtopic`/`related`/`contrasts`), `isInferred`, `evidenceSnippet`, `sourcePages[]` | `{ userId, documentId }` |
| `TopicMastery` | `userId`, `topicId` (optional), `topicName`, `masteryScore` (`0..1`), `confidence` (`low`/`medium`/`high`), `attemptsCount`, `correctCount`, `repeatedMistakes`, `flashcardRecallRate`, `lastPracticedAt`, `algorithmSource` (`heuristic_explainable_v1`) | `{ userId, topicName }` (unique), `{ userId, masteryScore }` |
| `StudySession` | `userId`, `documentId` (optional), `module` (`reader`/`tutor`/`notes`/`quiz`/`flashcards`/`map`), `topicName`, `durationSeconds`, `startedAt`, `endedAt` | `{ userId, startedAt: -1 }` |

### Deletion Integrity & User Choice

When a user requests `DELETE /api/v1/documents/:id?cascade=true|false`:
1. Always verify `document.userId === req.user.id`.
2. Always delete:
   - Stored PDF file in `uploads/<userId>/...`.
   - Vector entries in ChromaDB (`where={"$and": [{"user_id": userId}, {"document_id": docId}]}`).
   - `DocumentChunk`, `ProcessingJob`, and `Document` records in MongoDB.
3. Based on explicit user deletion choice (`cascadeDerived=true` vs `false`):
   - If `cascadeDerived=true`: delete associated `Summary`, `Topic`, `TopicRelationship`, and document-exclusive `Note`, `Quiz`, `FlashcardCollection` records.
   - If `cascadeDerived=false`: retain user-edited `Note`s, `Flashcard`s, `QuizAttempt`s, and `TopicMastery` histories while pulling `docId` from `documentIds` (preserving earned learning progress).

---

## 4. Core REST API Surface (`/api/v1`)

| Domain | Endpoints |
| --- | --- |
| **Health** | `GET /health` (backend + Mongo + AI-service reachability summary) |
| **Auth** | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| **Settings** | `GET /settings`, `PUT /settings`, `GET /settings/ai-status` |
| **Documents** | `POST /documents/upload`, `GET /documents`, `GET /documents/:id`, `GET /documents/:id/file` (authenticated PDF stream), `GET /documents/:id/status`, `DELETE /documents/:id` |
| **Tutor / Chat** | `POST /conversations`, `GET /conversations`, `PATCH /conversations/:id`, `DELETE /conversations/:id`, `GET /conversations/:id/messages`, `POST /conversations/:id/messages`, `POST /documents/:id/explain-selection` |
| **Notes** | `POST /notes/generate`, `GET /notes`, `GET /notes/:id`, `PATCH /notes/:id`, `POST /notes/:id/sections/:sectionId/regenerate`, `DELETE /notes/:id` |
| **Summaries** | `POST /summaries/generate`, `GET /summaries`, `DELETE /summaries/:id` |
| **Quizzes** | `POST /quizzes/generate`, `GET /quizzes`, `GET /quizzes/:id`, `POST /quizzes/:id/attempts`, `GET /quizzes/:id/attempts`, `DELETE /quizzes/:id` |
| **Flashcards** | `POST /flashcards/generate`, `GET /flashcards/collections`, `POST /flashcards/collections`, `GET /flashcards`, `POST /flashcards`, `PATCH /flashcards/:id`, `DELETE /flashcards/:id`, `POST /flashcards/:id/review`, `GET /flashcards/due` |
| **Knowledge Map** | `POST /topics/extract`, `GET /topics/graph`, `GET /topics/:id/details` |
| **Progress & Adaptive** | `GET /progress/overview`, `GET /progress/recommendations`, `POST /progress/sessions` |
| **Extractive ML QA** | `POST /ml/extractive-qa` (proxies to FastAPI DistilBERT QA endpoint) |
| **Export Center** | `POST /exports` (`targetType`, `targetId`, `format`: `pdf`/`docx`/`csv`/`json`) -> file download stream |

---

## 5. UI Navigation & Design System Plan

9 top-level routes under a persistent collapsible workspace shell:
1. `/dashboard` — Continue learning, recent docs, study activity chart, due flashcards, weak topics, explainable recommendations.
2. `/documents` — Upload dropzone, processing progress, document list, cascade delete modal.
3. `/documents/:id` (Document Workspace) — Responsive split-screen: interactive PDF viewer (page nav, zoom, text selection popover -> Explain / Summarize / Quiz / Ask AI) + side AI Tutor / Notes / Extractive QA drawer with clickable `[Page N]` links jumping the PDF viewer directly to page `N`.
4. `/tutor` — Full-screen multi-document AI Tutor with Direct/Socratic toggle, explanation styles, conversation sidebar, voice mic input & TTS playback.
5. `/notes` — Generated & editable markdown/equation notes, section regeneration, quick export.
6. `/quizzes` — Quiz generator, interactive test runner (hides answers until submission unless practice mode chosen), detailed post-submit review.
7. `/flashcards` — Collections, SM-2 review deck, shuffle, recall ratings (Again/Hard/Good/Easy), due/overdue tracker.
8. `/knowledge-map` — Interactive topic relationship graph (`explicit` solid edges vs `inferred` dashed edges) with side detail panel linking notes, quizzes, flashcards, and source pages.
9. `/progress` — Recharts analytics (accuracy trend, mastery breakdown, study streaks/time) + explainable revision recommendations.
10. `/settings` — AI provider config inspection (read-only status of server credentials, never exposing keys), local vs hosted processing consent toggle, teaching defaults, voice preferences, optional demo workspace seed/clear controls.
