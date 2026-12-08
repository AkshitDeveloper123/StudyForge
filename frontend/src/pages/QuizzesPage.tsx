import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, HelpCircle, Sparkles, XCircle } from "lucide-react";
import { apiRequest, ApiClientError } from "../api/client";
import { ExportButtons } from "../components/export/ExportButtons";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { Input } from "../components/ui/Input";
import type {
  QuestionItem,
  QuizAttemptReviewItem,
  QuizItem,
  StudyDocument,
} from "../types/api";

const QUESTION_TYPE_OPTIONS = [
  { id: "mcq_single", label: "Single MCQ" },
  { id: "mcq_multi", label: "Multi MCQ" },
  { id: "true_false", label: "True/False" },
  { id: "fill_blank", label: "Fill Blank" },
  { id: "short_answer", label: "Short Answer" },
  { id: "conceptual", label: "Conceptual" },
  { id: "application", label: "Application" },
];

export function QuizzesPage() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [topicFocus, setTopicFocus] = useState(searchParams.get("topic") || "");
  const [difficulty, setDifficulty] = useState("mixed");
  const [numQuestions, setNumQuestions] = useState(5);
  const [questionTypes, setQuestionTypes] = useState<string[]>([
    "mcq_single",
    "true_false",
    "short_answer",
  ]);
  const [practiceRevealAllowed, setPracticeRevealAllowed] = useState(false);

  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [reviewData, setReviewData] = useState<{
    accuracyPercent: number;
    totalScore: number;
    maxScore: number;
    review: QuizAttemptReviewItem[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const docsQuery = useQuery({
    queryKey: ["documents"],
    queryFn: () => apiRequest<{ documents: StudyDocument[] }>("/documents"),
  });

  const quizzesQuery = useQuery({
    queryKey: ["quizzes"],
    queryFn: () => apiRequest<{ quizzes: QuizItem[] }>("/quizzes"),
  });

  const activeQuizQuery = useQuery({
    queryKey: ["quiz", activeQuizId],
    queryFn: () =>
      apiRequest<{ quiz: QuizItem; questions: QuestionItem[] }>(
        `/quizzes/${activeQuizId}`
      ),
    enabled: Boolean(activeQuizId),
  });

  const generateMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ quiz: QuizItem }>("/quizzes/generate", {
        method: "POST",
        body: JSON.stringify({
          documentIds: selectedDocIds,
          topicFocus: topicFocus.trim() || undefined,
          difficulty,
          numQuestions,
          questionTypes,
          practiceRevealAllowed,
        }),
      }),
    onSuccess: (res) => {
      setError(null);
      setReviewData(null);
      setAnswers({});
      setActiveQuizId(res.quiz._id);
      void queryClient.invalidateQueries({ queryKey: ["quizzes"] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : "Quiz generation failed.");
    },
  });

  const submitMutation = useMutation({
    mutationFn: () => {
      const qs = activeQuizQuery.data?.questions || [];
      return apiRequest<{
        attempt: { accuracyPercent: number; totalScore: number; maxScore: number };
        review: QuizAttemptReviewItem[];
      }>(`/quizzes/${activeQuizId}/attempts`, {
        method: "POST",
        body: JSON.stringify({
          answers: qs.map((q) => ({
            questionId: q._id,
            userResponse: answers[q._id] ?? "",
          })),
          durationSeconds: 120,
        }),
      });
    },
    onSuccess: (res) => {
      setReviewData({
        accuracyPercent: res.attempt.accuracyPercent,
        totalScore: res.attempt.totalScore,
        maxScore: res.attempt.maxScore,
        review: res.review,
      });
      void queryClient.invalidateQueries({ queryKey: ["progress-overview"] });
    },
  });

  const readyDocs = (docsQuery.data?.documents || []).filter((d) => d.status === "ready");
  const quizzes = quizzesQuery.data?.quizzes || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          AI Quiz Generator & Practice
        </h1>
        <p className="text-sm text-slate-600">
          Generate multi-format quizzes grounded in your PDFs. Answers stay hidden until submission unless practice preview is enabled.
        </p>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}

      <Card className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {readyDocs.map((doc) => {
            const active = selectedDocIds.includes(doc._id);
            return (
              <button
                key={doc._id}
                type="button"
                onClick={() =>
                  setSelectedDocIds((prev) =>
                    active ? prev.filter((x) => x !== doc._id) : [...prev, doc._id]
                  )
                }
                className={`rounded-full border px-3 py-1 text-xs ${
                  active
                    ? "border-brand-600 bg-brand-50 font-semibold text-brand-700"
                    : "border-slate-200 bg-slate-50 text-slate-600"
                }`}
              >
                {doc.title}
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 sm:grid-cols-4 items-end">
          <Input
            label="Topic Focus (optional)"
            placeholder="e.g., Thermodynamics"
            value={topicFocus}
            onChange={(e) => setTopicFocus(e.target.value)}
          />
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Difficulty
            </label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="mixed">Mixed</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
          <Input
            label="Questions"
            type="number"
            min={1}
            max={20}
            value={numQuestions}
            onChange={(e) => setNumQuestions(Number(e.target.value))}
          />
          <Button
            disabled={selectedDocIds.length === 0 || questionTypes.length === 0}
            loading={generateMutation.isPending}
            onClick={() => generateMutation.mutate()}
          >
            <Sparkles className="h-4 w-4" />
            Generate Quiz
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {QUESTION_TYPE_OPTIONS.map((opt) => {
            const checked = questionTypes.includes(opt.id);
            return (
              <label
                key={opt.id}
                className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setQuestionTypes((prev) =>
                      checked ? prev.filter((t) => t !== opt.id) : [...prev, opt.id]
                    )
                  }
                />
                {opt.label}
              </label>
            );
          })}
          <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={practiceRevealAllowed}
              onChange={(e) => setPracticeRevealAllowed(e.target.checked)}
            />
            Practice mode (allow peeking answers)
          </label>
        </div>
      </Card>

      {quizzes.length === 0 ? (
        <EmptyState
          icon={<HelpCircle className="h-6 w-6" />}
          title="No quizzes created yet"
          description="Select a document above and generate a custom quiz to test your mastery."
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-2.5">
            {quizzes.map((q) => (
              <Card
                key={q._id}
                className={`p-4 cursor-pointer ${
                  activeQuizId === q._id ? "border-brand-500 ring-1 ring-brand-500" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveQuizId(q._id);
                    setReviewData(null);
                    setAnswers({});
                  }}
                  className="w-full text-left"
                >
                  <p className="text-sm font-semibold text-slate-900">{q.title}</p>
                  <p className="text-xs text-slate-500 capitalize">
                    {q.difficulty} · {q.questionIds.length} questions
                  </p>
                </button>
              </Card>
            ))}
          </div>

          <div className="lg:col-span-8">
            {activeQuizQuery.data ? (
              <Card className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {activeQuizQuery.data.quiz.title}
                    </h2>
                    <Badge tone="brand">
                      {activeQuizQuery.data.questions.length} items
                    </Badge>
                  </div>
                  <ExportButtons
                    targetType="quiz"
                    targetId={activeQuizQuery.data.quiz._id}
                    formats={["pdf", "docx", "csv", "json"]}
                  />
                </div>

                {reviewData ? (
                  <div className="space-y-4">
                    <Alert
                      tone={reviewData.accuracyPercent >= 70 ? "success" : "warning"}
                      title={`Score: ${reviewData.totalScore} / ${reviewData.maxScore} (${reviewData.accuracyPercent}%)`}
                    >
                      Mastery scores have been updated from this quiz attempt.
                    </Alert>

                    {reviewData.review.map((item, idx) => (
                      <div
                        key={item.questionId}
                        className="rounded-xl border border-slate-200 p-4 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-500">
                            Q{idx + 1} · {item.topicName}
                          </span>
                          {item.isCorrect ? (
                            <Badge tone="success">
                              <CheckCircle2 className="h-3 w-3" /> Correct
                            </Badge>
                          ) : (
                            <Badge tone="danger">
                              <XCircle className="h-3 w-3" /> Incorrect
                            </Badge>
                          )}
                        </div>
                        <p className="text-sm font-medium text-slate-900">
                          {item.prompt}
                        </p>
                        <p className="text-xs text-slate-600">
                          <strong>Your answer:</strong>{" "}
                          {Array.isArray(item.userResponse)
                            ? item.userResponse.join(", ")
                            : item.userResponse || "(blank)"}
                        </p>
                        <p className="text-xs text-emerald-700">
                          <strong>Correct / Reference:</strong>{" "}
                          {Array.isArray(item.correctAnswer)
                            ? item.correctAnswer.join(", ")
                            : item.correctAnswer}
                        </p>
                        {item.explanation ? (
                          <p className="text-xs text-slate-700 bg-slate-50 rounded p-2">
                            {item.explanation}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-5">
                    {activeQuizQuery.data.questions.map((q, idx) => (
                      <div
                        key={q._id}
                        className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span>
                            Q{idx + 1} · {q.topicName}
                          </span>
                          <Badge tone="neutral">{q.difficulty}</Badge>
                        </div>
                        <p className="text-sm font-semibold text-slate-900">
                          {q.prompt}
                        </p>

                        {q.questionType === "mcq_single" ||
                        q.questionType === "true_false" ? (
                          <div className="space-y-1.5">
                            {q.options.map((opt) => (
                              <label
                                key={opt}
                                className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer"
                              >
                                <input
                                  type="radio"
                                  name={q._id}
                                  checked={answers[q._id] === opt}
                                  onChange={() =>
                                    setAnswers((prev) => ({ ...prev, [q._id]: opt }))
                                  }
                                />
                                {opt}
                              </label>
                            ))}
                          </div>
                        ) : q.questionType === "mcq_multi" ? (
                          <div className="space-y-1.5">
                            {q.options.map((opt) => {
                              const current = Array.isArray(answers[q._id])
                                ? (answers[q._id] as string[])
                                : [];
                              const checked = current.includes(opt);
                              return (
                                <label
                                  key={opt}
                                  className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const next = checked
                                        ? current.filter((x) => x !== opt)
                                        : [...current, opt];
                                      setAnswers((prev) => ({
                                        ...prev,
                                        [q._id]: next,
                                      }));
                                    }}
                                  />
                                  {opt}
                                </label>
                              );
                            })}
                          </div>
                        ) : (
                          <textarea
                            rows={q.questionType === "fill_blank" ? 1 : 3}
                            placeholder="Type your answer..."
                            value={String(answers[q._id] || "")}
                            onChange={(e) =>
                              setAnswers((prev) => ({
                                ...prev,
                                [q._id]: e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"
                          />
                        )}

                        {activeQuizQuery.data?.quiz.practiceRevealAllowed &&
                        q.correctAnswer !== undefined ? (
                          <details className="text-xs text-slate-600">
                            <summary className="cursor-pointer font-semibold text-brand-700">
                              Reveal Practice Answer
                            </summary>
                            <p className="mt-1">
                              {Array.isArray(q.correctAnswer)
                                ? q.correctAnswer.join(", ")
                                : q.correctAnswer}{" "}
                              — {q.explanation}
                            </p>
                          </details>
                        ) : null}
                      </div>
                    ))}

                    <Button
                      loading={submitMutation.isPending}
                      onClick={() => submitMutation.mutate()}
                    >
                      Submit Quiz Answers
                    </Button>
                  </div>
                )}
              </Card>
            ) : (
              <Card>
                <p className="text-sm text-slate-500">
                  Select a quiz from the left to begin practicing.
                </p>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
