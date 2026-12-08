import importlib.util
import shutil
from functools import lru_cache
from app.ocr.base import OCRProvider
from app.ocr.rapidocr_provider import RapidOCRProvider
from app.ocr.tesseract_provider import TesseractOCRProvider


@lru_cache
def get_ocr_provider(engine: str = "auto") -> OCRProvider:
    normalized = (engine or "auto").strip().lower()
    has_tesseract = shutil.which("tesseract") is not None and (
        importlib.util.find_spec("pytesseract") is not None
    )
    has_rapidocr = importlib.util.find_spec("rapidocr_onnxruntime") is not None

    if normalized == "tesseract":
        if not has_tesseract:
            raise RuntimeError("OCR_ENGINE=tesseract requested, but tesseract is unavailable.")
        return TesseractOCRProvider()

    if normalized == "rapidocr":
        if not has_rapidocr:
            raise RuntimeError("OCR_ENGINE=rapidocr requested, but rapidocr-onnxruntime is unavailable.")
        return RapidOCRProvider()

    # Auto mode: prefer Tesseract when installed natively, otherwise RapidOCR
    if has_tesseract:
        return TesseractOCRProvider()
    if has_rapidocr:
        return RapidOCRProvider()

    raise RuntimeError("No OCR engine is available. Install rapidocr-onnxruntime or tesseract.")
