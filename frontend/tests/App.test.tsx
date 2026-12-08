import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/App";
import { AuthProvider } from "../src/context/AuthContext";

function renderApp(initialEntries: string[] = ["/login"]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={initialEntries}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

describe("StudyForge Frontend Phase 1", () => {
  it("redirects unauthenticated users to login and validates empty submit", async () => {
    const user = userEvent.setup();
    renderApp(["/dashboard"]);

    expect(
      await screen.findByRole("heading", { name: /Sign in to StudyForge/i })
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Sign in/i }));
    expect(
      await screen.findByText(/Please enter both your email and password/i)
    ).toBeInTheDocument();
  });

  it("validates registration inputs and navigates to dashboard with 9 nav links on success", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/auth/register")) {
        return new Response(
          JSON.stringify({
            token: "fake-jwt",
            user: {
              id: "u1",
              name: "Ada Lovelace",
              email: "ada@studyforge.dev",
              role: "student",
            },
            preferences: {
              userId: "u1",
              defaultTeachingMode: "direct",
              defaultExplanationStyle: "detailed",
              preferredLlmProvider: "gemini",
              allowHostedAiProcessing: true,
              voiceEnabled: true,
              ttsRate: 1.0,
              dailyReviewGoal: 20,
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          status: "ok",
          service: "studyforge-backend",
          timestamp: new Date().toISOString(),
          database: { connected: true, mode: "in_memory_dev", readyState: 1 },
          aiService: { reachable: false, status: "unreachable" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    renderApp(["/register"]);

    await user.type(screen.getByLabelText(/Full name/i), "Ada Lovelace");
    await user.type(screen.getByLabelText(/Email address/i), "ada@studyforge.dev");
    await user.type(screen.getByLabelText(/Password/i), "short");
    await user.click(screen.getByRole("button", { name: /Create account/i }));

    expect(
      await screen.findByText(/Password must be at least 8 characters/i)
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Password/i));
    await user.type(screen.getByLabelText(/Password/i), "StrongPassword123!");
    await user.click(screen.getByRole("button", { name: /Create account/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Welcome back, Ada Lovelace/i })
      ).toBeInTheDocument();
    });

    const navLabels = [
      "Dashboard",
      "My Documents",
      "AI Tutor",
      "Notes",
      "Quizzes",
      "Flashcards",
      "Knowledge Map",
      "Progress",
      "Settings",
    ];
    for (const label of navLabels) {
      expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    }

    fetchMock.mockRestore();
  });
});
