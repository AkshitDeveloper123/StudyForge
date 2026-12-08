from io import BytesIO
import shutil
from PIL import Image
from app.ocr.base import OCRResult


class TesseractOCRProvider:
    """OCR provider delegating to the local Tesseract binary via pytesseract."""

    engine_name = "tesseract"

    def extract_text(self, image_bytes: bytes) -> OCRResult:
        if shutil.which("tesseract") is None:
            raise RuntimeError(
                "Tesseract binary is not installed on PATH. Configure OCR_ENGINE=rapidocr or install Tesseract."
            )
        import pytesseract

        image = Image.open(BytesIO(image_bytes))
        text = pytesseract.image_to_string(image).strip()
        return OCRResult(text=text, engine=self.engine_name, confidence=None)
