import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest, ApiClientError } from "../api/client";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { useAuth } from "../context/AuthContext";
import type {
  AiServiceHealth,
  ExplanationStyle,
  PreferredLlmProvider,
  TeachingMode,
  UserLearningPreferences,
} from "../types/api";

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { preferences, setPreferences } = useAuth();
  const [demoLoading, setDemoLoading] = useState(false);

  const [defaultTeachingMode, setDefaultTeachingMode] =
    useState<TeachingMode>("direct");
  const [defaultExplanationStyle, setDefaultExplanationStyle] =
    useState<ExplanationStyle>("detailed");
  const [preferredLlmProvider, setPreferredLlmProvider] =
    useState<PreferredLlmProvider>("gemini");
  const [allowHostedAiProcessing, setAllowHostedAiProcessing] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [ttsRate, setTtsRate] = useState(1.0);
  const [dailyReviewGoal, setDailyReviewGoal] = useState(20);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(
    null
  );

  useEffect(() => {
    if (preferences) {
      setDefaultTeachingMode(preferences.defaultTeachingMode);
      setDefaultExplanationStyle(preferences.defaultExplanationStyle);
      setPreferredLlmProvider(preferences.preferredLlmProvider);
      setAllowHostedAiProcessing(preferences.allowHostedAiProcessing);
      setVoiceEnabled(preferences.voiceEnabled);
      setTtsRate(preferences.ttsRate);
      setDailyReviewGoal(preferences.dailyReviewGoal);
    }
  }, [preferences]);

  const aiStatusQuery = useQuery({
    queryKey: ["ai-status"],
    queryFn: () => apiRequest<{ aiService: AiServiceHealth }>("/settings/ai-status"),
    retry: false,
  });

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setSaving(true);
    try {
      const res = await apiRequest<{ preferences: UserLearningPreferences }>(
        "/settings",
        {
          method: "PUT",
          body: JSON.stringify({
            defaultTeachingMode,
            defaultExplanationStyle,
            preferredLlmProvider,
            allowHostedAiProcessing,
            voiceEnabled,
            ttsRate,
            dailyReviewGoal,
          }),
        }
      );
      setPreferences(res.preferences);
      setMessage({ tone: "success", text: "Learning preferences saved." });
    } catch (err) {
      setMessage({
        tone: "error",
        text:
          err instanceof ApiClientError
            ? err.message
            : "Failed to save settings.",
      });
    } finally {
      setSaving(false);
    }
  }

  const ai = aiStatusQuery.data?.aiService;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Settings & AI Provider Status
        </h1>
        <p className="text-sm text-slate-600">
          Configure teaching defaults, privacy consent for external AI services, and inspect server AI readiness. API keys are kept strictly on the server via environment variables.
        </p>
      </div>

      <Card>
        <h2 className="text-base font-semibold text-slate-900 mb-3">
          Server AI Diagnostics
        </h2>
        {aiStatusQuery.isLoading ? (
          <p className="text-sm text-slate-500">Checking AI service status...</p>
        ) : !ai?.reachable ? (
          <Alert tone="warning" title="AI service unreachable">
            {ai?.error || "Start the Python FastAPI AI service on port 8000 to inspect providers, OCR engines, and ML models."}
          </Alert>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge tone="success">Python {ai.python_version}</Badge>
              <Badge tone="brand">Compute: {ai.device}</Badge>
              <Badge tone={ai.ocr?.active_engine !== "unavailable" ? "success" : "warning"}>
                OCR: {ai.ocr?.active_engine}
              </Badge>
              <Badge tone={ai.specialized_models?.distilbert_qa?.ready ? "success" : "neutral"}>
                DistilBERT QA: {ai.specialized_models?.distilbert_qa?.ready ? "Ready" : "Not trained yet"}
              </Badge>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 pt-2">
              {Object.entries(ai.llm?.providers || {}).map(([key, info]) => (
                <div
                  key={key}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800 capitalize">
                      {key.replace("_", " ")}
                    </span>
                    <Badge tone={info.configured ? "success" : "warning"}>
                      {info.configured ? "Configured" : "Not set"}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600">Model: {info.model}</p>
                  {info.setup_hint ? (
                    <p className="text-xs text-amber-700">{info.setup_hint}</p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card>
        <form onSubmit={handleSave} className="space-y-5">
          <h2 className="text-base font-semibold text-slate-900">
            Learning & Privacy Preferences
          </h2>

          {message ? (
            <Alert tone={message.tone}>{message.text}</Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="teachingMode"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Default Teaching Mode
              </label>
              <select
                id="teachingMode"
                value={defaultTeachingMode}
                onChange={(e) => setDefaultTeachingMode(e.target.value as TeachingMode)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
              >
                <option value="direct">Direct Teaching</option>
                <option value="socratic">Socratic Tutoring</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="explanationStyle"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Default Explanation Style
              </label>
              <select
                id="explanationStyle"
                value={defaultExplanationStyle}
                onChange={(e) =>
                  setDefaultExplanationStyle(e.target.value as ExplanationStyle)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
              >
                <option value="simple">Simple & Clear</option>
                <option value="detailed">Detailed</option>
                <option value="exam_oriented">Exam-Oriented</option>
                <option value="step_by_step_derivation">Step-by-Step Derivation</option>
                <option value="examples_analogies">Examples & Analogies</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="preferredProvider"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Preferred AI Provider
              </label>
              <select
                id="preferredProvider"
                value={preferredLlmProvider}
                onChange={(e) =>
                  setPreferredLlmProvider(e.target.value as PreferredLlmProvider)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
              >
                <option value="gemini">Google Gemini (Hosted)</option>
                <option value="openai_compatible">OpenAI-Compatible (Hosted)</option>
                <option value="ollama">Ollama (Local)</option>
                <option value="local_only">Local Only (No Hosted LLM)</option>
              </select>
            </div>

            <Input
              label="Daily Flashcard Review Goal"
              type="number"
              min={5}
              max={200}
              value={dailyReviewGoal}
              onChange={(e) => setDailyReviewGoal(Number(e.target.value))}
            />

            <Input
              label="Text-to-Speech Rate (0.5x – 2.0x)"
              type="number"
              step={0.1}
              min={0.5}
              max={2.0}
              value={ttsRate}
              onChange={(e) => setTtsRate(Number(e.target.value))}
            />
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowHostedAiProcessing}
                onChange={(e) => setAllowHostedAiProcessing(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span className="text-sm text-slate-700">
                <strong className="font-semibold text-slate-900 block">
                  Allow sending retrieved document excerpts to hosted LLM APIs
                </strong>
                Disable this to restrict StudyForge to local-only operations and block outbound hosted LLM calls.
              </span>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={voiceEnabled}
                onChange={(e) => setVoiceEnabled(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span className="text-sm text-slate-700">
                <strong className="font-semibold text-slate-900 block">
                  Enable Voice Learning Controls
                </strong>
                Allows push-to-talk speech input and read-aloud TTS playback where supported by your browser.
              </span>
            </label>
          </div>

          <div className="pt-2">
            <Button type="submit" loading={saving}>
              Save Preferences
            </Button>
          </div>
        </form>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Optional Demo Sample Workspace
        </h2>
        <p className="text-xs text-slate-600">
          Load an explicitly labeled <strong>[DEMO]</strong> sample PDF, note, flashcard deck, and topic graph for evaluation without altering real study activity.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            loading={demoLoading}
            onClick={async () => {
              setDemoLoading(true);
              try {
                await apiRequest("/settings/demo-seed", { method: "POST" });
                void queryClient.invalidateQueries();
                setMessage({
                  tone: "success",
                  text: "Loaded explicitly labeled [DEMO] sample data.",
                });
              } finally {
                setDemoLoading(false);
              }
            }}
          >
            Load Demo Data
          </Button>
          <Button
            type="button"
            variant="ghost"
            loading={demoLoading}
            onClick={async () => {
              setDemoLoading(true);
              try {
                await apiRequest("/settings/demo-seed", { method: "DELETE" });
                void queryClient.invalidateQueries();
                setMessage({ tone: "success", text: "Cleared demo workspace data." });
              } finally {
                setDemoLoading(false);
              }
            }}
          >
            Clear Demo Data
          </Button>
        </div>
      </Card>
    </div>
  );
}
