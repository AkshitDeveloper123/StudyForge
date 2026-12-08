import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { BookOpen, Send, Sparkles } from "lucide-react";
import { apiRequest, ApiClientError } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import type {
  ChatMessageItem,
  ConversationItem,
  ExplanationStyle,
  TeachingMode,
} from "../../types/api";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { VoiceInputButton, VoiceReadAloudButton } from "../voice/VoiceControls";

interface TutorChatPanelProps {
  conversationId: string | null;
  documentIds: string[];
  onConversationCreated?: (conv: ConversationItem) => void;
  onCitationClick?: (documentId: string, pageNumber: number) => void;
  pendingSelection?: { text: string; pageNumber: number } | null;
  onClearPendingSelection?: () => void;
}

export function TutorChatPanel({
  conversationId,
  documentIds,
  onConversationCreated,
  onCitationClick,
  pendingSelection,
  onClearPendingSelection,
}: TutorChatPanelProps) {
  const { preferences } = useAuth();
  const queryClient = useQueryClient();

  const [teachingMode, setTeachingMode] = useState<TeachingMode>(
    preferences?.defaultTeachingMode || "direct"
  );
  const [explanationStyle, setExplanationStyle] = useState<ExplanationStyle>(
    preferences?.defaultExplanationStyle || "detailed"
  );
  const [input, setInput] = useState("");
  const [errorInfo, setErrorInfo] = useState<{
    message: string;
    setupHint?: string;
  } | null>(null);

  const messagesQuery = useQuery({
    queryKey: ["conversation-messages", conversationId],
    queryFn: () =>
      apiRequest<{ conversation: ConversationItem; messages: ChatMessageItem[] }>(
        `/conversations/${conversationId}/messages`
      ),
    enabled: Boolean(conversationId),
  });

  useEffect(() => {
    if (messagesQuery.data?.conversation) {
      setTeachingMode(messagesQuery.data.conversation.teachingMode);
      setExplanationStyle(messagesQuery.data.conversation.explanationStyle);
    }
  }, [messagesQuery.data?.conversation]);

  const modeMutation = useMutation({
    mutationFn: (patch: {
      teachingMode?: TeachingMode;
      explanationStyle?: ExplanationStyle;
    }) => {
      if (!conversationId) return Promise.resolve(null);
      return apiRequest(`/conversations/${conversationId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  const sendMutation = useMutation({
    mutationFn: async (text: string) => {
      setErrorInfo(null);
      let activeConvId = conversationId;
      if (!activeConvId) {
        const created = await apiRequest<{ conversation: ConversationItem }>(
          "/conversations",
          {
            method: "POST",
            body: JSON.stringify({
              documentIds,
              teachingMode,
              explanationStyle,
            }),
          }
        );
        activeConvId = created.conversation._id;
        onConversationCreated?.(created.conversation);
      }

      return apiRequest<{
        conversation: ConversationItem;
        userMessage: ChatMessageItem;
        assistantMessage: ChatMessageItem;
      }>(`/conversations/${activeConvId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          content: text,
          teachingMode,
          explanationStyle,
          documentIds,
          selectedTextContext: pendingSelection?.text,
          selectedPage: pendingSelection?.pageNumber,
        }),
      });
    },
    onSuccess: (res) => {
      setInput("");
      onClearPendingSelection?.();
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
      void queryClient.invalidateQueries({
        queryKey: ["conversation-messages", res.conversation._id],
      });
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        const setupHint =
          err.details && "setupHint" in err.details
            ? String((err.details as unknown as { setupHint?: string }).setupHint || "")
            : undefined;
        setErrorInfo({ message: err.message, setupHint });
      } else {
        setErrorInfo({ message: "Failed to generate tutor response." });
      }
    },
  });

  const handleModeSwitch = (nextMode: TeachingMode) => {
    setTeachingMode(nextMode);
    if (conversationId) {
      modeMutation.mutate({ teachingMode: nextMode });
    }
  };

  const handleStyleChange = (nextStyle: ExplanationStyle) => {
    setExplanationStyle(nextStyle);
    if (conversationId) {
      modeMutation.mutate({ explanationStyle: nextStyle });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || sendMutation.isPending) return;
    sendMutation.mutate(input.trim());
  };

  const messages = messagesQuery.data?.messages || [];

  return (
    <div className="flex flex-col h-full min-h-[480px] rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
        <div
          className="inline-flex rounded-lg bg-slate-200/80 p-0.5"
          role="group"
          aria-label="Teaching mode"
        >
          <button
            type="button"
            onClick={() => handleModeSwitch("direct")}
            className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
              teachingMode === "direct"
                ? "bg-white text-brand-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Direct Teaching
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch("socratic")}
            className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
              teachingMode === "socratic"
                ? "bg-white text-brand-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Socratic Mode
          </button>
        </div>

        <select
          aria-label="Explanation style"
          value={explanationStyle}
          onChange={(e) => handleStyleChange(e.target.value as ExplanationStyle)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-brand-500 focus:outline-none"
        >
          <option value="simple">Simple Explanation</option>
          <option value="detailed">Detailed Explanation</option>
          <option value="exam_oriented">Exam-Oriented</option>
          <option value="step_by_step_derivation">Step-by-Step Derivation</option>
          <option value="examples_analogies">Examples & Analogies</option>
        </select>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/50">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center py-8 px-4 space-y-2">
            <div className="h-10 w-10 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center">
              <Sparkles className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-slate-900">
              {teachingMode === "socratic"
                ? "Socratic Guided Tutoring Ready"
                : "Direct Concept Tutor Ready"}
            </p>
            <p className="text-xs text-slate-500 max-w-sm">
              {teachingMode === "socratic"
                ? "Ask about a concept or share your current attempt — I'll diagnose gaps, offer hints, and guide you step by step."
                : "Ask any question about your selected PDFs for fundamentals, equations, analogies, and page-level citations."}
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg._id}
              className={`flex flex-col ${
                msg.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[90%] rounded-xl px-4 py-3 text-sm space-y-2.5 shadow-sm ${
                  msg.role === "user"
                    ? "bg-brand-600 text-white"
                    : "bg-white border border-slate-200 text-slate-800"
                }`}
              >
                {msg.selectedTextContext ? (
                  <div className="rounded-md bg-black/10 px-2.5 py-1.5 text-xs italic">
                    Excerpt (p. {msg.selectedPage || "?"}): “
                    {msg.selectedTextContext.slice(0, 140)}
                    {msg.selectedTextContext.length > 140 ? "..." : ""}”
                  </div>
                ) : null}

                <div className="whitespace-pre-wrap leading-relaxed">
                  {msg.content}
                </div>

                {msg.role === "assistant" ? (
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="brand">
                          {msg.teachingMode === "socratic" ? "Socratic" : "Direct"}
                        </Badge>
                        {msg.providerUsed ? (
                          <Badge tone="neutral">
                            {msg.providerUsed}
                            {msg.modelUsed ? ` · ${msg.modelUsed}` : ""}
                          </Badge>
                        ) : null}
                      </div>
                      <VoiceReadAloudButton text={msg.content} />
                    </div>

                    {msg.citations && msg.citations.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {msg.citations.map((cit, idx) =>
                          onCitationClick ? (
                            <button
                              key={`${cit.documentId}-${cit.pageNumber}-${idx}`}
                              type="button"
                              onClick={() =>
                                onCitationClick(cit.documentId, cit.pageNumber)
                              }
                              title={cit.snippet}
                              className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-100"
                            >
                              <BookOpen className="h-3 w-3" />
                              {cit.sourceTag ? `[${cit.sourceTag}] ` : ""}
                              {cit.documentTitle} · p.{cit.pageNumber}
                            </button>
                          ) : (
                            <Link
                              key={`${cit.documentId}-${cit.pageNumber}-${idx}`}
                              to={`/documents/${cit.documentId}?page=${cit.pageNumber}`}
                              title={cit.snippet}
                              className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-100"
                            >
                              <BookOpen className="h-3 w-3" />
                              {cit.sourceTag ? `[${cit.sourceTag}] ` : ""}
                              {cit.documentTitle} · p.{cit.pageNumber}
                            </Link>
                          )
                        )}
                      </div>
                    ) : null}

                    {msg.groundingSummary &&
                    (msg.groundingSummary.inDocument ||
                      msg.groundingSummary.limitations) ? (
                      <div className="rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600 space-y-0.5">
                        {msg.groundingSummary.inDocument ? (
                          <p>
                            <strong className="text-slate-700">Sources:</strong>{" "}
                            {msg.groundingSummary.inDocument}
                          </p>
                        ) : null}
                        {msg.groundingSummary.generalBackground &&
                        msg.groundingSummary.generalBackground !== "None" ? (
                          <p>
                            <strong className="text-slate-700">Background:</strong>{" "}
                            {msg.groundingSummary.generalBackground}
                          </p>
                        ) : null}
                        {msg.groundingSummary.limitations &&
                        msg.groundingSummary.limitations !== "None" ? (
                          <p>
                            <strong className="text-amber-700">Gaps:</strong>{" "}
                            {msg.groundingSummary.limitations}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>

      {errorInfo ? (
        <div className="px-4 py-2 border-t border-slate-200 bg-white">
          <Alert tone="warning" title={errorInfo.message}>
            {errorInfo.setupHint ? <span>{errorInfo.setupHint} </span> : null}
            <Link to="/settings" className="underline font-semibold">
              Open Settings
            </Link>
          </Alert>
        </div>
      ) : null}

      {pendingSelection ? (
        <div className="flex items-center justify-between gap-2 border-t border-brand-100 bg-brand-50 px-4 py-1.5 text-xs text-brand-900">
          <span className="truncate">
            Attached passage (p.{pendingSelection.pageNumber}): “
            {pendingSelection.text}”
          </span>
          <button
            type="button"
            onClick={onClearPendingSelection}
            className="font-semibold text-brand-700 hover:underline shrink-0"
          >
            Remove
          </button>
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white p-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            teachingMode === "socratic"
              ? "Ask a question or explain your reasoning..."
              : "Ask anything about your documents..."
          }
          className="flex-1 min-w-[180px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
        <VoiceInputButton
          disabled={sendMutation.isPending}
          onTranscript={(spoken) =>
            setInput((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken))
          }
        />
        <Button type="submit" loading={sendMutation.isPending}>
          <Send className="h-4 w-4" />
          Send
        </Button>
      </form>
    </div>
  );
}
