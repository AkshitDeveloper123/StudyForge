from dataclasses import dataclass
import re
from app.document_processing.pdf_extractor import ExtractedPage


@dataclass
class TextChunk:
    page_number: int
    chunk_index: int
    char_start: int
    char_end: int
    token_estimate: int
    extraction_method: str
    text: str


def _normalize_whitespace(text: str) -> str:
    # Preserve paragraph breaks while collapsing redundant horizontal spaces
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    collapsed = "\n".join(lines)
    return re.sub(r"\n{3,}", "\n\n", collapsed).strip()


def _find_split_end(text: str, start: int, target_end: int) -> int:
    if target_end >= len(text):
        return len(text)
    window = text[start:target_end]
    for sep in ("\n\n", "\n", ". ", "? ", "! ", "; ", " "):
        pos = window.rfind(sep)
        if pos > len(window) // 2:
            return start + pos + len(sep)
    return target_end


def chunk_pages(
    pages: list[ExtractedPage],
    chunk_size: int = 900,
    chunk_overlap: int = 150,
) -> list[TextChunk]:
    """Split extracted pages into overlapping chunks while strictly preserving page numbers."""
    if chunk_size <= 100:
        raise ValueError("chunk_size must be greater than 100 characters.")
    if chunk_overlap >= chunk_size:
        raise ValueError("chunk_overlap must be smaller than chunk_size.")

    chunks: list[TextChunk] = []
    global_chunk_index = 0

    for page in pages:
        clean_text = _normalize_whitespace(page.text)
        if not clean_text:
            continue

        cursor = 0
        text_len = len(clean_text)
        while cursor < text_len:
            target_end = min(cursor + chunk_size, text_len)
            split_end = _find_split_end(clean_text, cursor, target_end)
            piece = clean_text[cursor:split_end].strip()
            if piece:
                chunks.append(
                    TextChunk(
                        page_number=page.page_number,
                        chunk_index=global_chunk_index,
                        char_start=cursor,
                        char_end=split_end,
                        token_estimate=max(1, len(piece) // 4),
                        extraction_method=page.extraction_method,
                        text=piece,
                    )
                )
                global_chunk_index += 1

            if split_end >= text_len:
                break
            next_cursor = max(cursor + 1, split_end - chunk_overlap)
            cursor = next_cursor

    return chunks
