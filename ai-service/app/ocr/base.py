from dataclasses import dataclass
from typing import Protocol


@dataclass
class OCRResult:
    text: str
    engine: str
    confidence: float | None = None


class OCRProvider(Protocol):
    engine_name: str

    def extract_text(self, image_bytes: bytes) -> OCRResult:
        """Run OCR on raw image bytes (PNG/JPEG) and return recognized text."""
        ...
