import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { BookOpen, Network, Sparkles } from "lucide-react";
import { apiRequest, ApiClientError } from "../api/client";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import type { StudyDocument, TopicEdgeItem, TopicNodeItem } from "../types/api";

export function KnowledgeMapPage() {
  const queryClient = useQueryClient();
  const [selectedDocId, setSelectedDocId] = useState("");
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const docsQuery = useQuery({
    queryKey: ["documents"],
    queryFn: () => apiRequest<{ documents: StudyDocument[] }>("/documents"),
  });

  const graphQuery = useQuery({
    queryKey: ["topics-graph", selectedDocId],
    queryFn: () =>
      apiRequest<{ topics: TopicNodeItem[]; relationships: TopicEdgeItem[] }>(
        `/topics/graph${selectedDocId ? `?documentId=${selectedDocId}` : ""}`
      ),
  });

  const detailsQuery = useQuery({
    queryKey: ["topic-details", selectedTopicId],
    queryFn: () =>
      apiRequest<{
        topic: TopicNodeItem;
        linkedNotes: Array<{ _id: string; title: string; noteType: string }>;
        linkedQuizzes: Array<{ _id: string; title: string; difficulty: string }>;
        linkedFlashcards: Array<{ _id: string; front: string; status: string }>;
        relationships: TopicEdgeItem[];
      }>(`/topics/${selectedTopicId}/details`),
    enabled: Boolean(selectedTopicId),
  });

  const extractMutation = useMutation({
    mutationFn: () =>
      apiRequest("/topics/extract", {
        method: "POST",
        body: JSON.stringify({ documentId: selectedDocId }),
      }),
    onSuccess: () => {
      setError(null);
      setSelectedTopicId(null);
      void queryClient.invalidateQueries({ queryKey: ["topics-graph"] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : "Topic extraction failed.");
    },
  });

  const readyDocs = (docsQuery.data?.documents || []).filter((d) => d.status === "ready");
  const topics = graphQuery.data?.topics || [];
  const edges = graphQuery.data?.relationships || [];

  const layoutNodes = useMemo(() => {
    const count = topics.length;
    if (count === 0) return [];
    const cx = 340;
    const cy = 220;
    const rx = 240;
    const ry = 155;
    return topics.map((t, idx) => {
      if (count === 1) return { topic: t, x: cx, y: cy };
      const angle = (2 * Math.PI * idx) / count - Math.PI / 2;
      return {
        topic: t,
        x: Math.round(cx + rx * Math.cos(angle)),
        y: Math.round(cy + ry * Math.sin(angle)),
      };
    });
  }, [topics]);

  const posBySlug = useMemo(
    () => new Map(layoutNodes.map((n) => [n.topic.slug, { x: n.x, y: n.y }])),
    [layoutNodes]
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Topic Explorer & Knowledge Map
        </h1>
        <p className="text-sm text-slate-600">
          Visualize topics and relationships extracted from your PDFs. Solid lines indicate explicit text relationships; dashed lines indicate inferred pedagogical connections.
        </p>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}

      <Card className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1">
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Filter / Extract from Document
          </label>
          <select
            value={selectedDocId}
            onChange={(e) => {
              setSelectedDocId(e.target.value);
              setSelectedTopicId(null);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All extracted documents</option>
            {readyDocs.map((d) => (
              <option key={d._id} value={d._id}>
                {d.title}
              </option>
            ))}
          </select>
        </div>
        <Button
          disabled={!selectedDocId}
          loading={extractMutation.isPending}
          onClick={() => extractMutation.mutate()}
        >
          <Sparkles className="h-4 w-4" />
          Extract Knowledge Map
        </Button>
      </Card>

      {topics.length === 0 ? (
        <EmptyState
          icon={<Network className="h-6 w-6" />}
          title="No knowledge map topics yet"
          description="Select a ready PDF document above and click Extract Knowledge Map."
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Click a topic node to inspect sources & connected material</span>
              <div className="flex items-center gap-3">
                <span>— Explicit</span>
                <span>- - Inferred</span>
              </div>
            </div>

            <div className="overflow-auto rounded-lg border border-slate-200 bg-slate-50">
              <svg viewBox="0 0 680 440" className="w-full min-w-[520px] h-[420px]">
                {edges.map((edge) => {
                  const from = posBySlug.get(edge.sourceSlug);
                  const to = posBySlug.get(edge.targetSlug);
                  if (!from || !to) return null;
                  const midX = (from.x + to.x) / 2;
                  const midY = (from.y + to.y) / 2;
                  return (
                    <g key={edge._id}>
                      <line
                        x1={from.x}
                        y1={from.y}
                        x2={to.x}
                        y2={to.y}
                        stroke={edge.isInferred ? "#94a3b8" : "#4f46e5"}
                        strokeWidth={1.8}
                        strokeDasharray={edge.isInferred ? "5 4" : undefined}
                      />
                      <text
                        x={midX}
                        y={midY - 4}
                        textAnchor="middle"
                        className="fill-slate-500 text-[9px]"
                      >
                        {edge.relationType}
                      </text>
                    </g>
                  );
                })}

                {layoutNodes.map(({ topic, x, y }) => {
                  const selected = selectedTopicId === topic._id;
                  return (
                    <g
                      key={topic._id}
                      onClick={() => setSelectedTopicId(topic._id)}
                      className="cursor-pointer"
                    >
                      <rect
                        x={x - 68}
                        y={y - 20}
                        width={136}
                        height={40}
                        rx={10}
                        fill={selected ? "#4f46e5" : "#ffffff"}
                        stroke={
                          selected
                            ? "#312e81"
                            : topic.isInferred
                              ? "#94a3b8"
                              : "#4f46e5"
                        }
                        strokeWidth={2}
                        strokeDasharray={topic.isInferred ? "4 3" : undefined}
                      />
                      <text
                        x={x}
                        y={y + 4}
                        textAnchor="middle"
                        className={`text-[11px] font-semibold ${
                          selected ? "fill-white" : "fill-slate-800"
                        }`}
                      >
                        {topic.name.length > 18
                          ? `${topic.name.slice(0, 17)}…`
                          : topic.name}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </Card>

          <Card className="lg:col-span-5 space-y-4">
            {detailsQuery.data ? (
              <>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-slate-900">
                      {detailsQuery.data.topic.name}
                    </h2>
                    <Badge
                      tone={detailsQuery.data.topic.isInferred ? "warning" : "success"}
                    >
                      {detailsQuery.data.topic.isInferred ? "Inferred" : "Explicit"}
                    </Badge>
                  </div>
                  <p className="text-sm text-slate-600">
                    {detailsQuery.data.topic.description}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {detailsQuery.data.topic.sourcePages.map((p) => (
                      <Link
                        key={p}
                        to={`/documents/${detailsQuery.data.topic.documentId}?page=${p}`}
                        className="inline-flex items-center gap-1 rounded bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700"
                      >
                        <BookOpen className="h-3 w-3" />
                        Page {p}
                      </Link>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
                  <p className="font-semibold text-slate-700">
                    Connected Notes ({detailsQuery.data.linkedNotes.length})
                  </p>
                  {detailsQuery.data.linkedNotes.map((n) => (
                    <Link
                      key={n._id}
                      to="/notes"
                      className="block rounded bg-slate-50 px-2.5 py-1.5 text-slate-700 hover:bg-slate-100"
                    >
                      {n.title}
                    </Link>
                  ))}

                  <p className="font-semibold text-slate-700 pt-2">
                    Related Quizzes ({detailsQuery.data.linkedQuizzes.length})
                  </p>
                  {detailsQuery.data.linkedQuizzes.map((q) => (
                    <Link
                      key={q._id}
                      to="/quizzes"
                      className="block rounded bg-slate-50 px-2.5 py-1.5 text-slate-700 hover:bg-slate-100"
                    >
                      {q.title}
                    </Link>
                  ))}

                  <div className="pt-3">
                    <Link
                      to={`/quizzes?topic=${encodeURIComponent(
                        detailsQuery.data.topic.name
                      )}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                    >
                      Take Short Quiz on {detailsQuery.data.topic.name}
                    </Link>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-500">
                Select any topic node in the knowledge map to inspect explanations, source pages, and linked study materials.
              </p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
