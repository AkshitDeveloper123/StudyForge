from io import BytesIO
from threading import Lock
from PIL import Image
from app.ocr.base import OCRResult


class RapidOCRProvider:
    """Pure-Python/ONNX Runtime OCR provider requiring no external native binary."""

    engine_name = "rapidocr"

    def __init__(self) -> None:
        self._engine = None
        self._lock = Lock()

    def _get_engine(self):
        if self._engine is None:
            with self._lock:
                if self._engine is None:
                    from rapidocr_onnxruntime import RapidOCR

                    self._engine = RapidOCR()
        return self._engine

    def extract_text(self, image_bytes: bytes) -> OCRResult:
        import numpy as np

        image = Image.open(BytesIO(image_bytes)).convert("RGB")
        np_img = np.array(image)
        engine = self._get_engine()
        result, _ = engine(np_img)
        if not result:
            return OCRResult(text="", engine=self.engine_name, confidence=None)

        lines: list[str] = []
        scores: list[float] = []
        for item in result:
            # RapidOCR item format: [box, text, score]
            if len(item) >= 3:
                text_val = str(item[1]).strip()
                if text_val:
                    lines.append(text_val)
                try:
                    scores.append(float(item[2]))
                except (TypeError, ValueError):
                    pass

        avg_conf = round(sum(scores) / len(scores), 4) if scores else None
        return OCRResult(
            text="\n".join(lines).strip(),
            engine=self.engine_name,
            confidence=avg_conf,
        )
