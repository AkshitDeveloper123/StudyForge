import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Edit2, MessageSquarePlus, Trash2, Check } from "lucide-react";
import { apiRequest } from "../api/client";
import { TutorChatPanel } from "../components/tutor/TutorChatPanel";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import type { ConversationItem, StudyDocument } from "../types/api";

export function TutorPage() {
  const queryClient = useQueryClient();
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const docsQuery = useQuery({
    queryKey: ["documents"],
    queryFn: () => apiRequest<{ documents: StudyDocument[] }>("/documents"),
  });

  const convsQuery = useQuery({
    queryKey: ["conversations"],
    queryFn: () =>
      apiRequest<{ conversations: ConversationItem[] }>("/conversations"),
  });

  const createConvMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ conversation: ConversationItem }>("/conversations", {
        method: "POST",
        body: JSON.stringify({
          documentIds: selectedDocIds,
        }),
      }),
    onSuccess: (res) => {
      setActiveConvId(res.conversation._id);
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      apiRequest(`/conversations/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ title }),
      }),
    onSuccess: () => {
      setEditingId(null);
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/conversations/${id}`, { method: "DELETE" }),
    onSuccess: (_data, deletedId) => {
      if (activeConvId === deletedId) setActiveConvId(null);
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
    },
  });

  const readyDocs = (docsQuery.data?.documents || []).filter(
    (d) => d.status === "ready"
  );
  const conversations = convsQuery.data?.conversations || [];
  const activeConv = conversations.find((c) => c._id === activeConvId) || null;
  const effectiveDocIds = activeConv ? activeConv.documentIds : selectedDocIds;

  const toggleDocScope = (docId: string) => {
    if (activeConv) {
      const next = activeConv.documentIds.includes(docId)
        ? activeConv.documentIds.filter((id) => id !== docId)
        : [...activeConv.documentIds, docId];
      void apiRequest(`/conversations/${activeConv._id}`, {
        method: "PATCH",
        body: JSON.stringify({ documentIds: next }),
      }).then(() => {
        void queryClient.invalidateQueries({ queryKey: ["conversations"] });
        void queryClient.invalidateQueries({
          queryKey: ["conversation-messages", activeConv._id],
        });
      });
    } else {
      setSelectedDocIds((prev) =>
        prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
      );
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            AI Tutor
          </h1>
          <p className="text-sm text-slate-600">
            Switch between Direct explanations and Socratic guided reasoning grounded in your PDFs.
          </p>
        </div>
        <Button
          onClick={() => createConvMutation.mutate()}
          loading={createConvMutation.isPending}
        >
          <MessageSquarePlus className="h-4 w-4" />
          New Study Chat
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-4 space-y-4">
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Document Context
              </h2>
              <Badge tone="neutral">{effectiveDocIds.length} selected</Badge>
            </div>
            {readyDocs.length === 0 ? (
              <p className="text-xs text-slate-500">
                No indexed PDFs yet. Upload documents in My Documents to enable grounded citations.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {readyDocs.map((doc) => {
                  const active = effectiveDocIds.includes(doc._id);
                  return (
                    <button
                      key={doc._id}
                      type="button"
                      onClick={() => toggleDocScope(doc._id)}
                      className={`rounded-full border px-2.5 py-1 text-xs transition ${
                        active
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
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Conversations
            </h2>
            {conversations.length === 0 ? (
              <p className="text-xs text-slate-500">
                Start chatting on the right to save your study conversation history.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[45vh] overflow-y-auto">
                {conversations.map((conv) => (
                  <div
                    key={conv._id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                      activeConvId === conv._id
                        ? "border-brand-300 bg-brand-50/70"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    {editingId === conv._id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (editingTitle.trim()) {
                            renameMutation.mutate({
                              id: conv._id,
                              title: editingTitle.trim(),
                            });
                          }
                        }}
                        className="flex flex-1 items-center gap-1"
                      >
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                        <button
                          type="submit"
                          aria-label="Save conversation name"
                          className="p-1 text-emerald-600"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveConvId(conv._id)}
                        className="flex-1 text-left min-w-0"
                      >
                        <p className="truncate font-semibold text-slate-800">
                          {conv.title}
                        </p>
                        <p className="text-[11px] text-slate-500 capitalize">
                          {conv.teachingMode} · {conv.documentIds.length} docs
                        </p>
                      </button>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Rename ${conv.title}`}
                        onClick={() => {
                          setEditingId(conv._id);
                          setEditingTitle(conv.title);
                        }}
                        className="p-1 text-slate-400 hover:text-slate-700"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${conv.title}`}
                        onClick={() => deleteMutation.mutate(conv._id)}
                        className="p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="lg:col-span-8 h-[68vh]">
          <TutorChatPanel
            conversationId={activeConvId}
            documentIds={effectiveDocIds}
            onConversationCreated={(conv) => setActiveConvId(conv._id)}
          />
        </div>
      </div>
    </div>
  );
}
