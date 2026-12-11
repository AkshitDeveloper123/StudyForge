from functools import lru_cache
from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"
LOCAL_ENV = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    """Runtime settings for the StudyForge Python AI service."""

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_ENV), str(LOCAL_ENV)),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    node_env: str = Field(default="development", alias="NODE_ENV")
    ai_service_host: str = Field(default="0.0.0.0", alias="AI_SERVICE_HOST")
    ai_service_port: int = Field(default=8000, alias="AI_SERVICE_PORT")
    internal_service_token: str = Field(default="", alias="INTERNAL_SERVICE_TOKEN")
    cors_origin: str = Field(default="http://localhost:5173", alias="CORS_ORIGIN")

    # Vector store & embeddings
    chroma_persist_dir: str = Field(default="./chroma", alias="CHROMA_PERSIST_DIR")
    embedding_backend: str = Field(
        default="sentence_transformers", alias="EMBEDDING_BACKEND"
    )
    embedding_model: str = Field(
        default="sentence-transformers/all-MiniLM-L6-v2",
        alias="EMBEDDING_MODEL",
    )

    # Document processing & OCR
    ocr_engine: str = Field(default="auto", alias="OCR_ENGINE")
    ocr_min_chars_threshold: int = Field(default=40, alias="OCR_MIN_CHARS_THRESHOLD")

    # LLM providers
    llm_provider: str = Field(default="gemini", alias="LLM_PROVIDER")
    gemini_api_key: str = Field(default="", alias="GEMINI_API_KEY")
    gemini_model: str = Field(
        default="gemini-flash-lite-latest", alias="GEMINI_MODEL"
    )
    openai_api_key: str = Field(default="", alias="OPENAI_API_KEY")
    openai_base_url: str = Field(
        default="https://api.openai.com/v1", alias="OPENAI_BASE_URL"
    )
    openai_model: str = Field(default="gpt-4o-mini", alias="OPENAI_MODEL")
    ollama_base_url: str = Field(
        default="http://localhost:11434", alias="OLLAMA_BASE_URL"
    )
    ollama_model: str = Field(default="llama3.2:3b", alias="OLLAMA_MODEL")
    llm_timeout_seconds: int = Field(default=60, alias="LLM_TIMEOUT_SECONDS")

    # Specialized ML models
    distilbert_qa_model_dir: str = Field(
        default="./models/distilbert-squad", alias="DISTILBERT_QA_MODEL_DIR"
    )
    summarizer_model_dir: str = Field(
        default="./models/summarizer", alias="SUMMARIZER_MODEL_DIR"
    )

    def get_provider_diagnostics(self) -> dict:
        """Return non-secret readiness summary for configured AI providers."""
        return {
            "active_provider": self.llm_provider,
            "providers": {
                "gemini": {
                    "configured": bool(self.gemini_api_key.strip()),
                    "model": self.gemini_model,
                    "is_local": False,
                    "setup_hint": (
                        None
                        if self.gemini_api_key.strip()
                        else "Set GEMINI_API_KEY in .env to enable Gemini hosted generation."
                    ),
                },
                "openai_compatible": {
                    "configured": bool(self.openai_api_key.strip()),
                    "model": self.openai_model,
                    "base_url": self.openai_base_url,
                    "is_local": False,
                    "setup_hint": (
                        None
                        if self.openai_api_key.strip()
                        else "Set OPENAI_API_KEY in .env to enable OpenAI-compatible generation."
                    ),
                },
                "ollama": {
                    "configured": bool(self.ollama_base_url.strip()),
                    "model": self.ollama_model,
                    "base_url": self.ollama_base_url,
                    "is_local": True,
                    "setup_hint": "Ensure an Ollama server is running locally at OLLAMA_BASE_URL.",
                },
            },
        }


@lru_cache
def get_settings() -> Settings:
    return Settings()
