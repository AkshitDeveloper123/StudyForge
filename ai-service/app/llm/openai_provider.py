import asyncio
import httpx
from app.llm.base import (
    ChatMessage,
    LLMNotConfiguredError,
    LLMProviderError,
    LLMResponse,
)


class OpenAICompatibleProvider:
    """OpenAI-compatible /v1/chat/completions provider."""

    provider_name = "openai_compatible"
    is_local = False

    def __init__(
        self,
        api_key: str,
        base_url: str = "https://api.openai.com/v1",
        model_name: str = "gpt-4o-mini",
        timeout_seconds: int = 60,
    ) -> None:
        self.api_key = (api_key or "").strip()
        self.base_url = (base_url or "https://api.openai.com/v1").rstrip("/")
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
                message="OpenAI-compatible API key is not configured.",
                setup_hint="Set OPENAI_API_KEY in .env or switch providers in Settings.",
            )

        payload: dict = {
            "model": self.model_name,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if response_format == "json":
            payload["response_format"] = {"type": "json_object"}

        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.api_key}",
        }
        url = f"{self.base_url}/chat/completions"

        for attempt in range(3):
            try:
                async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                    resp = await client.post(url, json=payload, headers=headers)

                if resp.status_code in (429, 503) and attempt < 2:
                    await asyncio.sleep(1.0 * (2**attempt))
                    continue

                if resp.status_code >= 400:
                    raise LLMProviderError(
                        provider=self.provider_name,
                        message=f"OpenAI-compatible API error ({resp.status_code}): {resp.text[:300]}",
                        status_code=502 if resp.status_code >= 500 else 400,
                    )

                data = resp.json()
                choices = data.get("choices") or []
                if not choices:
                    raise LLMProviderError(
                        provider=self.provider_name,
                        message="Provider returned no completion choices.",
                    )
                text = (choices[0].get("message", {}).get("content") or "").strip()
                return LLMResponse(
                    content=text,
                    provider=self.provider_name,
                    model=self.model_name,
                    is_local=False,
                    usage=data.get("usage"),
                )
            except (httpx.TimeoutException, httpx.NetworkError) as exc:
                if attempt < 2:
                    await asyncio.sleep(1.0 * (2**attempt))
                    continue
                raise LLMProviderError(
                    provider=self.provider_name,
                    message=f"OpenAI-compatible request timed out/failed: {exc}",
                    status_code=504,
                ) from exc

        raise LLMProviderError(
            provider=self.provider_name,
            message="OpenAI-compatible request failed after retries.",
        )
