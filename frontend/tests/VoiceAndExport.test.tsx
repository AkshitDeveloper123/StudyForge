import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ExportButtons } from "../src/components/export/ExportButtons";
import { VoiceInputButton } from "../src/components/voice/VoiceControls";
import { AuthProvider } from "../src/context/AuthContext";
import { chunkTextForSpeech } from "../src/voice/adapters";

describe("Phase 6 Voice & Export Controls", () => {
  it("chunks long AI explanations cleanly at sentence boundaries for TTS", () => {
    const longText =
      "First sentence explains entropy. Second sentence covers enthalpy! Third sentence summarizes Gibbs free energy? Fourth sentence finishes with equilibrium.";
    const chunks = chunkTextForSpeech(longText, 70);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.every((c) => c.length <= 70)).toBe(true);
  });

  it("handles unsupported browser SpeechRecognition gracefully with clear text fallback", async () => {
    const user = userEvent.setup();
    render(
      <AuthProvider>
        <VoiceInputButton onTranscript={() => {}} />
      </AuthProvider>
    );

    const btn = await screen.findByRole("button", { name: /Start voice input/i });
    await user.click(btn);
    expect(
      await screen.findByText(/Voice recognition is unavailable in this browser/i)
    ).toBeInTheDocument();
  });

  it("triggers authenticated export fetch and handles errors cleanly", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { message: "No flashcards available to export." } }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<ExportButtons targetType="flashcards" formats={["csv", "pdf"]} />);
    await user.click(screen.getByRole("button", { name: /CSV/i }));
    expect(
      await screen.findByText(/No flashcards available to export/i)
    ).toBeInTheDocument();

    fetchSpy.mockRestore();
  });
});
