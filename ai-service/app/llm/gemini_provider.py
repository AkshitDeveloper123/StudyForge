import asyncio
import httpx
from app.llm.base import (
    ChatMessage,
    LLMNotConfiguredError,
    LLMProviderError,
    LLMResponse,
)

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta"


class GeminiProvider:
    """Hosted Google Gemini provider using the official generateContent API."""

    provider_name = "gemini"
    is_local = False

    def __init__(
        self,
        api_key: str,
        model_name: str = "gemini-flash-lite-latest",
        timeout_seconds: int = 60,
    ) -> None:
        self.api_key = (api_key or "").strip()
        self.model_name = model_name
        self.timeout_seconds = timeout_seconds

    async def generate(
        self,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 2048,
        response_format: str = "text",
    ) -> LLMResponse:
        if not self.api_key:
            raise LLMNotConfiguredError(
                provider=self.provider_name,
                message="Gemini API key is not configured.",
                setup_hint="Set GEMINI_API_KEY in .env (obtain a key from Google AI Studio) or switch to a configured Ollama local provider in Settings.",
            )

        system_parts = [m.content for m in messages if m.role == "system" and m.content.strip()]
        contents = [
            {
                "role": "model" if m.role == "assistant" else "user",
                "parts": [{"text": m.content}],
            }
            for m in messages
            if m.role != "system"
        ]
        if not contents:
            contents = [{"role": "user", "parts": [{"text": "Hello"}]}]

        payload: dict = {
            "contents": contents,
            "generationConfig": {
                "temperature": temperature,
                "maxOutputTokens": max_tokens,
            },
        }
        if system_parts:
            payload["systemInstruction"] = {
                "parts": [{"text": "\n\n".join(system_parts)}]
            }
        if response_format == "json":
            payload["generationConfig"]["responseMimeType"] = "application/json"

        url = f"{GEMINI_API_BASE}/models/{self.model_name}:generateContent"
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self.api_key,
        }

        last_err: Exception | None = None
        for attempt in range(3):
            try:
                async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                    resp = await client.post(url, json=payload, headers=headers)

                if resp.status_code in (429, 503) and attempt < 2:
                    await asyncio.sleep(1.0 * (2**attempt))
                    continue

                if resp.status_code >= 400:
                    detail = resp.text[:300]
                    raise LLMProviderError(
                        provider=self.provider_name,
                        message=f"Gemini API error ({resp.status_code}): {detail}",
                        status_code=502 if resp.status_code >= 500 else 400,
                    )

                data = resp.json()
                candidates = data.get("candidates") or []
                if not candidates:
                    raise LLMProviderError(
                        provider=self.provider_name,
                        message="Gemini returned no completion candidates.",
                    )
                parts = candidates[0].get("content", {}).get("parts") or []
                text = "".join(str(p.get("text", "")) for p in parts).strip()
                return LLMResponse(
                    content=text,
                    provider=self.provider_name,
                    model=self.model_name,
                    is_local=False,
                    usage=data.get("usageMetadata"),
                )
            except (httpx.TimeoutException, httpx.NetworkError) as exc:
                last_err = exc
                if attempt < 2:
                    await asyncio.sleep(1.0 * (2**attempt))
                    continue
                raise LLMProviderError(
                    provider=self.provider_name,
                    message=f"Gemini request failed/timed out: {exc}",
                    status_code=504,
                ) from exc

        raise LLMProviderError(
            provider=self.provider_name,
            message=f"Gemini failed after retries: {last_err}",
        )
