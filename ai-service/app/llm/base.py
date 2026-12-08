from dataclasses import dataclass
from typing import Literal, Protocol


@dataclass
class ChatMessage:
    role: Literal["system", "user", "assistant"]
    content: str


@dataclass
class LLMResponse:
    content: str
    provider: str
    model: str
    is_local: bool
    usage: dict | None = None


class LLMNotConfiguredError(Exception):
    """Raised when the selected LLM provider lacks credentials or setup."""

    def __init__(self, provider: str, message: str, setup_hint: str) -> None:
        super().__init__(message)
        self.provider = provider
        self.setup_hint = setup_hint


class LLMProviderError(Exception):
    """Raised when an upstream LLM call fails after retries or times out."""

    def __init__(self, provider: str, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.provider = provider
        self.status_code = status_code


class LLMProvider(Protocol):
    provider_name: str
    model_name: str
    is_local: bool

    async def generate(
        self,
        messages: list[ChatMessage],
        temperature: float = 0.3,
        max_tokens: int = 2048,
        response_format: str = "text",
    ) -> LLMResponse:
        ...
