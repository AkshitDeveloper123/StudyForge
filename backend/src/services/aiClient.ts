import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

export interface AiServiceHealth {
  reachable: boolean;
  status: string;
  python_version?: string;
  device?: string;
  ocr?: {
    configured_engine: string;
    active_engine: string;
    rapidocr_available: boolean;
    tesseract_binary_available: boolean;
  };
  llm?: {
    active_provider: string;
    providers: Record<
      string,
      {
        configured: boolean;
        model?: string;
        base_url?: string;
        is_local: boolean;
        setup_hint?: string | null;
      }
    >;
  };
  specialized_models?: {
    distilbert_qa: {
      ready: boolean;
      model_dir: string;
    };
  };
  error?: string;
}

export interface AiIngestChunk {
  chroma_id: string;
  page_number: number;
  chunk_index: number;
  char_start: number;
  char_end: number;
  token_estimate: number;
  extraction_method: "pymupdf" | "ocr";
  preview_text: string;
  full_text: string;
}

export interface AiIngestResponse {
  document_id: string;
  title: string;
  author: string;
  page_count: number;
  ocr_pages_count: number;
  chunk_count: number;
  embedding_backend: string;
  chunks: AiIngestChunk[];
}

export interface AiRetrievedChunk {
  chroma_id: string;
  document_id: string;
  document_title: string;
  page_number: number;
  chunk_index: number;
  extraction_method: string;
  text: string;
  score: number;
}

export interface AiCitation {
  source_tag: string;
  document_id: string;
  document_title: string;
  page_number: number;
  chunk_index: number;
  score: number;
  snippet: string;
}

export interface AiTutorResponse {
  answer_markdown: string;
  grounding: {
    in_document: string;
    general_background: string;
    limitations: string;
  };
  citations: AiCitation[];
  provider_used: string;
  model_used: string;
  is_local: boolean;
  retrieved_count?: number;
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(extra ?? {}),
  };
  if (env.INTERNAL_SERVICE_TOKEN) {
    headers["X-Internal-Token"] = env.INTERNAL_SERVICE_TOKEN;
  }
  return headers;
}

async function throwMappedAiError(response: Response, fallbackCode: string): Promise<never> {
  let detail: unknown = null;
  try {
    const body = (await response.json()) as { detail?: unknown; message?: string };
    detail = body.detail ?? body.message;
  } catch {
    detail = null;
  }

  if (detail && typeof detail === "object" && "message" in detail) {
    const obj = detail as {
      code?: string;
      message?: string;
      setup_hint?: string;
      provider?: string;
    };
    throw new AppError(
      obj.message || `AI service error (HTTP ${response.status})`,
      response.status,
      obj.code || fallbackCode,
      { setupHint: obj.setup_hint, provider: obj.provider }
    );
  }

  const message =
    typeof detail === "string"
      ? detail
      : `AI service error (HTTP ${response.status})`;
  throw new AppError(
    message,
    response.status >= 400 && response.status < 600 ? response.status : 502,
    fallbackCode
  );
}

