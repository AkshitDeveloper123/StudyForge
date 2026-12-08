import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../src/context/AuthContext";
import { TutorPage } from "../src/pages/TutorPage";

function renderTutor() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter>
          <TutorPage />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

describe("Phase 3 AI Tutor UI", () => {
  it("switches Direct/Socratic modes, sends question, and renders grounded citations", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/documents")) {
        return new Response(
          JSON.stringify({
            documents: [
              {
                _id: "d1",
                userId: "u1",
                title: "Quantum Mechanics Intro",
                originalFilename: "qm.pdf",
                mimeType: "application/pdf",
                fileSizeBytes: 1000,
                pageCount: 10,
                ocrPagesCount: 0,
                chunkCount: 15,
                status: "ready",
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/conversations") && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify({ conversations: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/conversations") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            conversation: {
              _id: "c1",
              userId: "u1",
              title: "New Study Session",
              documentIds: ["d1"],
              teachingMode: "socratic",
              explanationStyle: "detailed",
              lastMessageAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/conversations/c1/messages") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            conversation: {
              _id: "c1",
              userId: "u1",
              title: "What is wave-particle duality?",
              documentIds: ["d1"],
              teachingMode: "socratic",
              explanationStyle: "detailed",
              lastMessageAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            userMessage: {
              _id: "m1",
              conversationId: "c1",
              role: "user",
              content: "What is wave-particle duality?",
              citations: [],
              createdAt: new Date().toISOString(),
            },
            assistantMessage: {
              _id: "m2",
              conversationId: "c1",
              role: "assistant",
              content: "Before jumping ahead, what did the double-slit experiment in [S1] show?",
              teachingMode: "socratic",
              citations: [
                {
                  sourceTag: "S1",
                  documentId: "d1",
                  documentTitle: "Quantum Mechanics Intro",
                  pageNumber: 3,
                  chunkIndex: 1,
                  score: 0.92,
                  snippet: "Electrons produced interference fringes.",
                },
              ],
              groundingSummary: {
                inDocument: "Cited Quantum Mechanics Intro p. 3",
                generalBackground: "None",
                limitations: "None",
              },
              providerUsed: "gemini",
              modelUsed: "gemini-2.0-flash",
              createdAt: new Date().toISOString(),
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/conversations/c1/messages")) {
        return new Response(
          JSON.stringify({
            conversation: {
              _id: "c1",
              userId: "u1",
              title: "What is wave-particle duality?",
              documentIds: ["d1"],
              teachingMode: "socratic",
              explanationStyle: "detailed",
              lastMessageAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            messages: [
              {
                _id: "m1",
                conversationId: "c1",
                role: "user",
                content: "What is wave-particle duality?",
                citations: [],
                createdAt: new Date().toISOString(),
              },
              {
                _id: "m2",
                conversationId: "c1",
                role: "assistant",
                content:
                  "Before jumping ahead, what did the double-slit experiment in [S1] show?",
                teachingMode: "socratic",
                citations: [
                  {
                    sourceTag: "S1",
                    documentId: "d1",
                    documentTitle: "Quantum Mechanics Intro",
                    pageNumber: 3,
                    chunkIndex: 1,
                    score: 0.92,
                    snippet: "Electrons produced interference fringes.",
                  },
                ],
                providerUsed: "gemini",
                modelUsed: "gemini-2.0-flash",
                createdAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 200 });
    });

    renderTutor();

    expect(
      await screen.findByRole("button", { name: /Socratic Mode/i })
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Socratic Mode/i }));
    await user.type(
      screen.getByPlaceholderText(/Ask a question or explain your reasoning/i),
      "What is wave-particle duality?"
    );
    await user.click(screen.getByRole("button", { name: /Send/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/double-slit experiment in \[S1\] show\?/i)
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole("link", { name: /\[S1\] Quantum Mechanics Intro · p\.3/i })
    ).toBeInTheDocument();

    fetchSpy.mockRestore();
  });
});
