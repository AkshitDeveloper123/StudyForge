import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { FlashcardsPage } from "../src/pages/FlashcardsPage";
import { ProgressPage } from "../src/pages/ProgressPage";

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Phase 4 Flashcards & Explainable Progress UI", () => {
  it("flips flashcard and submits SM-2 recall rating", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/documents")) {
        return new Response(JSON.stringify({ documents: [] }), { status: 200 });
      }
      if (url.endsWith("/flashcards/collections")) {
        return new Response(JSON.stringify({ collections: [] }), { status: 200 });
      }
      if (url.endsWith("/flashcards/due")) {
        return new Response(
          JSON.stringify({
            cards: [
              {
                _id: "card1",
                collectionId: "col1",
                topicName: "Thermodynamics",
                front: "What is the First Law?",
                back: "Conservation of energy: dU = dQ - dW",
                sourcePages: [1],
                status: "needs_revision",
                easeFactor: 2.5,
                intervalDays: 0,
                repetitions: 0,
                dueAt: new Date().toISOString(),
              },
            ],
            totalDue: 1,
            overdueCount: 0,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/flashcards")) {
        return new Response(
          JSON.stringify({
            cards: [
              {
                _id: "card1",
                collectionId: "col1",
                topicName: "Thermodynamics",
                front: "What is the First Law?",
                back: "Conservation of energy: dU = dQ - dW",
                sourcePages: [1],
                status: "needs_revision",
                easeFactor: 2.5,
                intervalDays: 0,
                repetitions: 0,
                dueAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/flashcards/card1/review") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            card: {
              _id: "card1",
              collectionId: "col1",
              topicName: "Thermodynamics",
              front: "What is the First Law?",
              back: "Conservation of energy: dU = dQ - dW",
              sourcePages: [1],
              status: "uncertain",
              easeFactor: 2.5,
              intervalDays: 1,
              repetitions: 1,
              dueAt: new Date().toISOString(),
            },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 200 });
    });

    wrap(<FlashcardsPage />);

    const promptMatches = await screen.findAllByText(/What is the First Law\?/i);
    expect(promptMatches.length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole("button", { name: /Flip Card/i }));
    expect(await screen.findByText(/Answer \(Back\)/i)).toBeInTheDocument();
    const backMatches = await screen.findAllByText(/Conservation of energy: dU = dQ - dW/i);
    expect(backMatches.length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole("button", { name: /Good \(4\)/i }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining("/flashcards/card1/review"),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ rating: 4 }),
        })
      );
    });

    fetchSpy.mockRestore();
  });

  it("renders explainable recommendations with reasons on ProgressPage", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/progress/overview")) {
        return new Response(
          JSON.stringify({
            stats: {
              documentsStudied: 2,
              topicsExplored: 4,
              studySessionsCount: 3,
              totalStudyMinutes: 45,
              quizAttemptsCount: 2,
              avgQuizAccuracy: 65,
              flashcardsTotal: 10,
              dueFlashcardsCount: 3,
              flashcardReviewsCount: 7,
            },
            flashcardBreakdown: { known: 4, uncertain: 3, needsRevision: 3 },
            recentDocuments: [],
            accuracyTrend: [],
            topicMasteries: [],
            weakTopics: [],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          algorithmSource: "heuristic_explainable_v1",
          recommendations: [
            {
              topicName: "Entropy",
              actionType: "take_topic_quiz",
              priority: 4.5,
              masteryScore: 0.4,
              confidence: "medium",
              algorithmSource: "heuristic_explainable_v1",
              reasons: ["Estimated mastery is 40% (2/5 quiz items correct; confidence: medium)."],
            },
          ],
        }),
        { status: 200 }
      );
    });

    wrap(<ProgressPage />);

    expect(await screen.findByText("Entropy")).toBeInTheDocument();
    expect(
      screen.getByText(/Estimated mastery is 40% \(2\/5 quiz items correct/i)
    ).toBeInTheDocument();

    fetchSpy.mockRestore();
  });
});
