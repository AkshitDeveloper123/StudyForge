import httpx
from app.llm.base import ChatMessage, LLMProviderError, LLMResponse


class OllamaProvider:
    """Optional local LLM provider speaking to an Ollama /api/chat endpoint."""

    provider_name = "ollama"
    is_local = True

    def __init__(
        self,
        base_url: str = "http://localhost:11434",
        model_name: str = "llama3.2:3b",
        timeout_seconds: int = 90,
    ) -> None:
        self.base_url = (base_url or "http://localhost:11434").rstrip("/")
        self.model_name = model_name
        self.timeout_seconds = timeout_seconds

    async def generate(
        self,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 2048,
        response_format: str = "text",
    ) -> LLMResponse:
        payload: dict = {
            "model": self.model_name,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "stream": False,
            "options": {
                "temperature": temperature,
                "num_predict": max_tokens,
            },
        }
        if response_format == "json":
            payload["format"] = "json"

        url = f"{self.base_url}/api/chat"
        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                resp = await client.post(url, json=payload)

            if resp.status_code >= 400:
                raise LLMProviderError(
                    provider=self.provider_name,
                    message=f"Ollama error ({resp.status_code}): {resp.text[:300]}",
                    status_code=502,
                )

            data = resp.json()
            text = (data.get("message", {}).get("content") or "").strip()
            return LLMResponse(
                content=text,
                provider=self.provider_name,
                model=self.model_name,
                is_local=True,
                usage=None,
            )
        except (httpx.ConnectError, httpx.TimeoutException, httpx.NetworkError) as exc:
            raise LLMProviderError(
                provider=self.provider_name,
                message=(
                    f"Could not reach local Ollama server at {self.base_url}. "
                    f"Ensure Ollama is running (`ollama serve`) and model `{self.model_name}` is pulled. ({exc})"
                ),
                status_code=503,
            ) from exc
