export type TeachingMode = "direct" | "socratic";
export type ExplanationStyle =
  | "simple"
  | "detailed"
  | "exam_oriented"
  | "step_by_step_derivation"
  | "examples_analogies";
export type PreferredLlmProvider =
  | "gemini"
  | "openai_compatible"
  | "ollama"
  | "local_only";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: "student";
  lastLoginAt?: string;
  createdAt?: string;
}

export interface UserLearningPreferences {
  _id?: string;
  userId: string;
  defaultTeachingMode: TeachingMode;
  defaultExplanationStyle: ExplanationStyle;
  preferredLlmProvider: PreferredLlmProvider;
  allowHostedAiProcessing: boolean;
  voiceEnabled: boolean;
  ttsRate: number;
  dailyReviewGoal: number;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
  preferences: UserLearningPreferences;
}

export interface AiProviderInfo {
  configured: boolean;
  model?: string;
  base_url?: string;
  is_local: boolean;
  setup_hint?: string | null;
}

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
    providers: Record<string, AiProviderInfo>;
  };
  specialized_models?: {
    distilbert_qa: {
      ready: boolean;
      model_dir: string;
    };
  };
  error?: string;
}

export interface SystemHealth {
  status: "ok" | "degraded";
  service: string;
  timestamp: string;
  database: {
    connected: boolean;
    mode: "mongodb" | "in_memory_dev" | "disconnected";
    readyState: number;
  };
  aiService: AiServiceHealth;
}

export interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, string[]>;
  };
}

export type DocumentStatus = "queued" | "processing" | "ready" | "failed";

export interface StudyDocument {
  _id: string;
  userId: string;
  title: string;
  author?: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  pageCount: number;
  ocrPagesCount: number;
  chunkCount: number;
  status: DocumentStatus;
  errorMessage?: string;
  isDemoData?: boolean;
  lastOpenedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunkItem {
  _id: string;
  documentId: string;
  chromaId: string;
  pageNumber: number;
  chunkIndex: number;
  tokenEstimate: number;
  extractionMethod: "pymupdf" | "ocr";
  previewText: string;
}

export interface DocumentStatusResponse {
  status: DocumentStatus;
  progressPercent: number;
  currentStep: string;
  errorMessage?: string;
  document: StudyDocument;
}

export interface RetrievedChunkResult {
  chroma_id: string;
  document_id: string;
  document_title: string;
  page_number: number;
  chunk_index: number;
  extraction_method: string;
  text: string;
  score: number;
}

export interface MessageCitation {
  sourceTag?: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  chunkIndex: number;
  score: number;
  snippet: string;
}

export interface ConversationItem {
  _id: string;
  userId: string;
  title: string;
  documentIds: string[];
  teachingMode: TeachingMode;
  explanationStyle: ExplanationStyle;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageItem {
  _id: string;
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
  teachingMode?: TeachingMode;
  explanationStyle?: ExplanationStyle;
  selectedTextContext?: string;
  selectedPage?: number;
  citations: MessageCitation[];
  groundingSummary?: {
    inDocument: string;
    generalBackground: string;
    limitations: string;
  };
  providerUsed?: string;
  modelUsed?: string;
  createdAt: string;
}

export interface ExplainSelectionResponse {
  answerMarkdown: string;
  grounding: {
    in_document: string;
    general_background: string;
    limitations: string;
  };
  citations: MessageCitation[];
  providerUsed: string;
  modelUsed: string;
}

export interface NoteSectionItem {
  id: string;
  heading: string;
  contentMarkdown: string;
  sourcePages: number[];
}

export interface NoteItem {
  _id: string;
  documentIds: string[];
  title: string;
  noteType: string;
  depth: string;
  sections: NoteSectionItem[];
  tags: string[];
  isEdited: boolean;
  updatedAt: string;
}

export interface SummaryItem {
  _id: string;
  documentId: string;
  documentTitle: string;
  summaryType: string;
  contentMarkdown: string;
  sectionSummaries: Array<{
    sectionTitle: string;
    summaryMarkdown: string;
    sourcePages: number[];
  }>;
  sourcePages: number[];
  coverageNotice: string;
  createdAt: string;
}

export interface QuizItem {
  _id: string;
  documentIds: string[];
  topicFocus?: string;
  title: string;
  difficulty: string;
  questionIds: string[];
  practiceRevealAllowed: boolean;
  createdAt: string;
}

export interface QuestionItem {
  _id: string;
  quizId: string;
  topicName: string;
  questionType:
    | "mcq_single"
    | "mcq_multi"
    | "true_false"
    | "fill_blank"
    | "short_answer"
    | "conceptual"
    | "application";
  difficulty: "easy" | "medium" | "hard";
  prompt: string;
  options: string[];
  sourcePages: number[];
  correctAnswer?: string | string[];
  explanation?: string;
}

export interface QuizAttemptReviewItem {
  questionId: string;
  prompt: string;
  topicName: string;
  questionType: string;
  options: string[];
  userResponse: string | string[];
  correctAnswer: string | string[];
  isCorrect: boolean;
  explanation: string;
  sourcePages: number[];
}

export interface FlashcardCollectionItem {
  _id: string;
  documentId?: string;
  name: string;
  description?: string;
  cardCount: number;
}

export interface FlashcardItem {
  _id: string;
  collectionId: string;
  documentId?: string;
  topicName: string;
  front: string;
  back: string;
  sourcePages: number[];
  status: "needs_revision" | "uncertain" | "known";
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  dueAt: string;
}

export interface TopicNodeItem {
  _id: string;
  documentId: string;
  name: string;
  slug: string;
  parentSlug?: string | null;
  description: string;
  sourcePages: number[];
  isInferred: boolean;
}

export interface TopicEdgeItem {
  _id: string;
  documentId: string;
  sourceSlug: string;
  targetSlug: string;
  relationType: "prerequisite" | "subtopic" | "related" | "contrasts";
  isInferred: boolean;
  evidenceSnippet: string;
  sourcePages: number[];
}

export interface ProgressOverview {
  stats: {
    documentsStudied: number;
    topicsExplored: number;
    studySessionsCount: number;
    totalStudyMinutes: number;
    quizAttemptsCount: number;
    avgQuizAccuracy: number | null;
    flashcardsTotal: number;
    dueFlashcardsCount: number;
    flashcardReviewsCount: number;
  };
  flashcardBreakdown: {
    known: number;
    uncertain: number;
    needsRevision: number;
  };
  recentDocuments: StudyDocument[];
  accuracyTrend: Array<{
    label: string;
    accuracyPercent: number;
    completedAt: string;
  }>;
  topicMasteries: Array<{
    _id: string;
    topicName: string;
    masteryScore: number;
    confidence: "low" | "medium" | "high";
    attemptsCount: number;
    correctCount: number;
    repeatedMistakes: number;
    flashcardRecallRate: number;
    algorithmSource: string;
  }>;
  weakTopics: Array<{
    _id: string;
    topicName: string;
    masteryScore: number;
    confidence: string;
  }>;
}

export interface ExplainableRecommendation {
  topicName: string;
  actionType: "review_flashcards" | "take_topic_quiz" | "revise_weak_topic";
  priority: number;
  masteryScore: number;
  confidence: string;
  algorithmSource: string;
  reasons: string[];
}
