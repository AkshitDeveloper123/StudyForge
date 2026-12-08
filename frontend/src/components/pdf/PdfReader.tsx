import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from "lucide-react";
import {
  GlobalWorkerOptions,
  TextLayer,
  getDocument,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import { getStoredToken } from "../../api/client";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";

GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api/v1";

interface PdfReaderProps {
  documentId: string;
  targetPage?: number;
  onPageChange?: (page: number) => void;
  onSelectText?: (selection: { text: string; pageNumber: number }) => void;
}

export function PdfReader({
  documentId,
  targetPage,
  onPageChange,
  onSelectText,
}: PdfReaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.15);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageInput, setPageInput] = useState("1");

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;

    async function loadPdf() {
      setLoading(true);
      setError(null);
      try {
        const token = getStoredToken();
        const response = await fetch(
          `${API_BASE_URL}/documents/${documentId}/file`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );
        if (!response.ok) {
          throw new Error(`Failed to fetch PDF (${response.status})`);
        }
        const buffer = await response.arrayBuffer();
        const task = getDocument({ data: buffer });
        loadedDoc = await task.promise;
        if (cancelled) {
          void loadedDoc.destroy();
          return;
        }
        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setPageNumber(1);
        setPageInput("1");
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not render PDF document."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadPdf();
    return () => {
      cancelled = true;
      if (loadedDoc) {
        void loadedDoc.destroy();
      }
    };
  }, [documentId]);

  useEffect(() => {
    if (
      targetPage &&
      numPages > 0 &&
      targetPage >= 1 &&
      targetPage <= numPages &&
      targetPage !== pageNumber
    ) {
      setPageNumber(targetPage);
      setPageInput(String(targetPage));
    }
  }, [targetPage, numPages, pageNumber]);

  useEffect(() => {
    let renderCancelled = false;
    let activeTextLayer: TextLayer | null = null;

    async function renderCurrentPage() {
      if (!pdfDoc || !canvasRef.current || !textLayerRef.current) return;
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (renderCancelled) return;

        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        await page.render({ canvasContext: ctx, viewport }).promise;
        if (renderCancelled) return;

        const textContainer = textLayerRef.current;
        textContainer.innerHTML = "";
        textContainer.style.width = `${viewport.width}px`;
        textContainer.style.height = `${viewport.height}px`;

        const textContent = await page.getTextContent();
        if (renderCancelled) return;

        activeTextLayer = new TextLayer({
          textContentSource: textContent,
          container: textContainer,
          viewport,
        });
        await activeTextLayer.render();
      } catch (err) {
        if (!renderCancelled) {
          setError(
            err instanceof Error ? err.message : "Error rendering PDF page."
          );
        }
      }
    }

    void renderCurrentPage();
    onPageChange?.(pageNumber);

    return () => {
      renderCancelled = true;
      activeTextLayer?.cancel();
    };
  }, [pdfDoc, pageNumber, scale, onPageChange]);

  const goToPage = (nextPage: number) => {
    if (!numPages) return;
    const clamped = Math.max(1, Math.min(numPages, nextPage));
    setPageNumber(clamped);
    setPageInput(String(clamped));
  };

  const handleMouseUp = () => {
    if (!onSelectText) return;
    const selected = window.getSelection()?.toString().trim() || "";
    if (selected.length >= 6) {
      onSelectText({ text: selected, pageNumber });
    }
  };

  return (
    <div className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            disabled={pageNumber <= 1 || loading}
            onClick={() => goToPage(pageNumber - 1)}
            aria-label="Previous page"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number(pageInput);
              if (!Number.isNaN(parsed)) goToPage(parsed);
            }}
            className="flex items-center gap-1.5 text-xs text-slate-600"
          >
            <input
              type="text"
              inputMode="numeric"
              aria-label="Current page"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              className="w-12 rounded border border-slate-300 bg-white px-2 py-1 text-center text-xs font-medium text-slate-900"
            />
            <span>/ {numPages || "-"}</span>
          </form>
          <Button
            variant="secondary"
            size="sm"
            disabled={pageNumber >= numPages || loading}
            onClick={() => goToPage(pageNumber + 1)}
            aria-label="Next page"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setScale((s) => Math.max(0.65, Number((s - 0.15).toFixed(2))))}
            aria-label="Zoom out"
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="min-w-[3.2rem] text-center text-xs font-medium text-slate-700">
            {Math.round(scale * 100)}%
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
            aria-label="Zoom in"
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setScale(1.15)}
            aria-label="Reset zoom"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div
        className="relative flex-1 overflow-auto bg-slate-100 p-4 min-h-[540px] max-h-[75vh] flex justify-center"
        onMouseUp={handleMouseUp}
      >
        {loading ? (
          <div className="flex items-center justify-center text-sm text-slate-500">
            Loading PDF viewer...
          </div>
        ) : error ? (
          <div className="max-w-md self-center">
            <Alert tone="error" title="PDF Reader Error">
              {error}
            </Alert>
          </div>
        ) : (
          <div className="relative shadow-md bg-white self-start">
            <canvas ref={canvasRef} className="block" />
            <div ref={textLayerRef} className="pdf-text-layer" />
          </div>
        )}
      </div>
    </div>
  );
}
