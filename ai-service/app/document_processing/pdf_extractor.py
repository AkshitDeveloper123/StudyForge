from dataclasses import dataclass
from pathlib import Path
import pymupdf
from app.ocr.base import OCRProvider


@dataclass
class ExtractedPage:
    page_number: int
    text: str
    extraction_method: str  # "pymupdf" | "ocr"
    ocr_used: bool
    char_count: int


@dataclass
class ExtractedDocument:
    title: str
    author: str
    page_count: int
    ocr_pages_count: int
    pages: list[ExtractedPage]


def _meaningful_char_count(text: str) -> int:
    return sum(1 for ch in text if not ch.isspace())


def extract_pdf_pages(
    file_path: str | Path,
    ocr_provider: OCRProvider | None = None,
    min_chars_threshold: int = 40,
    ocr_dpi: int = 200,
) -> ExtractedDocument:
    """Extract per-page text from a PDF using PyMuPDF with selective OCR fallback."""
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"PDF file not found: {path}")

    doc = pymupdf.open(str(path))
    try:
        metadata = doc.metadata or {}
        raw_title = (metadata.get("title") or "").strip()
        title = raw_title if raw_title else path.stem
        author = (metadata.get("author") or "").strip()

        pages: list[ExtractedPage] = []
        ocr_pages_count = 0

        for idx in range(len(doc)):
            page = doc[idx]
            page_number = idx + 1
            text = (page.get_text("text") or "").strip()
            extraction_method = "pymupdf"
            ocr_used = False

            if _meaningful_char_count(text) < min_chars_threshold and ocr_provider is not None:
                # Render page bitmap and run OCR when selectable text is absent or sparse
                has_visual_content = bool(page.get_images(full=True) or page.get_drawings())
                if has_visual_content or not text:
                    pix = page.get_pixmap(dpi=ocr_dpi)
                    png_bytes = pix.tobytes("png")
                    ocr_result = ocr_provider.extract_text(png_bytes)
                    if ocr_result.text:
                        text = ocr_result.text
                        extraction_method = "ocr"
                        ocr_used = True
                        ocr_pages_count += 1

            pages.append(
                ExtractedPage(
                    page_number=page_number,
                    text=text,
                    extraction_method=extraction_method,
                    ocr_used=ocr_used,
                    char_count=len(text),
                )
            )

        return ExtractedDocument(
            title=title,
            author=author,
            page_count=len(doc),
            ocr_pages_count=ocr_pages_count,
            pages=pages,
        )
    finally:
        doc.close()
