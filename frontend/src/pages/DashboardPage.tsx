import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Activity,
  BookOpen,
  Cpu,
  Database,
  FileText,
  Settings as SettingsIcon,
  ShieldCheck,
} from "lucide-react";
import { apiRequest } from "../api/client";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { useAuth } from "../context/AuthContext";
import type {
  ExplainableRecommendation,
  ProgressOverview,
  StudyDocument,
  SystemHealth,
} from "../types/api";

export function DashboardPage() {
  const { user, preferences } = useAuth();
  const healthQuery = useQuery({
    queryKey: ["system-health"],
    queryFn: () => apiRequest<SystemHealth>("/health"),
    retry: false,
  });
  const docsQuery = useQuery({
    queryKey: ["documents"],
    queryFn: () => apiRequest<{ documents: StudyDocument[] }>("/documents"),
    retry: false,
  });
  const overviewQuery = useQuery({
    queryKey: ["progress-overview"],
    queryFn: () => apiRequest<ProgressOverview>("/progress/overview"),
    retry: false,
  });
  const recsQuery = useQuery({
    queryKey: ["progress-recommendations"],
    queryFn: () =>
      apiRequest<{ recommendations: ExplainableRecommendation[] }>(
        "/progress/recommendations"
      ),
    retry: false,
  });

  const health = healthQuery.data;
  const documents = docsQuery.data?.documents || [];
  const overview = overviewQuery.data;
  const recommendations = recsQuery.data?.recommendations || [];
  const activeProviderKey = health?.aiService?.llm?.active_provider || "gemini";
  const activeProviderInfo =
    health?.aiService?.llm?.providers?.[activeProviderKey];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user?.name}
          </h1>
          <p className="text-sm text-slate-600">
            Default teaching mode:{" "}
            <span className="font-semibold capitalize">
              {preferences?.defaultTeachingMode || "direct"}
            </span>{" "}
            · Daily flashcard goal: {preferences?.dailyReviewGoal ?? 20} cards
          </p>
        </div>
        <Link
          to="/settings"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 shadow-sm self-start"
        >
          <SettingsIcon className="h-4 w-4" />
          Configure AI & Preferences
        </Link>
      </div>

      {health && !health.aiService.reachable ? (
        <Alert tone="warning" title="Python AI service not reachable">
          The Node API is connected, but FastAPI on port 8000 did not respond. Start
          the AI service to enable PDF indexing, OCR, and AI tutoring.
        </Alert>
      ) : null}

      {health?.aiService.reachable && activeProviderInfo && !activeProviderInfo.configured ? (
        <Alert tone="info" title={`Hosted LLM (${activeProviderKey}) credentials not set`}>
          {activeProviderInfo.setup_hint ||
            "Configure an API key in .env or select Ollama local inference in Settings."}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Backend & Database</span>
            <Database className="h-4 w-4 text-brand-600" />
          </div>
          <p className="text-lg font-bold text-slate-900">
            {health?.database?.connected ? "Connected" : "Checking..."}
          </p>
          <Badge tone={health?.database?.connected ? "success" : "neutral"}>
            Mode: {health?.database?.mode || "unknown"}
          </Badge>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>AI Service & Compute</span>
            <Cpu className="h-4 w-4 text-brand-600" />
          </div>
          <p className="text-lg font-bold text-slate-900">
            {health?.aiService?.reachable ? "Online" : "Offline"}
          </p>
          <Badge tone={health?.aiService?.reachable ? "success" : "warning"}>
            Device: {health?.aiService?.device || "n/a"} · OCR:{" "}
            {health?.aiService?.ocr?.active_engine || "n/a"}
          </Badge>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>LLM Provider</span>
            <Activity className="h-4 w-4 text-brand-600" />
          </div>
          <p className="text-lg font-bold text-slate-900 capitalize">
            {preferences?.preferredLlmProvider || activeProviderKey}
          </p>
          <Badge tone={activeProviderInfo?.configured ? "success" : "warning"}>
            {activeProviderInfo?.configured ? "Credentials present" : "Needs key / local URL"}
          </Badge>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Privacy Policy</span>
            <ShieldCheck className="h-4 w-4 text-brand-600" />
          </div>
          <p className="text-lg font-bold text-slate-900">
            {preferences?.allowHostedAiProcessing ? "Hosted AI Allowed" : "Local-Only Mode"}
          </p>
          <Badge tone="brand">User-isolated workspace</Badge>
        </Card>
      </div>

      {overview ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Continue Learning
              </h2>
              <Link
                to="/progress"
                className="text-xs font-semibold text-brand-600 hover:text-brand-700"
              >
                View Analytics →
              </Link>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-lg font-bold text-slate-900">
                  {overview.stats.dueFlashcardsCount}
                </p>
                <p className="text-[11px] text-slate-500">Due Cards</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-lg font-bold text-slate-900">
                  {overview.stats.avgQuizAccuracy !== null
                    ? `${overview.stats.avgQuizAccuracy}%`
                    : "—"}
                </p>
                <p className="text-[11px] text-slate-500">Quiz Accuracy</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-lg font-bold text-slate-900">
                  {overview.weakTopics.length}
                </p>
                <p className="text-[11px] text-slate-500">Weak Topics</p>
              </div>
            </div>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Recommended Next Actions
            </h2>
            {recommendations.length === 0 ? (
              <p className="text-xs text-slate-500">
                Take a quiz or review flashcards to receive explainable study recommendations.
              </p>
            ) : (
              <div className="space-y-2">
                {recommendations.slice(0, 2).map((rec) => (
                  <div
                    key={rec.topicName}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">
                        {rec.topicName}
                      </p>
                      <p className="text-slate-600 truncate">{rec.reasons[0]}</p>
                    </div>
                    <Link
                      to={
                        rec.actionType === "review_flashcards"
                          ? "/flashcards"
                          : `/quizzes?topic=${encodeURIComponent(rec.topicName)}`
                      }
                      className="shrink-0 font-semibold text-brand-600 hover:underline"
                    >
                      Start →
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {documents.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No study documents uploaded yet"
          description="Upload a PDF in My Documents to unlock semantic search, interactive page reading, and upcoming AI tutoring."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link
                to="/documents"
                className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
              >
                <BookOpen className="h-4 w-4" />
                Open Documents Workspace
              </Link>
              <Link
                to="/settings"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Review AI Settings
              </Link>
            </div>
          }
        />
      ) : (
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Recent Study Documents
            </h2>
            <Link
              to="/documents"
              className="text-xs font-semibold text-brand-600 hover:text-brand-700"
            >
              View all ({documents.length}) →
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {documents.slice(0, 3).map((doc) => (
              <Link
                key={doc._id}
                to={`/documents/${doc._id}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 hover:border-brand-300 hover:bg-brand-50/40 transition space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900">
                    {doc.title}
                  </span>
                  <Badge tone={doc.status === "ready" ? "success" : "brand"}>
                    {doc.status}
                  </Badge>
                </div>
                <p className="text-xs text-slate-500">
                  {doc.pageCount} pages · {doc.chunkCount} indexed chunks
                </p>
              </Link>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
