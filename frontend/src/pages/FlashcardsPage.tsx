import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers, Plus, RotateCw, Shuffle, Sparkles, Trash2 } from "lucide-react";
import { apiRequest, ApiClientError } from "../api/client";
import { ExportButtons } from "../components/export/ExportButtons";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { Input } from "../components/ui/Input";
import type {
  FlashcardCollectionItem,
  FlashcardItem,
  StudyDocument,
} from "../types/api";

export function FlashcardsPage() {
  const queryClient = useQueryClient();
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [topicFocus, setTopicFocus] = useState("");
  const [numCards, setNumCards] = useState(8);
  const [activeCollectionId, setActiveCollectionId] = useState<string | "all" | "due">(
    "all"
  );

  const [newCollectionName, setNewCollectionName] = useState("");
  const [newFront, setNewFront] = useState("");
  const [newBack, setNewBack] = useState("");
  const [newTopic, setNewTopic] = useState("General");

  const [studyIndex, setStudyIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [shuffledOrder, setShuffledOrder] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const docsQuery = useQuery({
    queryKey: ["documents"],
    queryFn: () => apiRequest<{ documents: StudyDocument[] }>("/documents"),
  });

  const collectionsQuery = useQuery({
    queryKey: ["flashcard-collections"],
    queryFn: () =>
      apiRequest<{ collections: FlashcardCollectionItem[] }>(
        "/flashcards/collections"
      ),
  });

  const dueQuery = useQuery({
    queryKey: ["flashcards-due"],
    queryFn: () =>
      apiRequest<{ cards: FlashcardItem[]; totalDue: number; overdueCount: number }>(
        "/flashcards/due"
      ),
  });

  const cardsQuery = useQuery({
    queryKey: ["flashcards", activeCollectionId],
    queryFn: () => {
      if (activeCollectionId === "due") {
        return apiRequest<{ cards: FlashcardItem[] }>("/flashcards/due");
      }
      const qs =
        activeCollectionId !== "all" ? `?collectionId=${activeCollectionId}` : "";
      return apiRequest<{ cards: FlashcardItem[] }>(`/flashcards${qs}`);
    },
  });

  const generateMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ collection: FlashcardCollectionItem; cards: FlashcardItem[] }>(
        "/flashcards/generate",
        {
          method: "POST",
          body: JSON.stringify({
            documentIds: selectedDocIds,
            topicFocus: topicFocus.trim() || undefined,
            numCards,
          }),
        }
      ),
    onSuccess: (res) => {
      setError(null);
      setActiveCollectionId(res.collection._id);
      setShuffledOrder(null);
      setStudyIndex(0);
      setFlipped(false);
      void queryClient.invalidateQueries({ queryKey: ["flashcard-collections"] });
      void queryClient.invalidateQueries({ queryKey: ["flashcards"] });
      void queryClient.invalidateQueries({ queryKey: ["flashcards-due"] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : "Failed to generate flashcards.");
    },
  });

  const createCollectionMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ collection: FlashcardCollectionItem }>("/flashcards/collections", {
        method: "POST",
        body: JSON.stringify({ name: newCollectionName.trim() }),
      }),
    onSuccess: (res) => {
      setNewCollectionName("");
      setActiveCollectionId(res.collection._id);
      void queryClient.invalidateQueries({ queryKey: ["flashcard-collections"] });
    },
  });

  const createCardMutation = useMutation({
    mutationFn: () =>
      apiRequest("/flashcards", {
        method: "POST",
        body: JSON.stringify({
          collectionId: activeCollectionId,
          topicName: newTopic.trim() || "General",
          front: newFront.trim(),
          back: newBack.trim(),
        }),
      }),
    onSuccess: () => {
      setNewFront("");
      setNewBack("");
      void queryClient.invalidateQueries({ queryKey: ["flashcards"] });
      void queryClient.invalidateQueries({ queryKey: ["flashcards-due"] });
      void queryClient.invalidateQueries({ queryKey: ["flashcard-collections"] });
    },
  });

  const reviewMutation = useMutation({
    mutationFn: ({ id, rating }: { id: string; rating: number }) =>
      apiRequest<{ card: FlashcardItem }>(`/flashcards/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ rating }),
      }),
    onSuccess: () => {
      setFlipped(false);
      setStudyIndex((i) => i + 1);
      void queryClient.invalidateQueries({ queryKey: ["flashcards"] });
      void queryClient.invalidateQueries({ queryKey: ["flashcards-due"] });
      void queryClient.invalidateQueries({ queryKey: ["progress-overview"] });
    },
  });

  const deleteCardMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/flashcards/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["flashcards"] });
      void queryClient.invalidateQueries({ queryKey: ["flashcards-due"] });
      void queryClient.invalidateQueries({ queryKey: ["flashcard-collections"] });
    },
  });

  const readyDocs = (docsQuery.data?.documents || []).filter((d) => d.status === "ready");
  const collections = collectionsQuery.data?.collections || [];
  const rawCards = cardsQuery.data?.cards || [];

  const cards = useMemo(() => {
    if (!shuffledOrder) return rawCards;
    const byId = new Map(rawCards.map((c) => [c._id, c]));
    return shuffledOrder.map((id) => byId.get(id)).filter((x): x is FlashcardItem => Boolean(x));
  }, [rawCards, shuffledOrder]);

  const currentCard = cards.length > 0 ? cards[studyIndex % cards.length] : null;

  const handleShuffle = () => {
    const ids = cards.map((c) => c._id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setShuffledOrder(ids);
    setStudyIndex(0);
    setFlipped(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Smart Flashcards (SM-2)
          </h1>
          <p className="text-sm text-slate-600">
            Active-recall flashcards scheduled with transparent SM-2 spaced repetition.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={(dueQuery.data?.totalDue || 0) > 0 ? "warning" : "success"}>
            Due now: {dueQuery.data?.totalDue ?? 0}
          </Badge>
          {(dueQuery.data?.overdueCount || 0) > 0 ? (
            <Badge tone="danger">Overdue: {dueQuery.data?.overdueCount}</Badge>
          ) : null}
          {cards.length > 0 ? (
            <ExportButtons
              targetType="flashcards"
              targetId={
                activeCollectionId !== "all" && activeCollectionId !== "due"
                  ? activeCollectionId
                  : undefined
              }
              formats={["csv", "pdf", "json"]}
            />
          ) : null}
        </div>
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

        <div className="grid gap-3 sm:grid-cols-3 items-end">
          <Input
            label="Topic Focus (optional)"
            placeholder="e.g., Sigmoid & Activation"
            value={topicFocus}
            onChange={(e) => setTopicFocus(e.target.value)}
          />
          <Input
            label="Card Count"
            type="number"
            min={1}
            max={30}
            value={numCards}
            onChange={(e) => setNumCards(Number(e.target.value))}
          />
          <Button
            disabled={selectedDocIds.length === 0}
            loading={generateMutation.isPending}
            onClick={() => generateMutation.mutate()}
          >
            <Sparkles className="h-4 w-4" />
            Generate Flashcards
          </Button>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-4 space-y-4">
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Collections</h2>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setActiveCollectionId("all");
                  setShuffledOrder(null);
                  setStudyIndex(0);
                }}
                className={`w-full flex justify-between rounded-lg px-3 py-2 text-xs font-medium ${
                  activeCollectionId === "all"
                    ? "bg-brand-50 text-brand-700"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>All Cards</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveCollectionId("due");
                  setShuffledOrder(null);
                  setStudyIndex(0);
                }}
                className={`w-full flex justify-between rounded-lg px-3 py-2 text-xs font-medium ${
                  activeCollectionId === "due"
                    ? "bg-brand-50 text-brand-700"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>Due / Overdue Queue</span>
                <Badge tone="warning">{dueQuery.data?.totalDue ?? 0}</Badge>
              </button>

              {collections.map((col) => (
                <button
                  key={col._id}
                  type="button"
                  onClick={() => {
                    setActiveCollectionId(col._id);
                    setShuffledOrder(null);
                    setStudyIndex(0);
                  }}
                  className={`w-full flex justify-between rounded-lg px-3 py-2 text-xs font-medium ${
                    activeCollectionId === col._id
                      ? "bg-brand-50 text-brand-700"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <span className="truncate">{col.name}</span>
                  <span>{col.cardCount}</span>
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newCollectionName.trim()) createCollectionMutation.mutate();
              }}
              className="flex gap-1.5 pt-2 border-t border-slate-100"
            >
              <input
                type="text"
                placeholder="New deck name..."
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <Button size="sm" type="submit" aria-label="Create collection">
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </form>
          </Card>

          {activeCollectionId !== "all" && activeCollectionId !== "due" ? (
            <Card className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Add Custom Card
              </h3>
              <Input
                placeholder="Topic"
                value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
              />
              <Input
                placeholder="Front (Question)"
                value={newFront}
                onChange={(e) => setNewFront(e.target.value)}
              />
              <Input
                placeholder="Back (Answer)"
                value={newBack}
                onChange={(e) => setNewBack(e.target.value)}
              />
              <Button
                size="sm"
                disabled={!newFront.trim() || !newBack.trim()}
                onClick={() => createCardMutation.mutate()}
              >
                Add Card
              </Button>
            </Card>
          ) : null}
        </div>

        <div className="lg:col-span-8 space-y-4">
          {!currentCard ? (
            <EmptyState
              icon={<Layers className="h-6 w-6" />}
              title="No flashcards in this view"
              description="Generate flashcards from a document or switch collections."
            />
          ) : (
            <>
              <Card className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone="brand">{currentCard.topicName}</Badge>
                    <Badge
                      tone={
                        currentCard.status === "known"
                          ? "success"
                          : currentCard.status === "uncertain"
                            ? "warning"
                            : "danger"
                      }
                    >
                      {currentCard.status.replace("_", " ")}
                    </Badge>
                    <span className="text-xs text-slate-500">
                      Card {(studyIndex % cards.length) + 1} / {cards.length} · Interval{" "}
                      {currentCard.intervalDays}d
                    </span>
                  </div>
                  <Button size="sm" variant="secondary" onClick={handleShuffle}>
                    <Shuffle className="h-3.5 w-3.5" />
                    Shuffle
                  </Button>
                </div>

                <div
                  onClick={() => setFlipped((f) => !f)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") setFlipped((f) => !f);
                  }}
                  className="min-h-[220px] flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-6 text-center cursor-pointer hover:border-brand-300 transition"
                >
                  <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-400 mb-2">
                    {flipped ? "Answer (Back)" : "Prompt (Front — Click to Flip)"}
                  </span>
                  <p className="text-base font-medium text-slate-900 max-w-xl whitespace-pre-wrap">
                    {flipped ? currentCard.back : currentCard.front}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setFlipped((f) => !f)}
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Flip Card
                  </Button>

                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        reviewMutation.mutate({ id: currentCard._id, rating: 0 })
                      }
                    >
                      Again (0)
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        reviewMutation.mutate({ id: currentCard._id, rating: 2 })
                      }
                    >
                      Hard (2)
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        reviewMutation.mutate({ id: currentCard._id, rating: 4 })
                      }
                    >
                      Good (4)
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        reviewMutation.mutate({ id: currentCard._id, rating: 5 })
                      }
                    >
                      Easy (5)
                    </Button>
                  </div>
                </div>
              </Card>

              <Card className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Deck Cards ({cards.length})
                </h3>
                <div className="divide-y divide-slate-100 max-h-[260px] overflow-y-auto">
                  {cards.map((c) => (
                    <div
                      key={c._id}
                      className="flex items-center justify-between gap-2 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-800">
                          {c.front}
                        </p>
                        <p className="truncate text-slate-500">{c.back}</p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete card ${c.front}`}
                        onClick={() => deleteCardMutation.mutate(c._id)}
                        className="p-1 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
