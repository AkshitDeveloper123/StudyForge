from app.core.config import Settings, get_settings
from app.llm.base import LLMNotConfiguredError, LLMProvider
from app.llm.gemini_provider import GeminiProvider
from app.llm.ollama_provider import OllamaProvider
from app.llm.openai_provider import OpenAICompatibleProvider


def get_llm_provider(
    provider_override: str | None = None,
    allow_hosted: bool = True,
    settings: Settings | None = None,
) -> LLMProvider:
    """Resolve active LLM provider while enforcing user privacy preferences."""
    cfg = settings or get_settings()
    selected = (provider_override or cfg.llm_provider or "gemini").strip().lower()

    if selected == "local_only":
        raise LLMNotConfiguredError(
            provider="local_only",
            message="Generative LLM calls are disabled under 'local_only' mode.",
            setup_hint="Switch Preferred AI Provider to 'Ollama (Local)' if running a local model, or enable hosted AI processing in Settings.",
        )

    if selected == "ollama":
        return OllamaProvider(
            base_url=cfg.ollama_base_url,
            model_name=cfg.ollama_model,
            timeout_seconds=max(cfg.llm_timeout_seconds, 90),
        )

    if not allow_hosted:
        raise LLMNotConfiguredError(
            provider=selected,
            message="Hosted AI processing is disabled in your privacy settings.",
            setup_hint="Enable 'Allow sending retrieved document excerpts to hosted LLM APIs' in Settings, or switch to Ollama local inference.",
        )

    if selected == "openai_compatible":
        return OpenAICompatibleProvider(
            api_key=cfg.openai_api_key,
            base_url=cfg.openai_base_url,
            model_name=cfg.openai_model,
            timeout_seconds=cfg.llm_timeout_seconds,
        )

    return GeminiProvider(
        api_key=cfg.gemini_api_key,
        model_name=cfg.gemini_model,
        timeout_seconds=cfg.llm_timeout_seconds,
    )
