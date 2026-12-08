from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.documents import router as documents_router
from app.api.export import router as export_router
from app.api.health import router as health_router
from app.api.ml import router as ml_router
from app.api.modules import router as modules_router
from app.api.tutor import router as tutor_router
from app.core.config import get_settings
from app.core.logging import configure_logging


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger = configure_logging()
    settings = get_settings()
    logger.info(
        "Starting StudyForge AI service (provider=%s, ocr=%s)",
        settings.llm_provider,
        settings.ocr_engine,
    )
    yield
    logger.info("Shutting down StudyForge AI service")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="StudyForge AI Service",
        version="0.1.0",
        description="Document intelligence, RAG retrieval, LLM routing, ML inference, and exports.",
        lifespan=lifespan,
    )

    allowed_origins = [
        origin.strip() for origin in settings.cors_origin.split(",") if origin.strip()
    ]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins or ["http://localhost:5173"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health_router)
    app.include_router(documents_router)
    app.include_router(tutor_router)
    app.include_router(modules_router)
    app.include_router(ml_router)
    app.include_router(export_router)
    return app


app = create_app()