export async function postToAiService<T>(
  endpoint: string,
  body: unknown,
  timeoutMs = 90000,
  fallbackCode = "AI_SERVICE_ERROR"
): Promise<T> {
  const response = await fetch(`${env.AI_SERVICE_URL}${endpoint}`, {
    method: "POST",
    headers: buildHeaders(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    await throwMappedAiError(response, fallbackCode);
  }

  return (await response.json()) as T;
}

export async function getAiServiceHealth(): Promise<AiServiceHealth> {
  try {
    const response = await fetch(`${env.AI_SERVICE_URL}/health`, {
      method: "GET",
      headers: buildHeaders(),
      signal: AbortSignal.timeout(4000),
    });

    if (!response.ok) {
      return {
        reachable: false,
        status: "error",
        error: `AI service returned HTTP ${response.status}`,
      };
    }

    const payload = (await response.json()) as Omit<AiServiceHealth, "reachable">;
    return {
      reachable: true,
      ...payload,
    };
  } catch (err) {
    return {
      reachable: false,
      status: "unreachable",
      error: err instanceof Error ? err.message : "Failed to reach AI service",
    };
  }
}

export async function ingestDocumentInAiService(params: {
  userId: string;
  documentId: string;
  documentTitle: string;
  filePath: string;
}): Promise<AiIngestResponse> {
  return postToAiService<AiIngestResponse>(
    "/internal/documents/ingest",
    {
      user_id: params.userId,
      document_id: params.documentId,
      document_title: params.documentTitle,
      file_path: params.filePath,
    },
    180000,
    "AI_INGEST_FAILED"
  );
}

export async function retrieveChunksFromAiService(params: {
  userId: string;
  query: string;
  documentIds?: string[];
  topK?: number;
  minScore?: number;
}): Promise<{ query: string; results: AiRetrievedChunk[] }> {
  return postToAiService<{ query: string; results: AiRetrievedChunk[] }>(
    "/internal/rag/retrieve",
    {
      user_id: params.userId,
      query: params.query,
      document_ids: params.documentIds ?? null,
      top_k: params.topK ?? 6,
      min_score: params.minScore ?? 0.0,
    },
    30000,
    "AI_RETRIEVE_FAILED"
  );
}

export async function deleteDocumentVectorsInAiService(params: {
  userId: string;
  documentId: string;
}): Promise<void> {
  await postToAiService(
    "/internal/documents/delete-vectors",
    {
      user_id: params.userId,
      document_id: params.documentId,
    },
    10000,
    "AI_VECTOR_DELETE_FAILED"
  );
}

export async function tutorChatInAiService(params: {
  userId: string;
  question: string;
  documentIds?: string[];
  history: Array<{ role: string; content: string }>;
  teachingMode: string;
  explanationStyle: string;
  selectedText?: string;
  selectedPage?: number;
  preferredProvider?: string;
  allowHostedAi: boolean;
}): Promise<AiTutorResponse> {
  return postToAiService<AiTutorResponse>(
    "/internal/tutor/chat",
    {
      user_id: params.userId,
      question: params.question,
      document_ids: params.documentIds ?? null,
      history: params.history,
      teaching_mode: params.teachingMode,
      explanation_style: params.explanationStyle,
      selected_text: params.selectedText ?? null,
      selected_page: params.selectedPage ?? null,
      preferred_provider: params.preferredProvider ?? null,
      allow_hosted_ai: params.allowHostedAi,
    },
    90000,
    "AI_TUTOR_FAILED"
  );
}

export async function explainSelectionInAiService(params: {
  userId: string;
  documentId: string;
  documentTitle: string;
  selectedText: string;
  pageNumber: number;
  actionType: string;
  teachingMode: string;
  explanationStyle: string;
  preferredProvider?: string;
  allowHostedAi: boolean;
}): Promise<AiTutorResponse> {
  return postToAiService<AiTutorResponse>(
    "/internal/tutor/explain-selection",
    {
      user_id: params.userId,
      document_id: params.documentId,
      document_title: params.documentTitle,
      selected_text: params.selectedText,
      page_number: params.pageNumber,
      action_type: params.actionType,
      teaching_mode: params.teachingMode,
      explanation_style: params.explanationStyle,
      preferred_provider: params.preferredProvider ?? null,
      allow_hosted_ai: params.allowHostedAi,
    },
    90000,
    "AI_EXPLAIN_FAILED"
  );
}

export async function generateNotesInAiService(params: {
  userId: string;
  documentIds: string[];
  noteType: string;
  depth: string;
  topicFocus?: string;
  preferredProvider?: string;
  allowHostedAi: boolean;
}) {
  return postToAiService<{
    note: {
      title: string;
      tags: string[];
      sections: Array<{
        heading: string;
        content_markdown: string;
        source_pages: number[];
      }>;
    };
  }>("/internal/modules/notes", {
    user_id: params.userId,
    document_ids: params.documentIds,
    note_type: params.noteType,
    depth: params.depth,
    topic_focus: params.topicFocus ?? null,
    preferred_provider: params.preferredProvider ?? null,
    allow_hosted_ai: params.allowHostedAi,
  });
}

export async function regenerateNoteSectionInAiService(params: {
  userId: string;
  documentIds: string[];
  heading: string;
  existingContent: string;
  noteType: string;
  instruction?: string;
  preferredProvider?: string;
  allowHostedAi: boolean;
}) {
  return postToAiService<{
    section: {
      heading: string;
      content_markdown: string;
      source_pages: number[];
    };
  }>("/internal/modules/notes/regenerate-section", {
    user_id: params.userId,
    document_ids: params.documentIds,
    heading: params.heading,
    existing_content: params.existingContent,
    note_type: params.noteType,
    instruction: params.instruction ?? null,
    preferred_provider: params.preferredProvider ?? null,
    allow_hosted_ai: params.allowHostedAi,
  });
}

export async function summarizeInAiService(params: {
  userId: string;
  documentId: string;
  documentTitle: string;
  summaryType: string;
  chunks: Array<{ page_number: number; text: string }>;
  preferredProvider?: string;
  allowHostedAi: boolean;
}) {
  return postToAiService<{
    summary: {
      content_markdown: string;
      source_pages: number[];
      coverage_notice: string;
      section_summaries: Array<{
        section_title: string;
        summary_markdown: string;
        source_pages: number[];
      }>;
    };
  }>(
    "/internal/modules/summarize",
    {
      user_id: params.userId,
      document_id: params.documentId,
      document_title: params.documentTitle,
      summary_type: params.summaryType,
      chunks: params.chunks,
      preferred_provider: params.preferredProvider ?? null,
      allow_hosted_ai: params.allowHostedAi,
    },
    120000
  );
}

export async function generateQuizInAiService(params: {
  userId: string;
  documentIds: string[];
  topicFocus?: string;
  difficulty: string;
  numQuestions: number;
  questionTypes: string[];
  preferredProvider?: string;
  allowHostedAi: boolean;
}) {
  return postToAiService<{
    quiz: {
      title: string;
      questions: Array<{
        topic_name: string;
        question_type: string;
        difficulty: "easy" | "medium" | "hard";
        prompt: string;
        options: string[];
        correct_answer: string | string[];
        explanation: string;
        source_pages: number[];
      }>;
    };
  }>("/internal/modules/quiz", {
    user_id: params.userId,
    document_ids: params.documentIds,
    topic_focus: params.topicFocus ?? null,
    difficulty: params.difficulty,
    num_questions: params.numQuestions,
    question_types: params.questionTypes,
    preferred_provider: params.preferredProvider ?? null,
    allow_hosted_ai: params.allowHostedAi,
  });
}

export async function generateFlashcardsInAiService(params: {
  userId: string;
  documentIds: string[];
  topicFocus?: string;
  numCards: number;
  preferredProvider?: string;
  allowHostedAi: boolean;
}) {
  return postToAiService<{
    deck: {
      collection_name: string;
      cards: Array<{
        topic_name: string;
        front: string;
        back: string;
        source_pages: number[];
      }>;
    };
  }>("/internal/modules/flashcards", {
    user_id: params.userId,
    document_ids: params.documentIds,
    topic_focus: params.topicFocus ?? null,
    num_cards: params.numCards,
    preferred_provider: params.preferredProvider ?? null,
    allow_hosted_ai: params.allowHostedAi,
  });
}

export async function extractTopicsInAiService(params: {
  userId: string;
  documentId: string;
  documentTitle: string;
  preferredProvider?: string;
  allowHostedAi: boolean;
}) {
  return postToAiService<{
    graph: {
      topics: Array<{
        name: string;
        slug: string;
        parent_slug?: string | null;
        description: string;
        source_pages: number[];
        is_inferred: boolean;
      }>;
      relationships: Array<{
        source_slug: string;
        target_slug: string;
        relation_type: "prerequisite" | "subtopic" | "related" | "contrasts";
        is_inferred: boolean;
        evidence_snippet: string;
        source_pages: number[];
      }>;
    };
  }>("/internal/modules/topics", {
    user_id: params.userId,
    document_id: params.documentId,
    document_title: params.documentTitle,
    preferred_provider: params.preferredProvider ?? null,
    allow_hosted_ai: params.allowHostedAi,
  });
}

export async function extractiveQaInAiService(params: {
  question: string;
  context?: string;
  userId?: string;
  documentIds?: string[];
  topK?: number;
}) {
  return postToAiService<{
    answer: string;
    score: number;
    start: number;
    end: number;
    page_number: number | null;
    document_id?: string;
    document_title: string | null;
    context_snippet?: string;
    model_type: string;
  }>("/ml/qa/predict", {
    question: params.question,
    context: params.context ?? null,
    user_id: params.userId ?? null,
    document_ids: params.documentIds ?? null,
    top_k: params.topK ?? 3,
  });
}

export async function getQaModelStatusFromAiService() {
  const response = await fetch(`${env.AI_SERVICE_URL}/ml/qa/status`, {
    method: "GET",
    headers: buildHeaders(),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) {
    return { ready: false, model_dir: "", metrics: null };
  }
  return (await response.json()) as {
    ready: boolean;
    model_dir: string;
    metrics: { exact_match: number; f1: number; num_examples: number } | null;
    model_type: string;
  };
}

export async function renderExportFromAiService(params: {
  targetType: string;
  exportFormat: string;
  payload: unknown;
}): Promise<{ buffer: Buffer; contentType: string; contentDisposition: string }> {
  const response = await fetch(`${env.AI_SERVICE_URL}/internal/export/render`, {
    method: "POST",
    headers: buildHeaders(),
    body: JSON.stringify({
      target_type: params.targetType,
      export_format: params.exportFormat,
      payload: params.payload,
    }),
    signal: AbortSignal.timeout(45000),
  });

  if (!response.ok) {
    await throwMappedAiError(response, "EXPORT_FAILED");
  }

  const arr = await response.arrayBuffer();
  return {
    buffer: Buffer.from(arr),
    contentType:
      response.headers.get("content-type") || "application/octet-stream",
    contentDisposition:
      response.headers.get("content-disposition") ||
      `attachment; filename="studyforge-${params.targetType}.${params.exportFormat}"`,
  };
}
