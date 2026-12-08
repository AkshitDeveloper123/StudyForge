import React, { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, BookOpen, MessageSquareText, Search, Sparkles } from "lucide-react";
import { apiRequest, ApiClientError } from "../api/client";
import { PdfReader } from "../components/pdf/PdfReader";
import { TutorChatPanel } from "../components/tutor/TutorChatPanel";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import type {
  ConversationItem,
  DocumentChunkItem,
  DocumentStatusResponse,
  ExplainSelectionResponse,
  RetrievedChunkResult,
} from "../types/api";

export function DocumentWorkspacePage() {
  const { id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const initialPage = Number(searchParams.get("page") || "1");

  const [targetPage, setTargetPage] = useState<number>(
    Number.isFinite(initialPage) && initialPage >= 1 ? initialPage : 1
  );
  const [currentPage, setCurrentPage] = useState<number>(targetPage);
  const [activeTab, setActiveTab] = useState<
    "tutor" | "search" | "chunks" | "extractive_qa"
  >("tutor");
  const [qaQuestion, setQaQuestion] = useState("");
  const [qaResult, setQaResult] = useState<{
    answer: string;
    score: number;
    page_number: number | null;
    context_snippet?: string;
  } | null>(null);
  const [qaError, setQaError] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<"pdf" | "tools">("pdf");

  const [convId, setConvId] = useState<string | null>(null);
  const [pendingSelection, setPendingSelection] = useState<{
    text: string;
    pageNumber: number;
  } | null>(null);
  const [selectionExplainResult, setSelectionExplainResult] =
    useState<ExplainSelectionResponse | null>(null);
  const [selectionExplainError, setSelectionExplainError] = useState<string | null>(
    null
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [searchMode, setSearchMode] = useState<"semantic" | "keyword">("semantic");
  const [semanticHits, setSemanticHits] = useState<RetrievedChunkResult[] | null>(
    null
  );
  const [keywordHits, setKeywordHits] = useState<DocumentChunkItem[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedPassage, setSelectedPassage] = useState<{
    text: string;
    pageNumber: number;
  } | null>(null);

  useEffect(() => {
    if (Number.isFinite(initialPage) && initialPage >= 1) {
      setTargetPage(initialPage);
    }
  }, [initialPage]);

  const statusQuery = useQuery({
    queryKey: ["document-status", id],
    queryFn: () => apiRequest<DocumentStatusResponse>(`/documents/${id}/status`),
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === "queued" || status === "processing" ? 2000 : false;
    },
  });

  const pageChunksQuery = useQuery({
    queryKey: ["document-chunks", id, currentPage],
    queryFn: () =>
      apiRequest<{ chunks: DocumentChunkItem[] }>(
        `/documents/${id}/chunks?page=${currentPage}`
      ),
    enabled: Boolean(id) && statusQuery.data?.status === "ready",
  });

  const searchMutation = useMutation({
    mutationFn: async (overrideQuery?: string) => {
      const q = (overrideQuery ?? searchQuery).trim();
      if (!q) return;
      setSearchError(null);
      if (searchMode === "semantic") {
        const res = await apiRequest<{ results: RetrievedChunkResult[] }>(
          "/documents/search",
          {
            method: "POST",
            body: JSON.stringify({ query: q, documentIds: [id], topK: 8 }),
          }
        );
        setSemanticHits(res.results);
        setKeywordHits(null);
      } else {
        const res = await apiRequest<{ chunks: DocumentChunkItem[] }>(
          `/documents/${id}/chunks?q=${encodeURIComponent(q)}`
        );
        setKeywordHits(res.chunks);
        setSemanticHits(null);
      }
    },
    onError: (err) => {
      setSearchError(
        err instanceof ApiClientError ? err.message : "Search failed."
      );
    },
  });

  const explainSelectionMutation = useMutation({
    mutationFn: async (actionType: "explain" | "summarize" | "examples" | "quiz") => {
      if (!selectedPassage) throw new Error("No passage selected");
      setSelectionExplainError(null);
      return apiRequest<ExplainSelectionResponse>(
        `/documents/${id}/explain-selection`,
        {
          method: "POST",
          body: JSON.stringify({
            selectedText: selectedPassage.text,
            pageNumber: selectedPassage.pageNumber,
            actionType,
          }),
        }
      );
    },
    onSuccess: (res) => {
      setSelectionExplainResult(res);
      setActiveTab("tutor");
      setMobilePane("tools");
    },
    onError: (err) => {
      setSelectionExplainError(
        err instanceof ApiClientError ? err.message : "Passage AI action failed."
      );
      setActiveTab("tutor");
      setMobilePane("tools");
    },
  });

  const qaMutation = useMutation({
    mutationFn: () =>
      apiRequest<{
        answer: string;
        score: number;
        page_number: number | null;
        context_snippet?: string;
      }>("/ml/extractive-qa", {
        method: "POST",
        body: JSON.stringify({
          question: qaQuestion.trim(),
          documentIds: [id],
        }),
      }),
    onSuccess: (res) => {
      setQaError(null);
      setQaResult(res);
    },
    onError: (err) => {
      setQaError(
        err instanceof ApiClientError ? err.message : "Extractive QA failed."
      );
    },
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    searchMutation.mutate(undefined);
  };

  const doc = statusQuery.data?.document;

  if (statusQuery.isLoading) {
    return (
      <Card>
        <p className="text-sm text-slate-500">Loading document workspace...</p>
      </Card>
    );
  }

  if (statusQuery.isError || !doc) {
    return (
      <div className="space-y-4">
        <Link
          to="/documents"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to My Documents
        </Link>
        <Alert tone="error">Document not found or inaccessible.</Alert>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Link
            to="/documents"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            My Documents
          </Link>
          <h1 className="truncate text-xl font-bold text-slate-900">
            {doc.title}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={doc.status === "ready" ? "success" : "brand"}>
            {doc.status}
          </Badge>
          {doc.pageCount > 0 ? <Badge tone="neutral">{doc.pageCount} pages</Badge> : null}
          {doc.ocrPagesCount > 0 ? (
            <Badge tone="brand">{doc.ocrPagesCount} OCR</Badge>
          ) : null}
        </div>
      </div>

      {doc.status === "queued" || doc.status === "processing" ? (
        <Alert tone="info" title={statusQuery.data?.currentStep}>
          Processing progress: {statusQuery.data?.progressPercent ?? 25}%
        </Alert>
      ) : null}

      {doc.status === "failed" ? (
        <Alert tone="error" title="Processing failed">
          {doc.errorMessage || "Could not extract or index this PDF."}
        </Alert>
      ) : null}

      {selectedPassage ? (
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-brand-900">
              Selected passage (Page {selectedPassage.pageNumber})
            </p>
            <p className="truncate text-xs text-brand-800">
              “{selectedPassage.text}”
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <Button
              size="sm"
              loading={explainSelectionMutation.isPending}
              onClick={() => explainSelectionMutation.mutate("explain")}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Explain
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={explainSelectionMutation.isPending}
              onClick={() => explainSelectionMutation.mutate("summarize")}
            >
              Summarize
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={explainSelectionMutation.isPending}
              onClick={() => explainSelectionMutation.mutate("examples")}
            >
              Examples
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={explainSelectionMutation.isPending}
              onClick={() => explainSelectionMutation.mutate("quiz")}
            >
              Quiz Passage
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setPendingSelection(selectedPassage);
                setActiveTab("tutor");
                setMobilePane("tools");
              }}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              Ask in Chat
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedPassage(null)}
            >
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex gap-2 lg:hidden">
        <Button
          variant={mobilePane === "pdf" ? "primary" : "secondary"}
          size="sm"
          onClick={() => setMobilePane("pdf")}
        >
          PDF Reader
        </Button>
        <Button
          variant={mobilePane === "tools" ? "primary" : "secondary"}
          size="sm"
          onClick={() => setMobilePane("tools")}
        >
          AI Tutor & Search
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div
          className={`lg:col-span-7 ${mobilePane === "pdf" ? "block" : "hidden lg:block"}`}
        >
          <PdfReader
            documentId={doc._id}
            targetPage={targetPage}
            onPageChange={setCurrentPage}
            onSelectText={setSelectedPassage}
          />
        </div>

        <div
          className={`lg:col-span-5 ${mobilePane === "tools" ? "block" : "hidden lg:block"}`}
        >
          <Card className="space-y-4">
            <div className="flex flex-wrap gap-1.5 border-b border-slate-100 pb-3">
              <button
                type="button"
                onClick={() => setActiveTab("tutor")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === "tutor"
                    ? "bg-brand-50 text-brand-700"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                AI Tutor
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("search")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === "search"
                    ? "bg-brand-50 text-brand-700"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                Search & Citations
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("chunks")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === "chunks"
                    ? "bg-brand-50 text-brand-700"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                Page {currentPage} Chunks
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("extractive_qa")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === "extractive_qa"
                    ? "bg-brand-50 text-brand-700"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                DistilBERT QA
              </button>
            </div>

            {activeTab === "tutor" ? (
              <div className="space-y-3">
                {selectionExplainError ? (
                  <Alert tone="warning" title="Selection AI Action">
                    {selectionExplainError}
                  </Alert>
                ) : null}

                {selectionExplainResult ? (
                  <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-brand-900">
                        Passage Action Result
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectionExplainResult(null)}
                        className="text-slate-500 hover:text-slate-800"
                      >
                        Close
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap text-slate-800 leading-relaxed">
                      {selectionExplainResult.answerMarkdown}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectionExplainResult.citations.map((c, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setTargetPage(c.pageNumber)}
                          className="inline-flex items-center gap-1 rounded bg-white border border-brand-200 px-2 py-0.5 text-[11px] font-semibold text-brand-700"
                        >
                          <BookOpen className="h-3 w-3" />
                          Page {c.pageNumber}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="h-[58vh]">
                  <TutorChatPanel
                    conversationId={convId}
                    documentIds={[doc._id]}
                    onConversationCreated={(conv: ConversationItem) =>
                      setConvId(conv._id)
                    }
                    onCitationClick={(_docId, page) => setTargetPage(page)}
                    pendingSelection={pendingSelection}
                    onClearPendingSelection={() => setPendingSelection(null)}
                  />
                </div>
              </div>
            ) : activeTab === "search" ? (
              <div className="space-y-4">
                <form onSubmit={handleSearch} className="space-y-2.5">
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setSearchMode("semantic")}
                      className={`rounded-md px-2.5 py-1 font-medium ${
                        searchMode === "semantic"
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      Semantic (ChromaDB)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSearchMode("keyword")}
                      className={`rounded-md px-2.5 py-1 font-medium ${
                        searchMode === "keyword"
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      Keyword Match
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Search concepts or phrases in this PDF..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    />
                    <Button type="submit" loading={searchMutation.isPending}>
                      <Search className="h-4 w-4" />
                    </Button>
                  </div>
                </form>

                {searchError ? <Alert tone="error">{searchError}</Alert> : null}

                {semanticHits !== null ? (
                  <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
                    {semanticHits.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        No matching passages found.
                      </p>
                    ) : (
                      semanticHits.map((hit) => (
                        <div
                          key={hit.chroma_id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setTargetPage(hit.page_number)}
                                className="rounded bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-brand-700"
                              >
                                Page {hit.page_number}
                              </button>
                              <Badge tone="neutral">
                                {(hit.score * 100).toFixed(0)}% match
                              </Badge>
                              <Badge tone="neutral">{hit.extraction_method}</Badge>
                            </div>
                          </div>
                          <p className="text-xs text-slate-700 leading-relaxed">
                            {hit.text}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}

                {keywordHits !== null ? (
                  <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
                    {keywordHits.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        No exact keyword matches found.
                      </p>
                    ) : (
                      keywordHits.map((chunk) => (
                        <div
                          key={chunk._id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setTargetPage(chunk.pageNumber)}
                              className="rounded bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-brand-700"
                            >
                              Page {chunk.pageNumber}
                            </button>
                            <Badge tone="neutral">{chunk.extractionMethod}</Badge>
                          </div>
                          <p className="text-xs text-slate-700 leading-relaxed">
                            {chunk.previewText}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
            ) : activeTab === "extractive_qa" ? (
              <div className="space-y-4">
                <p className="text-xs text-slate-600">
                  Specialized local extractive span QA powered by our fine-tuned{" "}
                  <strong>DistilBERT (SQuAD)</strong> model — extracts exact answer spans directly from retrieved document passages without generative paraphrasing.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (qaQuestion.trim()) qaMutation.mutate();
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={qaQuestion}
                    onChange={(e) => setQaQuestion(e.target.value)}
                    placeholder="Ask a direct factual question..."
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <Button type="submit" loading={qaMutation.isPending}>
                    Extract Span
                  </Button>
                </form>

                {qaError ? <Alert tone="warning">{qaError}</Alert> : null}

                {qaResult ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <Badge tone="brand">
                        Confidence: {(qaResult.score * 100).toFixed(1)}%
                      </Badge>
                      {qaResult.page_number ? (
                        <button
                          type="button"
                          onClick={() => setTargetPage(qaResult.page_number!)}
                          className="rounded bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white"
                        >
                          Page {qaResult.page_number}
                        </button>
                      ) : null}
                    </div>
                    <p className="text-sm font-bold text-slate-900">
                      {qaResult.answer || "No direct span found in retrieved passages."}
                    </p>
                    {qaResult.context_snippet ? (
                      <p className="text-xs text-slate-600">
                        Source context: {qaResult.context_snippet}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[60vh] overflow-y-auto pr-1">
                {pageChunksQuery.isLoading ? (
                  <p className="text-sm text-slate-500">Loading page chunks...</p>
                ) : (pageChunksQuery.data?.chunks || []).length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No indexed chunks recorded on page {currentPage}.
                  </p>
                ) : (
                  (pageChunksQuery.data?.chunks || []).map((chunk) => (
                    <div
                      key={chunk._id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>Chunk #{chunk.chunkIndex + 1}</span>
                        <Badge tone="neutral">{chunk.extractionMethod}</Badge>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {chunk.previewText}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
