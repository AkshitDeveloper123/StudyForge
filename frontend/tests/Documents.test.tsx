import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { DocumentsPage } from "../src/pages/DocumentsPage";

function renderDocumentsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DocumentsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Phase 2 DocumentsPage", () => {
  it("lists indexed documents, runs semantic search, and shows cascade delete confirmation", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/documents") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            documents: [
              {
                _id: "doc_1",
                userId: "u1",
                title: "Thermodynamics Lecture",
                originalFilename: "thermo.pdf",
                mimeType: "application/pdf",
                fileSizeBytes: 20480,
                pageCount: 12,
                ocrPagesCount: 2,
                chunkCount: 24,
                status: "ready",
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/documents/search")) {
        return new Response(
          JSON.stringify({
            query: "entropy",
            results: [
              {
                chroma_id: "c1",
                document_id: "doc_1",
                document_title: "Thermodynamics Lecture",
                page_number: 4,
                chunk_index: 7,
                extraction_method: "pymupdf",
                text: "Entropy always increases in isolated thermodynamic processes.",
                score: 0.94,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ deleted: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    renderDocumentsPage();

    expect(await screen.findByText("Thermodynamics Lecture")).toBeInTheDocument();
    expect(screen.getByText("12 pages")).toBeInTheDocument();
    expect(screen.getByText("2 OCR pages")).toBeInTheDocument();

    await user.type(
      screen.getByPlaceholderText(/Ask or search a concept across your PDFs/i),
      "entropy"
    );
    await user.click(screen.getByRole("button", { name: /Search Library/i }));

    expect(await screen.findByText(/^Page 4$/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Open at page 4/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Entropy always increases in isolated thermodynamic processes/i)
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /Delete Thermodynamics Lecture/i })
    );
    expect(
      await screen.findByText(/Delete “Thermodynamics Lecture”\?/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Also delete derived notes, summaries, quizzes/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Delete Document/i }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining("/documents/doc_1?cascade=true"),
        expect.objectContaining({ method: "DELETE" })
      );
    });

    fetchSpy.mockRestore();
  });
});
