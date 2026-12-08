import { useState } from "react";
import { Download } from "lucide-react";
import { getStoredToken } from "../../api/client";
import { Button } from "../ui/Button";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api/v1";

type ExportFormat = "pdf" | "docx" | "csv" | "json";
type ExportTargetType = "note" | "summary" | "quiz" | "flashcards" | "progress";

export function ExportButtons({
  targetType,
  targetId,
  formats,
}: {
  targetType: ExportTargetType;
  targetId?: string;
  formats: ExportFormat[];
}) {
  const [downloading, setDownloading] = useState<ExportFormat | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDownload = async (format: ExportFormat) => {
    setError(null);
    setDownloading(format);
    try {
      const token = getStoredToken();
      const response = await fetch(`${API_BASE_URL}/exports`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          targetType,
          targetId,
          format,
        }),
      });

      if (!response.ok) {
        let msg = `Export failed (${response.status})`;
        try {
          const json = (await response.json()) as { error?: { message?: string } };
          if (json.error?.message) msg = json.error.message;
        } catch {
          // keep fallback
        }
        throw new Error(msg);
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `studyforge-${targetType}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {formats.map((fmt) => (
          <Button
            key={fmt}
            size="sm"
            variant="secondary"
            loading={downloading === fmt}
            onClick={() => handleDownload(fmt)}
          >
            <Download className="h-3.5 w-3.5" />
            {fmt.toUpperCase()}
          </Button>
        ))}
      </div>
      {error ? <span className="text-xs text-rose-600">{error}</span> : null}
    </div>
  );
}
