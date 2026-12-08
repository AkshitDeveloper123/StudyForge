import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { TrendingUp } from "lucide-react";
import { apiRequest } from "../api/client";
import { ExportButtons } from "../components/export/ExportButtons";
import { Badge } from "../components/ui/Badge";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import type { ExplainableRecommendation, ProgressOverview } from "../types/api";

export function ProgressPage() {
  const overviewQuery = useQuery({
    queryKey: ["progress-overview"],
    queryFn: () => apiRequest<ProgressOverview>("/progress/overview"),
  });

  const recsQuery = useQuery({
    queryKey: ["progress-recommendations"],
    queryFn: () =>
      apiRequest<{
        algorithmSource: string;
        recommendations: ExplainableRecommendation[];
      }>("/progress/recommendations"),
  });

  const data = overviewQuery.data;
  const recs = recsQuery.data?.recommendations || [];

  if (overviewQuery.isLoading) {
    return (
      <Card>
        <p className="text-sm text-slate-500">Loading learning analytics...</p>
      </Card>
    );
  }

  const stats = data?.stats;
  const masteryBars = (data?.topicMasteries || []).map((m) => ({
    topic: m.topicName,
    masteryPct: Math.round(m.masteryScore * 100),
    confidence: m.confidence,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Learning Progress & Revision Intelligence
          </h1>
          <p className="text-sm text-slate-600">
            Mastery estimates computed solely from your real quiz attempts, flashcard recall history, and recency.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">
            Engine: {recsQuery.data?.algorithmSource || "heuristic_explainable_v1"}
          </Badge>
          <ExportButtons targetType="progress" formats={["pdf", "csv", "json"]} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <p className="text-xs text-slate-500">Documents Studied</p>
          <p className="text-2xl font-bold text-slate-900">
            {stats?.documentsStudied ?? 0}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Topics Explored</p>
          <p className="text-2xl font-bold text-slate-900">
            {stats?.topicsExplored ?? 0}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Quiz Accuracy</p>
          <p className="text-2xl font-bold text-slate-900">
            {stats?.avgQuizAccuracy !== null && stats?.avgQuizAccuracy !== undefined
              ? `${stats.avgQuizAccuracy}%`
              : "N/A"}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Due Flashcards</p>
          <p className="text-2xl font-bold text-slate-900">
            {stats?.dueFlashcardsCount ?? 0}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Study Time</p>
          <p className="text-2xl font-bold text-slate-900">
            {stats?.totalStudyMinutes ?? 0} min
          </p>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            Quiz Accuracy Over Time
          </h2>
          {data && data.accuracyTrend.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.accuracyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="accuracyPercent"
                    stroke="#4f46e5"
                    fill="#e0e7ff"
                    name="Accuracy %"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-sm text-slate-500 py-10 text-center">
              Complete at least one quiz to visualize your accuracy trend.
            </p>
          )}
        </Card>

        <Card className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            Topic Mastery Estimates
          </h2>
          {masteryBars.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={masteryBars}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="topic" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="masteryPct" fill="#4f46e5" name="Mastery %" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-sm text-slate-500 py-10 text-center">
              Practice quizzes or review flashcards to build topic mastery scores.
            </p>
          )}
        </Card>
      </div>

      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Explainable Revision Recommendations
          </h2>
          <span className="text-xs text-slate-500">
            Heuristic algorithm — every suggestion shows supporting evidence
          </span>
        </div>

        {recs.length === 0 ? (
          <EmptyState
            icon={<TrendingUp className="h-6 w-6" />}
            title="No revision alerts yet"
            description="As you take quizzes and review flashcards, StudyForge will highlight weak topics, overdue cards, and retention risks with full explanations."
          />
        ) : (
          <div className="space-y-3">
            {recs.map((rec) => (
              <div
                key={rec.topicName}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {rec.topicName}
                    </span>
                    <Badge tone={rec.masteryScore < 0.55 ? "danger" : "warning"}>
                      Mastery {Math.round(rec.masteryScore * 100)}% · Confidence:{" "}
                      {rec.confidence}
                    </Badge>
                  </div>
                  <ul className="list-disc pl-5 text-xs text-slate-700 space-y-0.5">
                    {rec.reasons.map((reason, i) => (
                      <li key={i}>{reason}</li>
                    ))}
                  </ul>
                </div>

                <Link
                  to={
                    rec.actionType === "review_flashcards"
                      ? "/flashcards"
                      : `/quizzes?topic=${encodeURIComponent(rec.topicName)}`
                  }
                  className="shrink-0 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                >
                  {rec.actionType === "review_flashcards"
                    ? "Review Due Cards"
                    : "Practice Topic Quiz"}
                </Link>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
