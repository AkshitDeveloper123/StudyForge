import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { BookOpen, Edit3, RefreshCw, Save, Sparkles, Trash2 } from "lucide-react";
import { apiRequest, ApiClientError } from "../api/client";
import { ExportButtons } from "../components/export/ExportButtons";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { Input } from "../components/ui/Input";
import { VoiceReadAloudButton } from "../components/voice/VoiceControls";
import type { NoteItem, StudyDocument, SummaryItem } from "../types/api";

export function NotesPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"notes" | "summaries">("notes");
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [noteType, setNoteType] = useState("comprehensive");
  const [depth, setDepth] = useState("standard");
  const [topicFocus, setTopicFocus] = useState("");
  const [summaryType, setSummaryType] = useState("detailed");
  const [error, setError] = useState<string | null>(null);

  const [activeNote, setActiveNote] = useState<NoteItem | null>(null);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [draftHeading, setDraftHeading] = useState("");
  const [draftMarkdown, setDraftMarkdown] = useState("");

  const docsQuery = useQuery({
    queryKey: ["documents"],
    queryFn: () => apiRequest<{ documents: StudyDocument[] }>("/documents"),
  });

  const notesQuery = useQuery({
    queryKey: ["notes"],
    queryFn: () => apiRequest<{ notes: NoteItem[] }>("/notes"),
  });

  const summariesQuery = useQuery({
    queryKey: ["summaries"],
    queryFn: () => apiRequest<{ summaries: SummaryItem[] }>("/summaries"),
  });

  const generateNoteMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ note: NoteItem }>("/notes/generate", {
        method: "POST",
        body: JSON.stringify({
          documentIds: selectedDocIds,
          noteType,
          depth,
          topicFocus: topicFocus.trim() || undefined,
        }),
      }),
    onSuccess: (res) => {
      setError(null);
      setActiveNote(res.note);
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : "Failed to generate notes.");
    },
  });

  const saveSectionMutation = useMutation({
    mutationFn: (note: NoteItem) =>
      apiRequest<{ note: NoteItem }>(`/notes/${note._id}`, {
        method: "PATCH",
        body: JSON.stringify({ sections: note.sections }),
      }),
    onSuccess: (res) => {
      setActiveNote(res.note);
      setEditingSectionId(null);
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
    },
  });

  const regenSectionMutation = useMutation({
    mutationFn: ({ noteId, sectionId }: { noteId: string; sectionId: string }) =>
      apiRequest<{ note: NoteItem }>(
        `/notes/${noteId}/sections/${sectionId}/regenerate`,
        { method: "POST", body: JSON.stringify({}) }
      ),
    onSuccess: (res) => {
      setActiveNote(res.note);
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : "Failed to regenerate section.");
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/notes/${id}`, { method: "DELETE" }),
    onSuccess: (_d, deletedId) => {
      if (activeNote?._id === deletedId) setActiveNote(null);
      void queryClient.invalidateQueries({ queryKey: ["notes"] });
    },
  });

  const generateSummaryMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ summary: SummaryItem }>("/summaries/generate", {
        method: "POST",
        body: JSON.stringify({
          documentId: selectedDocIds[0],
          summaryType,
        }),
      }),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["summaries"] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : "Failed to generate summary.");
    },
  });

  const deleteSummaryMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/summaries/${id}`, { method: "DELETE" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["summaries"] }),
  });

  const readyDocs = (docsQuery.data?.documents || []).filter((d) => d.status === "ready");
  const notes = notesQuery.data?.notes || [];
  const summaries = summariesQuery.data?.summaries || [];

  const toggleDoc = (id: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Notes & Summaries
          </h1>
          <p className="text-sm text-slate-600">
            Generate grounded study notes, formula sheets, comparison tables, and hierarchical document summaries.
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-slate-200/80 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("notes")}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              activeTab === "notes" ? "bg-white text-brand-700 shadow-sm" : "text-slate-600"
            }`}
          >
            AI Notes ({notes.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("summaries")}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              activeTab === "summaries" ? "bg-white text-brand-700 shadow-sm" : "text-slate-600"
            }`}
          >
            AI Summaries ({summaries.length})
          </button>
        </div>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}

      <Card className="space-y-4">
        <div className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">
            Select Ready Document(s)
          </span>
          {readyDocs.length === 0 ? (
            <p className="text-xs text-slate-500">
              No processed PDFs found.{" "}
              <Link to="/documents" className="text-brand-600 underline">
                Upload a document first
              </Link>
              .
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {readyDocs.map((doc) => {
                const selected = selectedDocIds.includes(doc._id);
                return (
                  <button
                    key={doc._id}
                    type="button"
                    onClick={() => toggleDoc(doc._id)}
                    className={`rounded-full border px-3 py-1 text-xs transition ${
                      selected
                        ? "border-brand-600 bg-brand-50 font-semibold text-brand-700"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {doc.title}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {activeTab === "notes" ? (
          <div className="grid gap-3 sm:grid-cols-4 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Note Format
              </label>
              <select
                value={noteType}
                onChange={(e) => setNoteType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="comprehensive">Comprehensive Notes</option>
                <option value="quick_revision">Quick Revision</option>
                <option value="chapter">Chapter-Wise</option>
                <option value="formula_sheet">Formula Sheet</option>
                <option value="definitions">Key Definitions</option>
                <option value="comparison">Comparison Tables</option>
                <option value="exam">Exam-Oriented Takeaways</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Depth
              </label>
              <select
                value={depth}
                onChange={(e) => setDepth(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="concise">Concise</option>
                <option value="standard">Standard</option>
                <option value="deep">Deep & Detailed</option>
              </select>
            </div>
            <Input
              label="Topic Focus (optional)"
              placeholder="e.g., Maxwell equations"
              value={topicFocus}
              onChange={(e) => setTopicFocus(e.target.value)}
            />
            <Button
              disabled={selectedDocIds.length === 0}
              loading={generateNoteMutation.isPending}
              onClick={() => generateNoteMutation.mutate()}
            >
              <Sparkles className="h-4 w-4" />
              Generate Notes
            </Button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Summary Mode
              </label>
              <select
                value={summaryType}
                onChange={(e) => setSummaryType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="quick">Quick Summary</option>
                <option value="detailed">Detailed Summary</option>
                <option value="chapter">Chapter-Wise</option>
                <option value="exam">Exam Revision</option>
                <option value="bullets">Bullet Points</option>
                <option value="concepts">Key Concepts</option>
                <option value="definitions">Important Definitions</option>
                <option value="formulas">Formula Summary</option>
              </select>
            </div>
            <div className="text-xs text-slate-500">
              Uses the first selected document and runs hierarchical section-to-document synthesis for longer PDFs.
            </div>
            <Button
              disabled={selectedDocIds.length === 0}
              loading={generateSummaryMutation.isPending}
              onClick={() => generateSummaryMutation.mutate()}
            >
              <Sparkles className="h-4 w-4" />
              Generate Summary
            </Button>
          </div>
        )}
      </Card>

      {activeTab === "notes" ? (
        notes.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="No study notes yet"
            description="Select one or more processed documents above to generate editable, cited notes."
          />
        ) : (
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-4 space-y-2.5">
              {notes.map((n) => (
                <Card
                  key={n._id}
                  className={`cursor-pointer transition p-4 space-y-2 ${
                    activeNote?._id === n._id ? "border-brand-500 ring-1 ring-brand-500" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveNote(n)}
                      className="text-left flex-1 min-w-0"
                    >
                      <h3 className="truncate text-sm font-semibold text-slate-900">
                        {n.title}
                      </h3>
                      <p className="text-xs text-slate-500 capitalize">
                        {n.noteType.replace("_", " ")} · {n.sections.length} sections
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteNoteMutation.mutate(n._id)}
                      aria-label={`Delete ${n.title}`}
                      className="text-slate-400 hover:text-rose-600 p-1"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </Card>
              ))}
            </div>

            <div className="lg:col-span-8">
              {activeNote ? (
                <Card className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">
                        {activeNote.title}
                      </h2>
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        <Badge tone="brand">{activeNote.noteType}</Badge>
                        <Badge tone="neutral">{activeNote.depth}</Badge>
                        {activeNote.isEdited ? <Badge tone="success">Edited</Badge> : null}
                      </div>
                    </div>
                    <ExportButtons
                      targetType="note"
                      targetId={activeNote._id}
                      formats={["pdf", "docx", "json"]}
                    />
                  </div>

                  <div className="space-y-4">
                    {activeNote.sections.map((sec) => (
                      <div
                        key={sec.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-900">
                            {sec.heading}
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <VoiceReadAloudButton
                              text={`${sec.heading}. ${sec.contentMarkdown}`}
                            />
                            {sec.sourcePages.map((p) => (
                              <Badge key={p} tone="brand">
                                p.{p}
                              </Badge>
                            ))}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditingSectionId(sec.id);
                                setDraftHeading(sec.heading);
                                setDraftMarkdown(sec.contentMarkdown);
                              }}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={regenSectionMutation.isPending}
                              onClick={() =>
                                regenSectionMutation.mutate({
                                  noteId: activeNote._id,
                                  sectionId: sec.id,
                                })
                              }
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Regenerate
                            </Button>
                          </div>
                        </div>

                        {editingSectionId === sec.id ? (
                          <div className="space-y-2 pt-1">
                            <Input
                              value={draftHeading}
                              onChange={(e) => setDraftHeading(e.target.value)}
                            />
                            <textarea
                              rows={6}
                              value={draftMarkdown}
                              onChange={(e) => setDraftMarkdown(e.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm font-mono"
                            />
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                loading={saveSectionMutation.isPending}
                                onClick={() => {
                                  const updated = {
                                    ...activeNote,
                                    sections: activeNote.sections.map((s) =>
                                      s.id === sec.id
                                        ? {
                                            ...s,
                                            heading: draftHeading,
                                            contentMarkdown: draftMarkdown,
                                          }
                                        : s
                                    ),
                                  };
                                  saveSectionMutation.mutate(updated);
                                }}
                              >
                                <Save className="h-3.5 w-3.5" />
                                Save Section
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setEditingSectionId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="whitespace-pre-wrap text-sm text-slate-700 leading-relaxed">
                            {sec.contentMarkdown}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </Card>
              ) : (
                <Card>
                  <p className="text-sm text-slate-500">
                    Select a note from the left to read, edit, or regenerate sections.
                  </p>
                </Card>
              )}
            </div>
          </div>
        )
      ) : summaries.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title="No summaries generated yet"
          description="Select a document above and click Generate Summary."
        />
      ) : (
        <div className="space-y-4">
          {summaries.map((sum) => (
            <Card key={sum._id} className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {sum.documentTitle}
                  </h3>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    <Badge tone="brand">{sum.summaryType}</Badge>
                    {sum.sourcePages.map((p) => (
                      <Badge key={p} tone="neutral">
                        p.{p}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <VoiceReadAloudButton text={sum.contentMarkdown} />
                  <ExportButtons
                    targetType="summary"
                    targetId={sum._id}
                    formats={["pdf", "docx", "json"]}
                  />
                  <button
                    type="button"
                    onClick={() => deleteSummaryMutation.mutate(sum._id)}
                    className="text-slate-400 hover:text-rose-600 p-1"
                    aria-label={`Delete summary for ${sum.documentTitle}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              {sum.coverageNotice ? (
                <p className="text-xs text-slate-500 italic">{sum.coverageNotice}</p>
              ) : null}
              <div className="whitespace-pre-wrap text-sm text-slate-800 leading-relaxed">
                {sum.contentMarkdown}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
