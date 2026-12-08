import importlib.util
import platform
import shutil
import sys
from pathlib import Path
from fastapi import APIRouter, Depends
from app.core.config import Settings, get_settings
from app.core.security import verify_internal_token

router = APIRouter(tags=["health"])


def _detect_compute_device() -> str:
    torch_mod = sys.modules.get("torch")
    if torch_mod is not None:
        try:
            return "cuda" if torch_mod.cuda.is_available() else "cpu"
        except Exception:
            return "cpu"
    return "cuda" if shutil.which("nvidia-smi") else "cpu"


def _detect_ocr_capabilities(configured_engine: str) -> dict:
    has_tesseract_bin = shutil.which("tesseract") is not None
    has_rapidocr = importlib.util.find_spec("rapidocr_onnxruntime") is not None
    has_pytesseract = importlib.util.find_spec("pytesseract") is not None

    active = "unavailable"
    if configured_engine == "tesseract" and has_tesseract_bin and has_pytesseract:
        active = "tesseract"
    elif configured_engine == "rapidocr" and has_rapidocr:
        active = "rapidocr"
    elif configured_engine == "auto":
        if has_tesseract_bin and has_pytesseract:
            active = "tesseract"
        elif has_rapidocr:
            active = "rapidocr"

    return {
        "configured_engine": configured_engine,
        "active_engine": active,
        "rapidocr_available": has_rapidocr,
        "tesseract_binary_available": has_tesseract_bin,
    }


@router.get("/health")
def health_check(settings: Settings = Depends(get_settings)) -> dict:
    qa_model_path = Path(settings.distilbert_qa_model_dir)
    qa_model_ready = qa_model_path.exists() and (qa_model_path / "config.json").exists()

    return {
        "status": "ok",
        "service": "studyforge-ai-service",
        "python_version": platform.python_version(),
        "device": _detect_compute_device(),
        "ocr": _detect_ocr_capabilities(settings.ocr_engine),
        "llm": settings.get_provider_diagnostics(),
        "specialized_models": {
            "distilbert_qa": {
                "ready": qa_model_ready,
                "model_dir": str(qa_model_path),
            }
        },
    }


@router.get("/internal/status", dependencies=[Depends(verify_internal_token)])
def internal_status(settings: Settings = Depends(get_settings)) -> dict:
    return health_check(settings)
