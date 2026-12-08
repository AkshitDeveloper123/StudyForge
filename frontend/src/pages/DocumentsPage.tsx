import React, { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import {
  FileText,
  FolderOpen,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { apiRequest, ApiClientError, getStoredToken } from "../api/client";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { Input } from "../components/ui/Input";
import type { RetrievedChunkResult, StudyDocument } from "../types/api";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api/v1";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSearchDocIds, setSelectedSearchDocIds] = useState<string[]>([]);
  const [searchResults, setSearchResults] = useState<RetrievedChunkResult[] | null>(
    null
  );
  const [searchError, setSearchError] = useState<string | null>(null);

  const [docToDelete, setDocToDelete] = useState<StudyDocument | null>(null);
  const [cascadeDelete, setCascadeDelete] = useState(true);

  const docsQuery = useQuery({
    queryKey: ["documents"],
    queryFn: () => apiRequest<{ documents: StudyDocument[] }>("/documents"),
    refetchInterval: (query) => {
      const docs = query.state.data?.documents || [];
      const anyProcessing = docs.some(
        (d) => d.status === "queued" || d.status === "processing"
      );
      return anyProcessing ? 2000 : false;
    },
  });

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) throw new Error("Choose a PDF file to upload.");
      const formData = new FormData();
      formData.append("file", selectedFile);
      if (title.trim()) {
        formData.append("title", title.trim());
      }

      const token = getStoredToken();
      const response = await fetch(`${API_BASE_URL}/documents/upload`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });

      if (!response.ok) {
        let msg = `Upload failed (${response.status})`;
        try {
          const errJson = (await response.json()) as { error?: { message?: string } };
          if (errJson.error?.message) msg = errJson.error.message;
        } catch {
          // keep default message
        }
        throw new Error(msg);
      }

      return response.json() as Promise<{ document: StudyDocument }>;
    },
    onSuccess: () => {
      setSelectedFile(null);
      setTitle("");
      setUploadError(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (err) => {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ id, cascade }: { id: string; cascade: boolean }) =>
      apiRequest(`/documents/${id}?cascade=${cascade ? "true" : "false"}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setDocToDelete(null);
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });

  const searchMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ query: string; results: RetrievedChunkResult[] }>(
        "/documents/search",
        {
          method: "POST",
          body: JSON.stringify({
            query: searchQuery.trim(),
            documentIds:
              selectedSearchDocIds.length > 0 ? selectedSearchDocIds : undefined,
            topK: 6,
          }),
        }
      ),
    onSuccess: (data) => {
      setSearchError(null);
      setSearchResults(data.results);
    },
    onError: (err) => {
      setSearchError(
        err instanceof ApiClientError ? err.message : "Semantic search failed."
      );
    },
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0] || null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setUploadError("Only PDF files (.pdf) are supported.");
      setSelectedFile(null);
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setUploadError("File exceeds the 25 MB limit.");
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.pdf$/i, ""));
    }
  };

  const handleUploadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    if (!selectedFile) {
      setUploadError("Please select a PDF file first.");
      return;
    }
    uploadMutation.mutate();
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    searchMutation.mutate();
  };

  const documents = docsQuery.data?.documents || [];
  const readyDocs = documents.filter((d) => d.status === "ready");

  const statusTone = (status: StudyDocument["status"]) => {
    if (status === "ready") return "success";
    if (status === "failed") return "danger";
    if (status === "processing") return "brand";
    return "neutral";
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          My Documents
        </h1>
        <p className="text-sm text-slate-600">
          Upload lecture PDFs, textbooks, or research papers. StudyForge extracts text, runs OCR on scanned pages, and builds private semantic indexes.
        </p>
      </div>

      <Card>
        <form onSubmit={handleUploadSubmit} className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Upload Educational PDF
            </h2>
            <span className="text-xs text-slate-500">Max 25 MB · PDF only</span>
          </div>

          {uploadError ? <Alert tone="error">{uploadError}</Alert> : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="pdfUpload"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                PDF File
              </label>
              <input
                ref={fileInputRef}
                id="pdfUpload"
                type="file"
                accept=".pdf,application/pdf"
                onChange={handleFileChange}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-brand-700 hover:file:bg-brand-100"
              />
            </div>

            <Input
              label="Document Title (optional)"
              placeholder="e.g., Operating Systems — Chapter 4"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-end">
            <Button type="submit" loading={uploadMutation.isPending}>
              <Upload className="h-4 w-4" />
              Upload & Process PDF
            </Button>
          </div>
        </form>
      </Card>

      {readyDocs.length > 0 ? (
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Semantic Search Across Your Documents
            </h2>
            <Badge tone="brand">{readyDocs.length} indexed</Badge>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="Ask or search a concept across your PDFs..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
            <Button type="submit" loading={searchMutation.isPending}>
              <Search className="h-4 w-4" />
              Search Library
            </Button>
          </form>

          {readyDocs.length > 1 ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 font-medium">Filter docs:</span>
              {readyDocs.map((doc) => {
                const selected = selectedSearchDocIds.includes(doc._id);
                return (
                  <button
                    key={doc._id}
                    type="button"
                    onClick={() =>
                      setSelectedSearchDocIds((prev) =>
                        selected
                          ? prev.filter((id) => id !== doc._id)
                          : [...prev, doc._id]
                      )
                    }
                    className={`rounded-full border px-2.5 py-1 transition ${
                      selected
                        ? "border-brand-600 bg-brand-50 text-brand-700 font-medium"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {doc.title}
                  </button>
                );
              })}
            </div>
          ) : null}

          {searchError ? <Alert tone="error">{searchError}</Alert> : null}

          {searchResults !== null ? (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              {searchResults.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No matching chunks found across the selected documents.
                </p>
              ) : (
                searchResults.map((hit) => (
                  <div
                    key={hit.chroma_id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {hit.document_title}
                        </span>
                        <Badge tone="brand">Page {hit.page_number}</Badge>
                        <Badge tone="neutral">
                          Score {(hit.score * 100).toFixed(0)}%
                        </Badge>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `/documents/${hit.document_id}?page=${hit.page_number}`
                          )
                        }
                        className="text-xs font-semibold text-brand-600 hover:text-brand-700"
                      >
                        Open at page {hit.page_number} →
                      </button>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed line-clamp-3">
                      {hit.text}
                    </p>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </Card>
      ) : null}

      {docsQuery.isLoading ? (
        <Card>
          <p className="text-sm text-slate-500">Loading your documents...</p>
        </Card>
      ) : documents.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No PDFs uploaded yet"
          description="Upload a course PDF above to start extracting pages, running OCR when needed, and building your searchable study workspace."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {documents.map((doc) => (
            <Card key={doc._id} className="flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-semibold text-slate-900">
                      {doc.title}
                    </h3>
                    <p className="truncate text-xs text-slate-500">
                      {doc.originalFilename} · {formatBytes(doc.fileSizeBytes)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {doc.isDemoData ? <Badge tone="warning">DEMO</Badge> : null}
                    <Badge tone={statusTone(doc.status)}>{doc.status}</Badge>
                  </div>
                </div>

                {doc.status === "ready" ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <Badge tone="neutral">{doc.pageCount} pages</Badge>
                    <Badge tone="neutral">{doc.chunkCount} chunks</Badge>
                    {doc.ocrPagesCount > 0 ? (
                      <Badge tone="brand">{doc.ocrPagesCount} OCR pages</Badge>
                    ) : null}
                  </div>
                ) : doc.status === "failed" ? (
                  <Alert tone="error" className="text-xs">
                    {doc.errorMessage || "Document ingestion failed."}
                  </Alert>
                ) : (
                  <p className="text-xs text-brand-700">
                    Extracting text and indexing embeddings...
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <Link
                  to={`/documents/${doc._id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Open Reader
                </Link>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setCascadeDelete(true);
                    setDocToDelete(doc);
                  }}
                  aria-label={`Delete ${doc.title}`}
                >
                  <Trash2 className="h-4 w-4 text-rose-600" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {docToDelete ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-doc-title"
        >
          <Card className="w-full max-w-md space-y-4">
            <h2
              id="delete-doc-title"
              className="text-lg font-bold text-slate-900"
            >
              Delete “{docToDelete.title}”?
            </h2>
            <p className="text-sm text-slate-600">
              This permanently deletes the uploaded PDF file, ChromaDB vector embeddings, and indexed chunks.
            </p>
            <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={cascadeDelete}
                onChange={(e) => setCascadeDelete(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600"
              />
              <span>
                Also delete derived notes, summaries, quizzes, flashcards, and topics linked exclusively to this document
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                onClick={() => setDocToDelete(null)}
                disabled={deleteMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={deleteMutation.isPending}
                onClick={() =>
                  deleteMutation.mutate({
                    id: docToDelete._id,
                    cascade: cascadeDelete,
                  })
                }
              >
                Delete Document
              </Button>
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
